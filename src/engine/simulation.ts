import {
  BUILDINGS,
  GAME_CONSTANTS,
  TERRAIN_METADATA,
  TOWN_HALL_UPGRADES,
  WALL_LEVELS,
} from '../data/buildings';
import { DEFAULT_SETTINGS, DIFFICULTIES } from '../data/difficulty';
import { createEmptyResourceRecord, RESOURCES } from '../data/resources';
import { TAX_RATE_CONFIG } from '../data/tech';
import { ENEMY_TEMPLATES, UNITS } from '../data/units';
import type {
  BuildingId,
  BuildingInstance,
  ChronicleEvent,
  CitizenUnit,
  DifficultyConfig,
  DifficultyId,
  EnemyRole,
  EnemyStructure,
  EnemyUnit,
  EnergyState,
  EraId,
  GameSettings,
  PlacementValidation,
  PlanetState,
  ResourceId,
  RivalFaction,
  TechId,
  TileCoord,
  TileState,
} from '../types/game';
import { stepPlanetDemographics } from './unitsSimulation';

const ORTHOGONAL_DIRS: ReadonlyArray<readonly [number, number]> = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];

let simChronicleCounter = 1;
let simEnemyCounter = 1;
let simStructureCounter = 1;

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function hashInt(n: number): number {
  let x = (n | 0) ^ 0x9e3779b9;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return (x ^ (x >>> 16)) >>> 0;
}

function getTownHallHousingBonus(level: number): number {
  if (level >= 4) {
    return TOWN_HALL_UPGRADES[3]?.housingBonus ?? 32;
  }
  if (level >= 3) {
    return TOWN_HALL_UPGRADES[2]?.housingBonus ?? 20;
  }
  if (level >= 2) {
    return TOWN_HALL_UPGRADES[1]?.housingBonus ?? 12;
  }
  return BUILDINGS.town_hall.housingBonus;
}

function getTownHallEnergyOutput(level: number): number {
  if (level >= 4) {
    return TOWN_HALL_UPGRADES[3]?.energyOutput ?? 18;
  }
  if (level >= 3) {
    return TOWN_HALL_UPGRADES[2]?.energyOutput ?? 12;
  }
  if (level >= 2) {
    return TOWN_HALL_UPGRADES[1]?.energyOutput ?? 8;
  }
  return BUILDINGS.town_hall.energyOutput ?? 4;
}

function computeEnergyState(planet: PlanetState): EnergyState {
  let produced = 0;
  let consumed = 0;
  const hasWoodFuel = planet.resources.wood > 0.05;

  for (let y = 0; y < planet.tiles.length; y++) {
    const row = planet.tiles[y];
    if (!row) continue;
    for (let x = 0; x < row.length; x++) {
      const building = row[x]?.building;
      if (!building || building.hp <= 0) continue;
      const def = BUILDINGS[building.type];

      if (building.type === 'town_hall') {
        produced += getTownHallEnergyOutput(planet.townHallLevel);
      } else if (building.type === 'power_plant' && def.energyOutput !== undefined) {
        produced += hasWoodFuel ? def.energyOutput : Math.round(def.energyOutput * 0.4);
      } else if (def.energyOutput !== undefined) {
        produced += def.energyOutput;
      }

      if (def.energyConsumption !== undefined) {
        consumed += def.energyConsumption;
      }
    }
  }

  produced = round3(produced);
  consumed = round3(consumed);
  const net = round3(produced - consumed);
  const hasDeficit = net < 0;
  const efficiency =
    consumed === 0 || net >= 0 ? 1 : round3(Math.max(0.35, produced / consumed));

  return {
    produced,
    consumed,
    net,
    efficiency,
    hasDeficit,
  };
}

function findWalkableSpawnNear(
  planet: PlanetState,
  originX: number,
  originY: number,
  offsetIdx: number
): { x: number; y: number } {
  const angle = offsetIdx * 2.1 + 0.5;
  const candX = clamp(originX + 0.5 + Math.cos(angle) * 1.15, 0.3, planet.gridWidth - 0.3);
  const candY = clamp(originY + 0.5 + Math.sin(angle) * 1.15, 0.3, planet.gridHeight - 0.3);
  const tile = planet.tiles[Math.floor(candY)]?.[Math.floor(candX)];
  if (tile && tile.terrain !== 'water') {
    return { x: round3(candX), y: round3(candY) };
  }
  return {
    x: clamp(originX + 0.5, 0.3, planet.gridWidth - 0.3),
    y: clamp(originY + 0.5, 0.3, planet.gridHeight - 0.3),
  };
}

function createEnemyUnit(
  planet: PlanetState,
  structure: EnemyStructure,
  role: EnemyRole,
  isRaiding: boolean,
  tick: number,
  offsetIdx: number,
  diffCfg: DifficultyConfig,
  raidTargetTile: TileCoord | null = null
): EnemyUnit {
  simEnemyCounter += 1;
  const tmpl = ENEMY_TEMPLATES[role];
  const pos = findWalkableSpawnNear(planet, structure.x, structure.y, offsetIdx);
  const scaledHp = Math.max(20, Math.round(tmpl.maxHp * diffCfg.enemyHpMult));
  const scaledAtk = Math.max(4, Math.round(tmpl.attack * diffCfg.enemyAtkMult));

  return {
    id: `enemy-${tick}-${simEnemyCounter}`,
    factionId: structure.factionId,
    homeStructureId: isRaiding ? null : structure.id,
    role,
    name: tmpl.name,
    x: pos.x,
    y: pos.y,
    homeX: structure.x + 0.5,
    homeY: structure.y + 0.5,
    hp: scaledHp,
    maxHp: scaledHp,
    attack: scaledAtk,
    defense: tmpl.defense,
    speed: tmpl.speed,
    attackRange: tmpl.attackRange,
    attackCooldownTimer: 0,
    aggroRadius: tmpl.aggroRadius,
    isRaiding,
    raidTargetTile,
  };
}

function getTechProductionMultiplier(
  unlockedTechs: TechId[],
  buildingId: BuildingId,
  resId: ResourceId
): number {
  let mult = 1;
  if (
    resId === 'food' &&
    (buildingId === 'farm' || buildingId === 'mill') &&
    unlockedTechs.includes('modern_agronomy')
  ) {
    mult *= 1.3;
  }
  if (
    (resId === 'copper' || resId === 'iron' || resId === 'steel') &&
    unlockedTechs.includes('advanced_metallurgy')
  ) {
    mult *= 1.3;
  }
  if ((resId === 'gold' || resId === 'diamond') && unlockedTechs.includes('deep_excavation')) {
    mult *= 1.35;
  }
  return mult;
}

export function hasEnoughResources(
  resources: Record<ResourceId, number>,
  cost: Partial<Record<ResourceId, number>>
): boolean {
  for (const [key, amount] of Object.entries(cost)) {
    if (amount === undefined || amount <= 0) continue;
    const resId = key as ResourceId;
    if ((resources[resId] ?? 0) + 1e-6 < amount) {
      return false;
    }
  }
  return true;
}

export function countBuildingType(planet: PlanetState, buildingId: BuildingId): number {
  let count = 0;
  for (let y = 0; y < planet.tiles.length; y++) {
    const row = planet.tiles[y];
    if (!row) continue;
    for (let x = 0; x < row.length; x++) {
      if (row[x]?.building?.type === buildingId) {
        count += 1;
      }
    }
  }
  return count;
}

export function getMarketTradeOutput(amount: number): number {
  if (amount <= 0) return 0;
  return Math.max(1, Math.floor(amount * (1 - GAME_CONSTANTS.MARKET_TRADE_FEE)));
}

export function getBuildingRefund(buildingId: BuildingId): Partial<Record<ResourceId, number>> {
  const def = BUILDINGS[buildingId];
  const refund: Partial<Record<ResourceId, number>> = {};
  for (const [key, amount] of Object.entries(def.cost)) {
    if (amount === undefined || amount <= 0) continue;
    const refunded = Math.floor(amount * GAME_CONSTANTS.DEMOLISH_REFUND_RATIO);
    if (refunded > 0) {
      refund[key as ResourceId] = refunded;
    }
  }
  return refund;
}

export function isNearPlayerBuilding(
  planet: PlanetState,
  x: number,
  y: number,
  radius: number = GAME_CONSTANTS.EXTRACTOR_PROXIMITY_RADIUS
): boolean {
  const rCeil = Math.ceil(radius);
  const minY = Math.max(0, y - rCeil);
  const maxY = Math.min(planet.gridHeight - 1, y + rCeil);
  const minX = Math.max(0, x - rCeil);
  const maxX = Math.min(planet.gridWidth - 1, x + rCeil);

  for (let ty = minY; ty <= maxY; ty++) {
    const row = planet.tiles[ty];
    if (!row) continue;
    for (let tx = minX; tx <= maxX; tx++) {
      const tile = row[tx];
      if (!tile || tile.building === null) continue;
      if (Math.hypot(tile.x - x, tile.y - y) <= radius) {
        return true;
      }
    }
  }
  return false;
}

export function getWallMaxHp(level: number, unlockedTechs: TechId[]): number {
  const baseHp = WALL_LEVELS[level]?.maxHp ?? 130;
  if (unlockedTechs.includes('reinforced_walls')) {
    return Math.round(baseHp * 1.45);
  }
  return baseHp;
}

export function getBuildingRepairCost(
  building: BuildingInstance
): Partial<Record<ResourceId, number>> {
  if (building.maxHp <= 0 || building.hp >= building.maxHp) {
    return {};
  }
  const missingRatio = clamp((building.maxHp - building.hp) / building.maxHp, 0.05, 1);

  if (building.type === 'wall' && building.level >= 3) {
    return {
      stone: Math.max(2, Math.ceil(missingRatio * 10)),
      steel: Math.max(1, Math.ceil(missingRatio * 5)),
    };
  }

  if (building.type === 'town_hall' || building.type === 'spaceport') {
    return {
      wood: Math.max(3, Math.ceil(missingRatio * 24)),
      stone: Math.max(3, Math.ceil(missingRatio * 20)),
    };
  }

  return {
    wood: Math.max(2, Math.ceil(missingRatio * 12)),
    stone: Math.max(2, Math.ceil(missingRatio * 8)),
  };
}

export function canPlaceBuilding(
  planet: PlanetState,
  x: number,
  y: number,
  buildingId: BuildingId,
  currentEra?: EraId
): PlacementValidation {
  if (x < 0 || y < 0 || x >= planet.gridWidth || y >= planet.gridHeight) {
    return { valid: false, reason: 'Fora dos limites do mapa.' };
  }

  const def = BUILDINGS[buildingId];
  if (!def.buildable) {
    return { valid: false, reason: `${def.name} não pode ser construída manualmente.` };
  }

  if (currentEra !== undefined && def.era > currentEra) {
    return {
      valid: false,
      reason: `Requer Era ${def.era} (evolua a Prefeitura)`,
    };
  }

  if (def.maxPerPlanet !== undefined && countBuildingType(planet, buildingId) >= def.maxPerPlanet) {
    return {
      valid: false,
      reason: `Limite máximo de ${def.maxPerPlanet} ${def.name} por planeta atingido.`,
    };
  }

  // Spaceport requires Orbital Propulsion technology
  if (
    buildingId === 'spaceport' &&
    !planet.nation.unlockedTechs.includes('orbital_propulsion')
  ) {
    return {
      valid: false,
      reason: 'Requer tecnologia Propulsão Espacial',
    };
  }

  const tile = planet.tiles[y]?.[x];
  if (!tile) {
    return { valid: false, reason: 'Terreno inválido.' };
  }

  if (tile.building !== null) {
    return { valid: false, reason: 'Terreno já ocupado por outra construção.' };
  }

  for (const s of planet.enemyStructures) {
    if (s.hp <= 0) continue;
    if (s.x === x && s.y === y) {
      return { valid: false, reason: 'Terreno ocupado por estrutura inimiga.' };
    }
    if (Math.abs(s.x - x) <= 1 && Math.abs(s.y - y) <= 1) {
      return { valid: false, reason: 'Muito próximo de estrutura inimiga' };
    }
  }

  // Extractor Proximity Rule: must be within EXTRACTOR_PROXIMITY_RADIUS of any player building
  if (
    def.isExtractor === true &&
    !isNearPlayerBuilding(planet, x, y, GAME_CONSTANTS.EXTRACTOR_PROXIMITY_RADIUS)
  ) {
    return {
      valid: false,
      reason: 'Extratores exigem construção aliada a até 8 tiles',
    };
  }

  if (!def.allowedTerrains.includes(tile.terrain)) {
    const allowedNames = def.allowedTerrains.map((t) => TERRAIN_METADATA[t].name).join(' ou ');
    return {
      valid: false,
      reason: `${def.name} requer ${allowedNames}.`,
    };
  }

  if (!hasEnoughResources(planet.resources, def.cost)) {
    const missing: string[] = [];
    for (const [key, amount] of Object.entries(def.cost)) {
      if (amount === undefined || amount <= 0) continue;
      const resId = key as ResourceId;
      if ((planet.resources[resId] ?? 0) + 1e-6 < amount) {
        missing.push(RESOURCES[resId].name);
      }
    }
    return {
      valid: false,
      reason: `Recursos insuficientes (${missing.join(', ')}).`,
    };
  }

  return { valid: true };
}

export function getProjectedBuildingProduction(
  planet: PlanetState,
  x: number,
  y: number,
  buildingId: BuildingId
): {
  production: Partial<Record<ResourceId, number>>;
  sameTerrainBonus: number;
  adjacencyNeighbors: number;
  adjacencyBonus: number;
} {
  const def = BUILDINGS[buildingId];
  const unlockedTechs = planet.nation.unlockedTechs;
  const production: Partial<Record<ResourceId, number>> = {};

  for (const [key, amount] of Object.entries(def.baseProduction)) {
    if (amount === undefined || amount === 0) continue;
    const resId = key as ResourceId;
    production[resId] = (production[resId] ?? 0) + amount;
  }

  let sameTerrainBonus = 0;
  const tile = planet.tiles[y]?.[x];
  if (def.sameTerrainBonus && tile && tile.terrain === def.sameTerrainBonus.terrain) {
    const res = def.sameTerrainBonus.resource;
    const rawBonus = def.sameTerrainBonus.bonusPerTick;
    const techMult = getTechProductionMultiplier(unlockedTechs, buildingId, res);
    sameTerrainBonus = round3(rawBonus * (planet.modifiers[res] ?? 1) * techMult);
    production[res] = (production[res] ?? 0) + rawBonus;
  }

  let adjacencyNeighbors = 0;
  let adjacencyBonus = 0;
  if (def.adjacencyBonus) {
    const adj = def.adjacencyBonus;
    for (const [dx, dy] of ORTHOGONAL_DIRS) {
      const neighbor = planet.tiles[y + dy]?.[x + dx];
      if (!neighbor) continue;

      const matchesTerrain = adj.terrain !== undefined ? neighbor.terrain === adj.terrain : true;
      const matchesBuilding =
        adj.building !== undefined ? neighbor.building?.type === adj.building : true;
      const hasCriterion = adj.terrain !== undefined || adj.building !== undefined;

      if (hasCriterion && matchesTerrain && matchesBuilding) {
        adjacencyNeighbors += 1;
      }
    }

    if (adjacencyNeighbors > 0) {
      const rawAdj = adjacencyNeighbors * adj.bonusPerNeighbor;
      const techMult = getTechProductionMultiplier(unlockedTechs, buildingId, adj.resource);
      adjacencyBonus = round3(rawAdj * (planet.modifiers[adj.resource] ?? 1) * techMult);
      production[adj.resource] = (production[adj.resource] ?? 0) + rawAdj;
    }
  }

  for (const key of Object.keys(production) as ResourceId[]) {
    const val = production[key];
    if (val === undefined) continue;
    const techMult = getTechProductionMultiplier(unlockedTechs, buildingId, key);
    production[key] = round3(val * (planet.modifiers[key] ?? 1) * techMult);
  }

  return {
    production,
    sameTerrainBonus,
    adjacencyNeighbors,
    adjacencyBonus,
  };
}

export function recalculatePlanetMetrics(
  planet: PlanetState,
  difficulty: DifficultyId = 'normal'
): PlanetState {
  const gatherMult = DIFFICULTIES[difficulty].playerGatherMult;
  let housingCap = getTownHallHousingBonus(planet.townHallLevel);
  let workersRequired = 0;
  let urbanBuildingValue = 0;

  for (let y = 0; y < planet.tiles.length; y++) {
    const row = planet.tiles[y];
    if (!row) continue;
    for (let x = 0; x < row.length; x++) {
      const building = row[x]?.building;
      if (!building || building.hp <= 0) continue;
      const def = BUILDINGS[building.type];
      if (building.type !== 'town_hall') {
        housingCap += def.housingBonus;
      }
      workersRequired += def.workersRequired;
      urbanBuildingValue += def.era * 12 + (building.type === 'spaceport' ? 120 : 0);
    }
  }

  const energy = computeEnergyState(planet);

  const current = planet.units.length;
  let childrenCount = 0;
  let adultsCount = 0;
  let eldersCount = 0;
  let militaryCount = 0;
  let idleVillagersCount = 0;
  let adultWorkforce = 0;

  for (const unit of planet.units) {
    if (unit.lifeStage === 'child') childrenCount += 1;
    else if (unit.lifeStage === 'adult') adultsCount += 1;
    else eldersCount += 1;

    if (UNITS[unit.role].category === 'military') {
      militaryCount += 1;
    } else if (unit.lifeStage === 'adult') {
      adultWorkforce += 1;
      if (unit.task === 'idle') {
        idleVillagersCount += 1;
      }
    }
  }

  const taxCfg = TAX_RATE_CONFIG[planet.nation.taxRate];
  const workersAllocated = Math.min(adultWorkforce, workersRequired);
  const isStarving = planet.resources.food <= 0.01 && current > 0;
  let efficiency = workersRequired === 0 ? 1 : Math.min(1, adultWorkforce / workersRequired);
  efficiency *= taxCfg.efficiencyMult;
  if (isStarving) {
    efficiency *= 0.6;
  }
  efficiency = round3(efficiency);

  const foodConsumptionPerTick = round3(current * GAME_CONSTANTS.FOOD_CONSUMPTION_PER_CITIZEN);
  const productionRates = createEmptyResourceRecord();
  let sciencePerTick = 0;

  for (let y = 0; y < planet.tiles.length; y++) {
    const row = planet.tiles[y];
    if (!row) continue;
    for (let x = 0; x < row.length; x++) {
      const building = row[x]?.building;
      if (!building || building.hp <= 0) continue;
      const def = BUILDINGS[building.type];
      const energyMult = (def.energyConsumption ?? 0) > 0 ? energy.efficiency : 1;
      const buildingEff = efficiency * energyMult;
      const extractMult =
        def.isExtractor || building.type === 'farm' || building.type === 'mill' ? gatherMult : 1;

      if (def.scienceOutput !== undefined && def.scienceOutput > 0) {
        sciencePerTick += def.scienceOutput * buildingEff;
      }

      const projected = getProjectedBuildingProduction(planet, x, y, building.type);
      for (const [key, rate] of Object.entries(projected.production)) {
        if (rate === undefined || rate === 0) continue;
        const resId = key as ResourceId;
        productionRates[resId] = round3(productionRates[resId] + rate * buildingEff * extractMult);
      }

      if (def.inputConsumption) {
        for (const [key, inputRate] of Object.entries(def.inputConsumption)) {
          if (inputRate === undefined || inputRate <= 0) continue;
          const resId = key as ResourceId;
          productionRates[resId] = round3(productionRates[resId] - inputRate * buildingEff);
        }
      }
    }
  }

  sciencePerTick = round3(sciencePerTick);

  // Taxes active across all eras, scaling richly from Era 1 (0.4x) -> Era 4 (1.8x)
  const eraTaxScale =
    planet.townHallLevel >= 4
      ? 1.8
      : planet.townHallLevel === 3
        ? 1.2
        : planet.townHallLevel === 2
          ? 0.8
          : 0.4;
  const taxGoldPerTick = round3(current * taxCfg.goldPerCitizen * eraTaxScale);

  // Reflect total gold income (mines + taxes) in productionRates.gold
  productionRates.gold = round3(productionRates.gold + taxGoldPerTick);
  productionRates.food = round3(productionRates.food - foodConsumptionPerTick);

  const hasSpaceport = countBuildingType(planet, 'spaceport') > 0;

  // National GDP index
  const resourceValueScore =
    Math.max(0, productionRates.wood) * 3 +
    Math.max(0, productionRates.stone) * 4 +
    Math.max(0, productionRates.food + foodConsumptionPerTick) * 3 +
    Math.max(0, productionRates.copper) * 7 +
    Math.max(0, productionRates.iron) * 8 +
    Math.max(0, productionRates.steel) * 14 +
    Math.max(0, productionRates.gold) * 20 +
    Math.max(0, productionRates.diamond) * 40 +
    sciencePerTick * 12;

  const gdp = Math.round(
    resourceValueScore +
      current * 8 +
      urbanBuildingValue +
      taxGoldPerTick * 20 +
      planet.nation.unlockedTechs.length * 45
  );

  return {
    ...planet,
    energy,
    productionRates,
    nation: {
      ...planet.nation,
      gdp,
      taxGoldPerTick,
      sciencePerTick,
      hasSpaceport,
    },
    population: {
      current,
      housingCap,
      childrenCount,
      adultsCount,
      eldersCount,
      militaryCount,
      idleVillagersCount,
      workersRequired,
      workersAllocated,
      efficiency,
      foodConsumptionPerTick,
      isStarving,
    },
  };
}

function findExpansionSiteForFaction(
  planet: PlanetState,
  parentStruct: EnemyStructure,
  allStructures: EnemyStructure[],
  seedSalt: number
): TileCoord | null {
  const thX = planet.townHallCoord.x;
  const thY = planet.townHallCoord.y;
  const parentDistToTH = Math.hypot(parentStruct.x - thX, parentStruct.y - thY);

  // Direction from parent structure toward Town Hall
  const dirX = (thX - parentStruct.x) / (parentDistToTH || 1);
  const dirY = (thY - parentStruct.y) / (parentDistToTH || 1);
  const baseAngle = Math.atan2(dirY, dirX);

  const angleOffsets = [0, 0.35, -0.35, 0.7, -0.7, 1.05, -1.05, 1.4, -1.4];
  const distCandidates = [11, 13, 10, 15, 9, 12, 14, 16];

  let best: TileCoord | null = null;
  let bestScore = Infinity;

  for (let aIdx = 0; aIdx < angleOffsets.length; aIdx++) {
    const offset = angleOffsets[aIdx] ?? 0;
    const jitter = ((hashInt(seedSalt + aIdx * 31) % 100) / 100 - 0.5) * 0.25;
    const angle = baseAngle + offset + jitter;

    for (const dist of distCandidates) {
      const nx = Math.round(parentStruct.x + Math.cos(angle) * dist);
      const ny = Math.round(parentStruct.y + Math.sin(angle) * dist);

      if (nx < 3 || ny < 3 || nx >= planet.gridWidth - 3 || ny >= planet.gridHeight - 3) {
        continue;
      }

      const tile = planet.tiles[ny]?.[nx];
      if (!tile || tile.terrain === 'water' || tile.building !== null) continue;

      const distToTH = Math.hypot(nx - thX, ny - thY);
      if (distToTH < 14) continue;
      // Step closer toward player Town Hall (or at least not retreating wildly)
      if (distToTH >= parentDistToTH - 1.5 && parentDistToTH > 22) continue;

      // Stay away from any existing player building (at least 4 tiles)
      if (isNearPlayerBuilding(planet, nx, ny, 4)) continue;

      // Stay spaced from existing enemy structures (>= 6 tiles)
      let tooCloseToEnemy = false;
      for (const s of allStructures) {
        if (s.hp <= 0) continue;
        if (Math.hypot(s.x - nx, s.y - ny) < 6.5) {
          tooCloseToEnemy = true;
          break;
        }
      }
      if (tooCloseToEnemy) continue;

      // Ensure at least 4 walkable neighbor tiles so guards can spawn cleanly
      let walkableNeighbors = 0;
      for (const [dx, dy] of ORTHOGONAL_DIRS) {
        const nt = planet.tiles[ny + dy]?.[nx + dx];
        if (nt && nt.terrain !== 'water') walkableNeighbors += 1;
      }
      if (walkableNeighbors < 3) continue;

      const score = distToTH + Math.abs(offset) * 4;
      if (score < bestScore) {
        bestScore = score;
        best = { x: nx, y: ny };
      }
    }
  }

  return best;
}

function pickRaidTargetBuilding(planet: PlanetState, seedSalt: number): TileCoord {
  const peripheral: TileCoord[] = [];
  for (let y = 0; y < planet.tiles.length; y++) {
    const row = planet.tiles[y];
    if (!row) continue;
    for (let x = 0; x < row.length; x++) {
      const b = row[x]?.building;
      if (!b || b.hp <= 0 || b.type === 'town_hall') continue;
      peripheral.push({ x, y });
    }
  }

  if (peripheral.length > 0 && hashInt(seedSalt + 17) % 10 < 6) {
    const idx = hashInt(seedSalt + 53) % peripheral.length;
    return peripheral[idx] ?? planet.townHallCoord;
  }
  return planet.townHallCoord;
}

export function simulateEconomicTick(
  planet: PlanetState,
  tick: number,
  settings: GameSettings = DEFAULT_SETTINGS,
  currentEra: EraId = 1
): { planet: PlanetState; feedback: Array<{ x: number; y: number; text: string; color: string }> } {
  const synced = recalculatePlanetMetrics(planet, settings.difficulty);
  const diffCfg = DIFFICULTIES[settings.difficulty];
  const gatherMult = diffCfg.playerGatherMult;
  const efficiency = synced.population.efficiency;
  const energyEfficiency = synced.energy.efficiency;
  const foodConsumptionPerTick = synced.population.foodConsumptionPerTick;

  const resources: Record<ResourceId, number> = { ...synced.resources };
  let tiles = synced.tiles;
  let tilesCloned = false;
  const clonedRows = new Set<number>();

  const getMutableTile = (x: number, y: number): TileState | undefined => {
    const existing = tiles[y]?.[x];
    if (!existing) return undefined;
    if (!tilesCloned) {
      tiles = [...tiles];
      tilesCloned = true;
    }
    if (!clonedRows.has(y)) {
      const row = tiles[y];
      if (!row) return undefined;
      tiles[y] = [...row];
      clonedRows.add(y);
    }
    const row = tiles[y];
    if (!row) return undefined;
    const copy: TileState = { ...existing };
    row[x] = copy;
    return copy;
  };

  const feedback: Array<{ x: number; y: number; text: string; color: string }> = [];
  const newEvents: ChronicleEvent[] = [];

  const depletePassiveTile = (x: number, y: number, drain: number): void => {
    const mutTile = getMutableTile(x, y);
    if (!mutTile || mutTile.resourceAmount <= 0) return;
    mutTile.resourceAmount = Math.max(0, round3(mutTile.resourceAmount - drain));
    if (mutTile.resourceAmount <= 0) {
      mutTile.resourceAmount = 0;
      mutTile.maxResourceAmount = 0;
      mutTile.terrain = 'plains';
      simChronicleCounter += 1;
      newEvents.push({
        id: `sim-dep-${tick}-${simChronicleCounter}`,
        tick,
        kind: 'depleted',
        message: `Depósito esgotado em [${x}, ${y}] — espaço de Planície liberado.`,
      });
      feedback.push({ x, y, text: '+Planície livre', color: '#10b981' });
    }
  };

  const inputConsumerCoords: Array<{ x: number; y: number; type: BuildingId }> = [];

  // Pass 1: Pure resource producers & passive deposit depletion
  for (let y = 0; y < synced.tiles.length; y++) {
    const row = synced.tiles[y];
    if (!row) continue;
    for (let x = 0; x < row.length; x++) {
      const tile = row[x];
      if (!tile?.building || tile.building.hp <= 0) continue;

      const bType = tile.building.type;
      const def = BUILDINGS[bType];

      if (def.inputConsumption && Object.keys(def.inputConsumption).length > 0) {
        inputConsumerCoords.push({ x, y, type: bType });
      } else {
        const energyMult = (def.energyConsumption ?? 0) > 0 ? energyEfficiency : 1;
        const extractMult =
          def.isExtractor || bType === 'farm' || bType === 'mill' ? gatherMult : 1;
        const buildingEff = efficiency * energyMult * extractMult;
        const projected = getProjectedBuildingProduction(synced, x, y, bType);
        for (const [key, amount] of Object.entries(projected.production)) {
          if (amount === undefined || amount === 0) continue;
          const resId = key as ResourceId;
          resources[resId] = round3(resources[resId] + amount * buildingEff);
        }
      }

      // Passive mining depletion
      if (bType === 'quarry' && tile.terrain === 'rock' && tile.resourceAmount > 0) {
        depletePassiveTile(x, y, 0.5);
      } else if (bType === 'lumber_mill' && tile.terrain === 'forest' && tile.resourceAmount > 0) {
        depletePassiveTile(x, y, 0.4);
      } else if (
        bType === 'copper_mine' &&
        tile.terrain === 'copper_ore' &&
        tile.resourceAmount > 0
      ) {
        depletePassiveTile(x, y, 0.45);
      } else if (
        bType === 'iron_mine' &&
        tile.terrain === 'iron_ore' &&
        tile.resourceAmount > 0
      ) {
        depletePassiveTile(x, y, 0.45);
      } else if (
        bType === 'gold_mine' &&
        tile.terrain === 'gold_ore' &&
        tile.resourceAmount > 0
      ) {
        depletePassiveTile(x, y, 0.35);
      } else if (
        bType === 'diamond_mine' &&
        tile.terrain === 'diamond_ore' &&
        tile.resourceAmount > 0
      ) {
        depletePassiveTile(x, y, 0.25);
      }
    }
  }

  // Pass 2: Buildings with inputConsumption (Power Plant consumes wood, Steelworks refines iron -> steel)
  for (const coord of inputConsumerCoords) {
    const def = BUILDINGS[coord.type];
    const energyMult = (def.energyConsumption ?? 0) > 0 ? energyEfficiency : 1;
    const buildingEff = efficiency * energyMult;

    let ratio = 1;
    if (def.inputConsumption) {
      for (const [key, inputAmount] of Object.entries(def.inputConsumption)) {
        if (inputAmount === undefined || inputAmount <= 0) continue;
        const resId = key as ResourceId;
        const needed = inputAmount * buildingEff;
        if (needed > 0) {
          ratio = Math.min(ratio, Math.max(0, resources[resId] / needed));
        }
      }

      if (ratio > 0) {
        for (const [key, inputAmount] of Object.entries(def.inputConsumption)) {
          if (inputAmount === undefined || inputAmount <= 0) continue;
          const resId = key as ResourceId;
          const consumedAmount = inputAmount * buildingEff * ratio;
          resources[resId] = Math.max(0, round3(resources[resId] - consumedAmount));
        }
      }
    }

    if (ratio > 0) {
      const projected = getProjectedBuildingProduction(synced, coord.x, coord.y, coord.type);
      for (const [key, amount] of Object.entries(projected.production)) {
        if (amount === undefined || amount === 0) continue;
        const resId = key as ResourceId;
        resources[resId] = round3(resources[resId] + amount * buildingEff * ratio);
      }
    }
  }

  // National taxes (Gold) & Research Lab / Spaceport Science accumulation
  if (synced.nation.taxGoldPerTick > 0) {
    resources.gold = round3(resources.gold + synced.nation.taxGoldPerTick);
  }
  const nextSciencePoints = round3(synced.nation.sciencePoints + synced.nation.sciencePerTick);

  // Deduct citizen food consumption
  resources.food = Math.max(0, round3(resources.food - foodConsumptionPerTick));
  const isStarving = resources.food <= 0.01 && synced.units.length > 0;

  // Passive healing for idle allied units when not starving
  const thX = synced.townHallCoord.x + 0.5;
  const thY = synced.townHallCoord.y + 0.5;
  let unitsHealed = false;
  const nextUnits: CitizenUnit[] = synced.units.map((unit) => {
    if (!isStarving && unit.task === 'idle' && unit.hp > 0 && unit.hp < unit.maxHp) {
      unitsHealed = true;
      const distToHall = Math.hypot(unit.x - thX, unit.y - thY);
      const healAmount = distToHall <= 10 ? 6 : 3;
      return {
        ...unit,
        hp: Math.min(unit.maxHp, unit.hp + healAmount),
      };
    }
    return unit;
  });

  // --- RIVAL NATIONS MACRO AI: GARRISON, EXPANSION & COORDINATED SQUAD RAIDS ---
  const spawnedEnemies: EnemyUnit[] = [];
  const nextEnemyStructures: EnemyStructure[] = synced.enemyStructures.map((struct) => {
    if (struct.hp <= 0) return struct;

    const sx = struct.x + 0.5;
    const sy = struct.y + 0.5;
    const isUnderSiege = nextUnits.some(
      (u) => u.hp > 0 && Math.hypot(u.x - sx, u.y - sy) <= 4.0
    );
    if (isUnderSiege) return struct;

    const currentGarrison = synced.enemyUnits.filter(
      (e) => e.hp > 0 && e.homeStructureId === struct.id
    ).length;

    if (currentGarrison >= struct.maxGarrison) {
      return struct.spawnTimer !== 0 ? { ...struct, spawnTimer: 0 } : struct;
    }

    const nextTimer = struct.spawnTimer + 1;
    if (nextTimer >= 40) {
      const role: EnemyRole =
        struct.kind === 'citadel'
          ? currentGarrison % 2 === 0
            ? 'enemy_soldier'
            : 'enemy_cavalry'
          : struct.kind === 'outpost'
            ? currentGarrison === 0
              ? 'enemy_soldier'
              : 'raider'
            : 'raider';
      spawnedEnemies.push(
        createEnemyUnit(synced, struct, role, false, tick, currentGarrison + tick, diffCfg)
      );
      return { ...struct, spawnTimer: 0 };
    }

    return { ...struct, spawnTimer: nextTimer };
  });

  // Difficulty-tuned grace period & tech escalation thresholds
  const raidGracePeriod =
    settings.difficulty === 'brutal'
      ? 40
      : settings.difficulty === 'hard'
        ? 55
        : settings.difficulty === 'normal'
          ? 75
          : 100;

  const tier2Tick =
    settings.difficulty === 'brutal'
      ? 70
      : settings.difficulty === 'hard'
        ? 95
        : settings.difficulty === 'normal'
          ? 120
          : 155;

  const tier3Tick =
    settings.difficulty === 'brutal'
      ? 150
      : settings.difficulty === 'hard'
        ? 195
        : settings.difficulty === 'normal'
          ? 240
          : 300;

  const nextFactions: RivalFaction[] = synced.factions.map((faction, fIdx) => {
    if (faction.defeated) return faction;

    const factionStructures = nextEnemyStructures.filter(
      (s) => s.factionId === faction.id && s.hp > 0
    );
    if (factionStructures.length === 0) {
      return { ...faction, defeated: true };
    }

    let techTier: 1 | 2 | 3 = faction.techTier;
    if (tick >= tier3Tick || (currentEra >= 4 && tick >= 180)) {
      techTier = 3;
    } else if (tick >= tier2Tick || currentEra >= 3) {
      techTier = Math.max(techTier, 2) as 1 | 2 | 3;
    }

    let expansionTimer = faction.expansionTimer - 1;
    let outpostsBuilt = faction.outpostsBuilt;
    let raidTimer = faction.raidTimer - 1;

    // 1. Territorial Expansion: build a forward Outpost marching closer toward the player
    if (expansionTimer <= 0) {
      if (outpostsBuilt < 4 && factionStructures.length < 5) {
        // Choose faction's structure closest to player Town Hall as staging base
        let parentStruct = factionStructures[0];
        let bestParentDist = Infinity;
        for (const s of factionStructures) {
          const d = Math.hypot(s.x - synced.townHallCoord.x, s.y - synced.townHallCoord.y);
          if (d < bestParentDist) {
            bestParentDist = d;
            parentStruct = s;
          }
        }

        if (parentStruct) {
          const site = findExpansionSiteForFaction(
            synced,
            parentStruct,
            nextEnemyStructures,
            synced.seed + tick * 97 + fIdx * 41
          );
          if (site) {
            simStructureCounter += 1;
            const outpostHp = Math.round(260 * diffCfg.enemyHpMult);
            const newOutpost: EnemyStructure = {
              id: `exp-${faction.id}-${tick}-${simStructureCounter}`,
              factionId: faction.id,
              kind: 'outpost',
              name: `Posto Avançado — ${faction.name}`,
              x: site.x,
              y: site.y,
              hp: outpostHp,
              maxHp: outpostHp,
              loot: {
                wood: 40,
                stone: 35,
                copper: 24,
                iron: 24,
                gold: 18,
              },
              spawnTimer: 0,
              maxGarrison: 3,
            };
            nextEnemyStructures.push(newOutpost);
            outpostsBuilt += 1;

            const guardCount = techTier >= 2 ? 3 : 2;
            for (let g = 0; g < guardCount; g++) {
              const gRole: EnemyRole =
                techTier >= 3 && g === 0
                  ? 'enemy_cavalry'
                  : techTier >= 2 || g === 0
                    ? 'enemy_soldier'
                    : 'raider';
              spawnedEnemies.push(
                createEnemyUnit(synced, newOutpost, gRole, false, tick, g + 1, diffCfg)
              );
            }

            simChronicleCounter += 1;
            newEvents.push({
              id: `sim-exp-${tick}-${simChronicleCounter}`,
              tick,
              kind: 'expansion',
              message: `${faction.name} expandiu território e fundou um Posto Avançado em [${site.x}, ${site.y}]!`,
            });
            feedback.push({
              x: site.x,
              y: site.y,
              text: '⚑ Posto Rival!',
              color: faction.colorHex,
            });
          }
        }
      }
      expansionTimer = Math.round(105 * diffCfg.expansionIntervalMult);
    }

    // 2. Coordinated Squad Raids after grace period (with anti-bloat cap on active raiders)
    if (raidTimer <= 0 && tick >= raidGracePeriod) {
      const activeTotalRaiders =
        synced.enemyUnits.filter((e) => e.hp > 0 && e.isRaiding).length +
        spawnedEnemies.filter((e) => e.isRaiding).length;
      const activeFactionRaiders =
        synced.enemyUnits.filter((e) => e.hp > 0 && e.isRaiding && e.factionId === faction.id)
          .length +
        spawnedEnemies.filter((e) => e.isRaiding && e.factionId === faction.id).length;

      let launchOrigin = factionStructures[0];
      let bestOriginDist = Infinity;
      for (const s of factionStructures) {
        const d = Math.hypot(s.x - synced.townHallCoord.x, s.y - synced.townHallCoord.y);
        if (d < bestOriginDist) {
          bestOriginDist = d;
          launchOrigin = s;
        }
      }

      if (launchOrigin && activeTotalRaiders < 36 && activeFactionRaiders < 10) {
        const squadSize = Math.max(2, 2 + diffCfg.raidSquadBonus + (techTier - 1));
        const targetTile = pickRaidTargetBuilding(synced, synced.seed + tick * 61 + fIdx * 19);
        const includeWarlord =
          techTier >= 3 ||
          ((settings.difficulty === 'hard' || settings.difficulty === 'brutal') && techTier >= 2);

        for (let r = 0; r < squadSize; r++) {
          let role: EnemyRole;
          if (r === 0 && includeWarlord) {
            role = 'warlord';
          } else if (techTier >= 2 && r % 3 === 1) {
            role = 'enemy_cavalry';
          } else if (techTier >= 2 || r % 2 === 0) {
            role = 'enemy_soldier';
          } else {
            role = 'raider';
          }
          spawnedEnemies.push(
            createEnemyUnit(synced, launchOrigin, role, true, tick, r + 2, diffCfg, targetTile)
          );
        }

        simChronicleCounter += 1;
        newEvents.push({
          id: `sim-raid-${tick}-${simChronicleCounter}`,
          tick,
          kind: 'combat',
          message: `ALERTA! Esquadrão de ${faction.name} (${squadSize} tropas) marcha sobre sua nação!`,
        });
        feedback.push({
          x: launchOrigin.x,
          y: launchOrigin.y,
          text: `⚔ Esquadrão (${squadSize})!`,
          color: '#ef4444',
        });
      }

      raidTimer = Math.round(75 * diffCfg.raidIntervalMult);
    }

    return {
      ...faction,
      techTier,
      expansionTimer,
      outpostsBuilt,
      raidTimer,
    };
  });

  const nextEnemyUnits =
    spawnedEnemies.length > 0 ? [...synced.enemyUnits, ...spawnedEnemies] : synced.enemyUnits;

  const nextChronicle =
    newEvents.length > 0
      ? [...newEvents.reverse(), ...synced.chronicle].slice(0, GAME_CONSTANTS.MAX_CHRONICLE_EVENTS)
      : synced.chronicle;

  const afterEconomy: PlanetState = {
    ...synced,
    tiles,
    resources,
    units: unitsHealed ? nextUnits : synced.units,
    factions: nextFactions,
    enemyStructures: nextEnemyStructures,
    enemyUnits: nextEnemyUnits,
    nation: {
      ...synced.nation,
      sciencePoints: nextSciencePoints,
    },
    chronicle: nextChronicle,
    population: {
      ...synced.population,
      isStarving,
    },
  };

  const demoResult = stepPlanetDemographics(afterEconomy, tick);
  const allFeedback =
    demoResult.feedback.length > 0 ? [...feedback, ...demoResult.feedback] : feedback;

  const finalPlanet = recalculatePlanetMetrics(demoResult.planet, settings.difficulty);

  return {
    planet: finalPlanet,
    feedback: allFeedback,
  };
}
