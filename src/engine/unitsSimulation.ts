import { BUILDINGS, GAME_CONSTANTS, TERRAIN_METADATA, WALL_LEVELS } from '../data/buildings';
import { DEFAULT_SETTINGS, DIFFICULTIES } from '../data/difficulty';
import { RESOURCES } from '../data/resources';
import { TAX_RATE_CONFIG } from '../data/tech';
import { FEMALE_NAMES, generateAppearance, MALE_NAMES, UNITS } from '../data/units';
import type {
  ChronicleEvent,
  CitizenAppearance,
  CitizenUnit,
  EnemyStructure,
  EnemyUnit,
  EraId,
  GameSettings,
  Gender,
  LifeStage,
  PlanetState,
  ResourceId,
  RivalFaction,
  TechId,
  TileCoord,
  TileState,
  UnitRole,
} from '../types/game';

export interface SimFeedback {
  x: number;
  y: number;
  text: string;
  color: string;
}

export interface SimCombatEffect {
  x: number;
  y: number;
  color: string;
}

type GatherableResource = 'wood' | 'stone' | 'food' | 'copper' | 'iron' | 'gold' | 'diamond';

let unitSeqCounter = 1;
let chronicleSeqCounter = 1;

function nextUnitId(tick: number): string {
  unitSeqCounter += 1;
  return `unit-${tick}-${unitSeqCounter}`;
}

function nextChronicleId(tick: number): string {
  chronicleSeqCounter += 1;
  return `chr-${tick}-${chronicleSeqCounter}`;
}

function hashInt(n: number): number {
  let x = (n | 0) ^ 0x9e3779b9;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return (x ^ (x >>> 16)) >>> 0;
}

function hashFloat(seed: number): number {
  return hashInt(seed) / 4294967296;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function getLifeStageFromAge(age: number): LifeStage {
  if (age < GAME_CONSTANTS.CHILD_TO_ADULT_AGE) {
    return 'child';
  }
  if (age < GAME_CONSTANTS.ADULT_TO_ELDER_AGE) {
    return 'adult';
  }
  return 'elder';
}

function getTile(tiles: TileState[][], x: number, y: number): TileState | undefined {
  return tiles[y]?.[x];
}

function isWalkable(tiles: TileState[][], x: number, y: number): boolean {
  const tile = getTile(tiles, x, y);
  return tile !== undefined && tile.terrain !== 'water';
}

function isBlockingWall(tiles: TileState[][], x: number, y: number): boolean {
  const tile = getTile(tiles, x, y);
  return tile?.building?.type === 'wall' && tile.building.hp > 0;
}

function getTerrainSpeedMultiplier(tiles: TileState[][], x: number, y: number): number {
  const tile = getTile(tiles, Math.floor(x), Math.floor(y));
  if (!tile) return 1;
  const mult = TERRAIN_METADATA[tile.terrain].speedMultiplier;
  return mult > 0 ? mult : 0.6;
}

function findNearestWalkableTile(
  tiles: TileState[][],
  gridWidth: number,
  gridHeight: number,
  originX: number,
  originY: number,
  maxRadius = 6
): TileCoord | null {
  const cx = clamp(Math.floor(originX), 0, gridWidth - 1);
  const cy = clamp(Math.floor(originY), 0, gridHeight - 1);
  if (isWalkable(tiles, cx, cy)) {
    return { x: cx, y: cy };
  }
  for (let r = 1; r <= maxRadius; r++) {
    let best: TileCoord | null = null;
    let bestDistSq = Infinity;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
        const tx = cx + dx;
        const ty = cy + dy;
        if (tx < 0 || ty < 0 || tx >= gridWidth || ty >= gridHeight) continue;
        if (!isWalkable(tiles, tx, ty)) continue;
        const dSq = dx * dx + dy * dy;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          best = { x: tx, y: ty };
        }
      }
    }
    if (best !== null) {
      return best;
    }
  }
  return null;
}

function getGatherableResourceAtTile(tile: TileState | undefined): GatherableResource | null {
  if (!tile) return null;
  if (tile.building?.type === 'farm') return 'food';
  if (tile.resourceAmount <= 0) return null;
  if (tile.terrain === 'forest') return 'wood';
  if (tile.terrain === 'rock') return 'stone';
  if (tile.terrain === 'copper_ore') return 'copper';
  if (tile.terrain === 'iron_ore') return 'iron';
  if (tile.terrain === 'gold_ore') return 'gold';
  if (tile.terrain === 'diamond_ore') return 'diamond';
  return null;
}

function findNearestResourceTile(
  tiles: TileState[][],
  gridWidth: number,
  gridHeight: number,
  originX: number,
  originY: number,
  resourceType: GatherableResource,
  radius = 14
): TileCoord | null {
  const minX = Math.max(0, Math.floor(originX) - radius);
  const maxX = Math.min(gridWidth - 1, Math.floor(originX) + radius);
  const minY = Math.max(0, Math.floor(originY) - radius);
  const maxY = Math.min(gridHeight - 1, Math.floor(originY) + radius);

  let best: TileCoord | null = null;
  let bestDistSq = Infinity;

  for (let y = minY; y <= maxY; y++) {
    const row = tiles[y];
    if (!row) continue;
    for (let x = minX; x <= maxX; x++) {
      const tile = row[x];
      if (!tile) continue;

      let matches = false;
      if (resourceType === 'wood') {
        matches = tile.terrain === 'forest' && tile.resourceAmount > 0;
      } else if (resourceType === 'stone') {
        matches = tile.terrain === 'rock' && tile.resourceAmount > 0;
      } else if (resourceType === 'copper') {
        matches = tile.terrain === 'copper_ore' && tile.resourceAmount > 0;
      } else if (resourceType === 'iron') {
        matches = tile.terrain === 'iron_ore' && tile.resourceAmount > 0;
      } else if (resourceType === 'gold') {
        matches = tile.terrain === 'gold_ore' && tile.resourceAmount > 0;
      } else if (resourceType === 'diamond') {
        matches = tile.terrain === 'diamond_ore' && tile.resourceAmount > 0;
      } else {
        matches = tile.building?.type === 'farm';
      }

      if (!matches) continue;
      const dx = x + 0.5 - originX;
      const dy = y + 0.5 - originY;
      const dSq = dx * dx + dy * dy;
      if (dSq <= radius * radius && dSq < bestDistSq) {
        bestDistSq = dSq;
        best = { x, y };
      }
    }
  }

  return best;
}

function findNearestSafeAutonomousResource(
  tiles: TileState[][],
  gridWidth: number,
  gridHeight: number,
  originX: number,
  originY: number,
  enemies: EnemyUnit[],
  currentEra: EraId,
  radius = 18,
  enemyDangerRadius = 8
): { coord: TileCoord; resource: GatherableResource } | null {
  const minX = Math.max(0, Math.floor(originX) - radius);
  const maxX = Math.min(gridWidth - 1, Math.floor(originX) + radius);
  const minY = Math.max(0, Math.floor(originY) - radius);
  const maxY = Math.min(gridHeight - 1, Math.floor(originY) + radius);
  const dangerSq = enemyDangerRadius * enemyDangerRadius;
  const maxDistSq = radius * radius;

  let best: { coord: TileCoord; resource: GatherableResource } | null = null;
  let bestDistSq = Infinity;

  for (let y = minY; y <= maxY; y++) {
    const row = tiles[y];
    if (!row) continue;
    for (let x = minX; x <= maxX; x++) {
      const tile = row[x];
      if (!tile) continue;

      const res = getGatherableResourceAtTile(tile);
      if (res === null) continue;

      if ((res === 'copper' || res === 'iron') && currentEra < 3) continue;
      if ((res === 'gold' || res === 'diamond') && currentEra < 4) continue;

      const cx = x + 0.5;
      const cy = y + 0.5;
      const dx = cx - originX;
      const dy = cy - originY;
      const dSq = dx * dx + dy * dy;
      if (dSq > maxDistSq || dSq >= bestDistSq) continue;

      let dangerous = false;
      for (const enemy of enemies) {
        if (enemy.hp <= 0) continue;
        const ex = enemy.x - cx;
        const ey = enemy.y - cy;
        if (ex * ex + ey * ey <= dangerSq) {
          dangerous = true;
          break;
        }
      }
      if (dangerous) continue;

      bestDistSq = dSq;
      best = { coord: { x, y }, resource: res };
    }
  }

  return best;
}

function collectDropOffBuildings(
  tiles: TileState[][]
): Array<{ x: number; y: number; accepts: ResourceId[] }> {
  const list: Array<{ x: number; y: number; accepts: ResourceId[] }> = [];
  for (let y = 0; y < tiles.length; y++) {
    const row = tiles[y];
    if (!row) continue;
    for (let x = 0; x < row.length; x++) {
      const tile = row[x];
      if (!tile?.building || tile.building.hp <= 0) continue;
      const def = BUILDINGS[tile.building.type];
      if (def.isDropOffFor && def.isDropOffFor.length > 0) {
        list.push({ x, y, accepts: def.isDropOffFor });
      }
    }
  }
  return list;
}

function findNearestDropOff(
  dropOffs: Array<{ x: number; y: number; accepts: ResourceId[] }>,
  fallback: TileCoord,
  x: number,
  y: number,
  resource: ResourceId
): TileCoord {
  let best = fallback;
  let bestDistSq = Infinity;
  for (const d of dropOffs) {
    if (!d.accepts.includes(resource)) continue;
    const dx = d.x + 0.5 - x;
    const dy = d.y + 0.5 - y;
    const dSq = dx * dx + dy * dy;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      best = { x: d.x, y: d.y };
    }
  }
  return best;
}

function moveWithWaterAvoidance(
  x: number,
  y: number,
  destX: number,
  destY: number,
  maxStep: number,
  tiles: TileState[][],
  gridWidth: number,
  gridHeight: number
): { x: number; y: number; remainingDist: number } {
  const dx = destX - x;
  const dy = destY - y;
  const dist = Math.hypot(dx, dy);
  if (dist <= 1e-6) {
    return { x: destX, y: destY, remainingDist: 0 };
  }

  const step = Math.min(dist, maxStep);
  const ux = dx / dist;
  const uy = dy / dist;

  const tryPos = (candX: number, candY: number): boolean => {
    const cx = clamp(candX, 0.15, gridWidth - 0.15);
    const cy = clamp(candY, 0.15, gridHeight - 0.15);
    return isWalkable(tiles, Math.floor(cx), Math.floor(cy));
  };

  const directX = clamp(x + ux * step, 0.15, gridWidth - 0.15);
  const directY = clamp(y + uy * step, 0.15, gridHeight - 0.15);
  if (tryPos(directX, directY)) {
    return {
      x: directX,
      y: directY,
      remainingDist: Math.hypot(destX - directX, destY - directY),
    };
  }

  const steerAngles = [
    Math.PI / 4,
    -Math.PI / 4,
    Math.PI / 2,
    -Math.PI / 2,
    (3 * Math.PI) / 4,
    -(3 * Math.PI) / 4,
  ];
  for (const angle of steerAngles) {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const sx = ux * cos - uy * sin;
    const sy = ux * sin + uy * cos;
    const candX = clamp(x + sx * step, 0.15, gridWidth - 0.15);
    const candY = clamp(y + sy * step, 0.15, gridHeight - 0.15);
    if (tryPos(candX, candY)) {
      return {
        x: candX,
        y: candY,
        remainingDist: Math.hypot(destX - candX, destY - candY),
      };
    }
  }

  return { x, y, remainingDist: dist };
}

function moveEnemyWithWallAndWaterCheck(
  x: number,
  y: number,
  destX: number,
  destY: number,
  maxStep: number,
  tiles: TileState[][],
  gridWidth: number,
  gridHeight: number
): { x: number; y: number; remainingDist: number; blockedWall: TileCoord | null } {
  const dx = destX - x;
  const dy = destY - y;
  const dist = Math.hypot(dx, dy);
  if (dist <= 1e-6) {
    return { x: destX, y: destY, remainingDist: 0, blockedWall: null };
  }

  const step = Math.min(dist, maxStep);
  const ux = dx / dist;
  const uy = dy / dist;

  const directX = clamp(x + ux * step, 0.15, gridWidth - 0.15);
  const directY = clamp(y + uy * step, 0.15, gridHeight - 0.15);
  const directTx = Math.floor(directX);
  const directTy = Math.floor(directY);

  // Walls strictly block enemy passage — stop and return the blocking wall so enemy attacks it!
  if (isBlockingWall(tiles, directTx, directTy)) {
    return {
      x,
      y,
      remainingDist: dist,
      blockedWall: { x: directTx, y: directTy },
    };
  }

  if (isWalkable(tiles, directTx, directTy)) {
    return {
      x: directX,
      y: directY,
      remainingDist: Math.hypot(destX - directX, destY - directY),
      blockedWall: null,
    };
  }

  // Steer around water while still respecting walls
  const steerAngles = [
    Math.PI / 4,
    -Math.PI / 4,
    Math.PI / 2,
    -Math.PI / 2,
    (3 * Math.PI) / 4,
    -(3 * Math.PI) / 4,
  ];
  let fallbackWall: TileCoord | null = null;
  for (const angle of steerAngles) {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const sx = ux * cos - uy * sin;
    const sy = ux * sin + uy * cos;
    const candX = clamp(x + sx * step, 0.15, gridWidth - 0.15);
    const candY = clamp(y + sy * step, 0.15, gridHeight - 0.15);
    const tx = Math.floor(candX);
    const ty = Math.floor(candY);
    if (isBlockingWall(tiles, tx, ty)) {
      if (fallbackWall === null) {
        fallbackWall = { x: tx, y: ty };
      }
      continue;
    }
    if (isWalkable(tiles, tx, ty)) {
      return {
        x: candX,
        y: candY,
        remainingDist: Math.hypot(destX - candX, destY - candY),
        blockedWall: null,
      };
    }
  }

  return { x, y, remainingDist: dist, blockedWall: fallbackWall };
}

function findNearestPlayerBuildingInRange(
  tiles: TileState[][],
  gridWidth: number,
  gridHeight: number,
  x: number,
  y: number,
  range: number
): TileCoord | null {
  const rCeil = Math.ceil(range);
  const minX = Math.max(0, Math.floor(x) - rCeil);
  const maxX = Math.min(gridWidth - 1, Math.floor(x) + rCeil);
  const minY = Math.max(0, Math.floor(y) - rCeil);
  const maxY = Math.min(gridHeight - 1, Math.floor(y) + rCeil);
  const rangeSq = range * range;

  let best: TileCoord | null = null;
  let bestScore = Infinity;

  for (let ty = minY; ty <= maxY; ty++) {
    const row = tiles[ty];
    if (!row) continue;
    for (let tx = minX; tx <= maxX; tx++) {
      const building = row[tx]?.building;
      if (!building || building.hp <= 0) continue;
      const dx = tx + 0.5 - x;
      const dy = ty + 0.5 - y;
      const dSq = dx * dx + dy * dy;
      if (dSq > rangeSq) continue;

      // Slight priority for defensive walls/watchtowers or town_hall when close
      const priorityBias =
        building.type === 'wall' || building.type === 'watchtower'
          ? 0.85
          : building.type === 'town_hall'
            ? 0.9
            : 1.0;
      const score = dSq * priorityBias;
      if (score < bestScore) {
        bestScore = score;
        best = { x: tx, y: ty };
      }
    }
  }

  return best;
}

function getResourceDepositMeta(res: ResourceId): { label: string; color: string } {
  const def = RESOURCES[res];
  return {
    label: def.name,
    color: def.accentHex,
  };
}

function formatLootSummary(loot: Partial<Record<ResourceId, number>>): string {
  const parts: string[] = [];
  for (const [key, amount] of Object.entries(loot)) {
    if (amount === undefined || amount <= 0) continue;
    const resId = key as ResourceId;
    parts.push(`+${amount} ${RESOURCES[resId].name}`);
  }
  return parts.join(', ');
}

export function getEffectiveUnitStats(
  unit: CitizenUnit,
  allUnits: CitizenUnit[],
  unlockedTechs: TechId[] = []
): { attack: number; defense: number; hasCaptainAura: boolean } {
  const base = UNITS[unit.role];
  const hasWarDoctrine =
    base.category === 'military' && unlockedTechs.includes('war_doctrine');
  const techAtkMult = hasWarDoctrine ? 1.2 : 1;
  const techDefMult = hasWarDoctrine ? 1.15 : 1;

  if (unit.isCaptain) {
    return {
      attack: Math.round(
        base.attack * (1 + GAME_CONSTANTS.CAPTAIN_SELF_ATK_BONUS) * techAtkMult
      ),
      defense: Math.round(
        base.defense * (1 + GAME_CONSTANTS.CAPTAIN_SELF_DEF_BONUS) * techDefMult
      ),
      hasCaptainAura: false,
    };
  }

  const auraRadiusSq = GAME_CONSTANTS.CAPTAIN_AURA_RADIUS * GAME_CONSTANTS.CAPTAIN_AURA_RADIUS;
  let hasCaptainAura = false;
  for (const other of allUnits) {
    if (!other.isCaptain || other.hp <= 0 || other.id === unit.id) continue;
    const dx = other.x - unit.x;
    const dy = other.y - unit.y;
    if (dx * dx + dy * dy <= auraRadiusSq) {
      hasCaptainAura = true;
      break;
    }
  }

  if (hasCaptainAura) {
    return {
      attack: Math.round(
        base.attack * (1 + GAME_CONSTANTS.CAPTAIN_AURA_ATK_BONUS) * techAtkMult
      ),
      defense: Math.round(
        base.defense * (1 + GAME_CONSTANTS.CAPTAIN_AURA_DEF_BONUS) * techDefMult
      ),
      hasCaptainAura: true,
    };
  }

  return {
    attack: Math.round(base.attack * techAtkMult),
    defense: Math.round(base.defense * techDefMult),
    hasCaptainAura: false,
  };
}

export function createCitizen(params: {
  id: string;
  x: number;
  y: number;
  role: UnitRole;
  gender: Gender;
  age: number;
  seed: number;
  parentIds?: [string, string] | null;
  appearanceOverride?: Partial<CitizenAppearance>;
}): CitizenUnit {
  const names = params.gender === 'M' ? MALE_NAMES : FEMALE_NAMES;
  const nameIdx = hashInt(params.seed) % names.length;
  const fallbackName = params.gender === 'M' ? 'Aldeão' : 'Aldeã';
  const name = names[nameIdx] ?? fallbackName;
  const maxAge = 64 + (hashInt(params.seed + 7919) % 19); // 64..82
  const lifeStage = getLifeStageFromAge(params.age);
  const unitDef = UNITS[params.role];
  const baseAppearance = generateAppearance(params.gender, params.seed);
  const appearance: CitizenAppearance = params.appearanceOverride
    ? { ...baseAppearance, ...params.appearanceOverride }
    : baseAppearance;

  return {
    id: params.id,
    name,
    gender: params.gender,
    role: params.role,
    appearance,
    isCaptain: false,
    kills: 0,
    hp: unitDef.maxHp,
    maxHp: unitDef.maxHp,
    attackCooldownTimer: 0,
    idleTimer: 0,
    x: params.x,
    y: params.y,
    targetX: null,
    targetY: null,
    task: 'idle',
    targetResourceTile: null,
    preferredResourceType: null,
    targetEnemyId: null,
    targetStructureId: null,
    carryingResource: null,
    carryingAmount: 0,
    gatherProgress: 0,
    age: params.age,
    maxAge,
    lifeStage,
    spouseId: null,
    childrenIds: [],
    parentIds: params.parentIds ?? null,
    birthCooldown: 0,
  };
}

export function spawnUnitsNearTile(
  planet: PlanetState,
  originX: number,
  originY: number,
  count: number,
  role: UnitRole,
  tick: number
): CitizenUnit[] {
  const candidates: TileCoord[] = [];
  const fallbackCandidates: TileCoord[] = [];

  for (let r = 1; r <= 7 && candidates.length < count * 3; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
        const tx = originX + dx;
        const ty = originY + dy;
        if (tx < 0 || ty < 0 || tx >= planet.gridWidth || ty >= planet.gridHeight) continue;
        const tile = getTile(planet.tiles, tx, ty);
        if (!tile || tile.terrain === 'water') continue;
        if (tile.building === null) {
          candidates.push({ x: tx, y: ty });
        } else {
          fallbackCandidates.push({ x: tx, y: ty });
        }
      }
    }
  }

  const pool =
    candidates.length > 0
      ? candidates
      : fallbackCandidates.length > 0
        ? fallbackCandidates
        : [{ x: planet.townHallCoord.x, y: planet.townHallCoord.y }];

  const spawned: CitizenUnit[] = [];
  const baseCount = planet.units.length;

  for (let i = 0; i < count; i++) {
    const coord = pool[i % pool.length] ?? planet.townHallCoord;
    const seed = hashInt(planet.seed + tick * 131 + (baseCount + i) * 977 + i * 37);
    const gender: Gender =
      role === 'villager'
        ? (baseCount + i) % 2 === 0
          ? 'M'
          : 'F'
        : hashInt(seed + 13) % 3 === 0
          ? 'F'
          : 'M';
    const age = 19 + (hashInt(seed + 29) % 8); // 19..26
    const jitterX = (hashFloat(seed + 41) - 0.5) * 0.42;
    const jitterY = (hashFloat(seed + 53) - 0.5) * 0.42;

    spawned.push(
      createCitizen({
        id: nextUnitId(tick),
        x: clamp(coord.x + 0.5 + jitterX, 0.2, planet.gridWidth - 0.2),
        y: clamp(coord.y + 0.5 + jitterY, 0.2, planet.gridHeight - 0.2),
        role,
        gender,
        age,
        seed,
      })
    );
  }

  return spawned;
}

export function assignUnitsCommand(
  planet: PlanetState,
  unitIds: string[],
  targetX: number,
  targetY: number
): { planet: PlanetState; actionText: string; pingColor: string } {
  if (unitIds.length === 0) {
    return {
      planet,
      actionText: 'Nenhuma unidade selecionada.',
      pingColor: '#94a3b8',
    };
  }

  if (
    targetX < 0 ||
    targetY < 0 ||
    targetX >= planet.gridWidth ||
    targetY >= planet.gridHeight
  ) {
    return {
      planet,
      actionText: 'Destino fora dos limites do mapa.',
      pingColor: '#ef4444',
    };
  }

  const selectedSet = new Set(unitIds);
  const selectedUnits = planet.units.filter((u) => selectedSet.has(u.id) && u.hp > 0);
  if (selectedUnits.length === 0) {
    return {
      planet,
      actionText: 'Nenhuma unidade selecionada.',
      pingColor: '#94a3b8',
    };
  }

  // 1. Check Combat Targets First!
  const clickWorldX = targetX + 0.5;
  const clickWorldY = targetY + 0.5;

  let clickedEnemy: EnemyUnit | null = null;
  let bestEnemyDist = 1.25;
  for (const enemy of planet.enemyUnits) {
    if (enemy.hp <= 0) continue;
    const d = Math.hypot(enemy.x - clickWorldX, enemy.y - clickWorldY);
    if (d <= bestEnemyDist) {
      bestEnemyDist = d;
      clickedEnemy = enemy;
    }
  }

  if (clickedEnemy !== null) {
    let attackers = 0;
    const enemyRef = clickedEnemy;
    const nextUnits = planet.units.map((unit) => {
      if (!selectedSet.has(unit.id)) return unit;
      const canFight = UNITS[unit.role].category === 'military' || unit.lifeStage === 'adult';
      if (!canFight) {
        return {
          ...unit,
          task: 'moving' as const,
          idleTimer: 0,
          targetX: clamp(enemyRef.x, 0.2, planet.gridWidth - 0.2),
          targetY: clamp(enemyRef.y, 0.2, planet.gridHeight - 0.2),
          targetEnemyId: null,
          targetStructureId: null,
          targetResourceTile: null,
          preferredResourceType: null,
        };
      }
      attackers += 1;
      return {
        ...unit,
        task: 'attacking' as const,
        idleTimer: 0,
        targetEnemyId: enemyRef.id,
        targetStructureId: null,
        targetX: enemyRef.x,
        targetY: enemyRef.y,
        targetResourceTile: null,
        preferredResourceType: null,
      };
    });

    const countLabel = attackers > 0 ? attackers : selectedUnits.length;
    const actionText =
      countLabel === 1
        ? `1 unidade atacando ${enemyRef.name}!`
        : `${countLabel} unidades atacando ${enemyRef.name}!`;

    return {
      planet: {
        ...planet,
        units: nextUnits,
      },
      actionText,
      pingColor: '#ef4444',
    };
  }

  let clickedStructure: EnemyStructure | null = null;
  let bestStructDist = 1.4;
  for (const struct of planet.enemyStructures) {
    if (struct.hp <= 0) continue;
    const d = Math.hypot(struct.x - targetX, struct.y - targetY);
    if (d <= bestStructDist) {
      bestStructDist = d;
      clickedStructure = struct;
    }
  }

  if (clickedStructure !== null) {
    let besiegers = 0;
    const structRef = clickedStructure;
    const nextUnits = planet.units.map((unit) => {
      if (!selectedSet.has(unit.id)) return unit;
      const canFight = UNITS[unit.role].category === 'military' || unit.lifeStage === 'adult';
      if (!canFight) {
        return {
          ...unit,
          task: 'moving' as const,
          idleTimer: 0,
          targetX: structRef.x + 0.5,
          targetY: structRef.y + 0.5,
          targetEnemyId: null,
          targetStructureId: null,
          targetResourceTile: null,
          preferredResourceType: null,
        };
      }
      besiegers += 1;
      return {
        ...unit,
        task: 'attacking' as const,
        idleTimer: 0,
        targetEnemyId: null,
        targetStructureId: structRef.id,
        targetX: structRef.x + 0.5,
        targetY: structRef.y + 0.5,
        targetResourceTile: null,
        preferredResourceType: null,
      };
    });

    const countLabel = besiegers > 0 ? besiegers : selectedUnits.length;
    const actionText =
      countLabel === 1
        ? `1 unidade sitiando ${structRef.name}!`
        : `${countLabel} unidades sitiando ${structRef.name}!`;

    return {
      planet: {
        ...planet,
        units: nextUnits,
      },
      actionText,
      pingColor: '#ef4444',
    };
  }

  // 2. Walkability & Resource Gathering / Movement
  const resolved = findNearestWalkableTile(
    planet.tiles,
    planet.gridWidth,
    planet.gridHeight,
    targetX,
    targetY,
    4
  );

  if (!resolved) {
    return {
      planet,
      actionText: 'Destino intransponível (Água).',
      pingColor: '#ef4444',
    };
  }

  const targetTile = getTile(planet.tiles, resolved.x, resolved.y);
  if (!targetTile) {
    return {
      planet,
      actionText: 'Destino inválido.',
      pingColor: '#ef4444',
    };
  }

  const gatherable = getGatherableResourceAtTile(targetTile);

  const cols = Math.max(1, Math.ceil(Math.sqrt(selectedUnits.length)));
  let moveOrderIdx = 0;
  let villagersAssignedResource = 0;
  let militaryMoved = 0;
  let totalOrdered = 0;

  const nextUnits = planet.units.map((unit) => {
    if (!selectedSet.has(unit.id)) return unit;
    totalOrdered += 1;

    const isAdultVillager = unit.role === 'villager' && unit.lifeStage === 'adult';
    if (isAdultVillager && gatherable !== null) {
      villagersAssignedResource += 1;
      return {
        ...unit,
        task: 'moving' as const,
        idleTimer: 0,
        targetResourceTile: { x: resolved.x, y: resolved.y },
        preferredResourceType: gatherable,
        targetEnemyId: null,
        targetStructureId: null,
        targetX: resolved.x + 0.5,
        targetY: resolved.y + 0.5,
      };
    }

    if (UNITS[unit.role].category === 'military') {
      militaryMoved += 1;
    }

    const row = Math.floor(moveOrderIdx / cols);
    const col = moveOrderIdx % cols;
    const totalRows = Math.ceil(selectedUnits.length / cols);
    moveOrderIdx += 1;

    const spacing = selectedUnits.length > 1 ? 0.38 : 0;
    const offsetX = (col - (cols - 1) / 2) * spacing;
    const offsetY = (row - (totalRows - 1) / 2) * spacing;

    let destX = clamp(resolved.x + 0.5 + offsetX, 0.2, planet.gridWidth - 0.2);
    let destY = clamp(resolved.y + 0.5 + offsetY, 0.2, planet.gridHeight - 0.2);
    if (!isWalkable(planet.tiles, Math.floor(destX), Math.floor(destY))) {
      destX = resolved.x + 0.5;
      destY = resolved.y + 0.5;
    }

    return {
      ...unit,
      task: 'moving' as const,
      idleTimer: 0,
      targetResourceTile: null,
      preferredResourceType: null,
      targetEnemyId: null,
      targetStructureId: null,
      targetX: destX,
      targetY: destY,
    };
  });

  let pingColor = '#10b981';
  let actionText: string;

  if (villagersAssignedResource > 0 && gatherable === 'wood') {
    pingColor = '#f59e0b';
    actionText =
      villagersAssignedResource === 1
        ? `1 aldeão enviado para cortar Floresta [${resolved.x}, ${resolved.y}].`
        : `${villagersAssignedResource} aldeões enviados para cortar Floresta [${resolved.x}, ${resolved.y}].`;
  } else if (villagersAssignedResource > 0 && gatherable === 'stone') {
    pingColor = '#cbd5e1';
    actionText =
      villagersAssignedResource === 1
        ? `1 aldeão enviado para minerar Rocha [${resolved.x}, ${resolved.y}].`
        : `${villagersAssignedResource} aldeões enviados para minerar Rocha [${resolved.x}, ${resolved.y}].`;
  } else if (villagersAssignedResource > 0 && gatherable === 'copper') {
    pingColor = '#ea580c';
    actionText =
      villagersAssignedResource === 1
        ? `1 aldeão enviado para minerar Cobre [${resolved.x}, ${resolved.y}].`
        : `${villagersAssignedResource} aldeões enviados para minerar Cobre [${resolved.x}, ${resolved.y}].`;
  } else if (villagersAssignedResource > 0 && gatherable === 'iron') {
    pingColor = '#94a3b8';
    actionText =
      villagersAssignedResource === 1
        ? `1 aldeão enviado para minerar Ferro [${resolved.x}, ${resolved.y}].`
        : `${villagersAssignedResource} aldeões enviados para minerar Ferro [${resolved.x}, ${resolved.y}].`;
  } else if (villagersAssignedResource > 0 && gatherable === 'gold') {
    pingColor = '#facc15';
    actionText =
      villagersAssignedResource === 1
        ? `1 aldeão enviado para minerar Ouro [${resolved.x}, ${resolved.y}].`
        : `${villagersAssignedResource} aldeões enviados para minerar Ouro [${resolved.x}, ${resolved.y}].`;
  } else if (villagersAssignedResource > 0 && gatherable === 'diamond') {
    pingColor = '#22d3ee';
    actionText =
      villagersAssignedResource === 1
        ? `1 aldeão enviado para escavar Diamante [${resolved.x}, ${resolved.y}].`
        : `${villagersAssignedResource} aldeões enviados para escavar Diamante [${resolved.x}, ${resolved.y}].`;
  } else if (villagersAssignedResource > 0 && gatherable === 'food') {
    pingColor = '#84cc16';
    actionText =
      villagersAssignedResource === 1
        ? `1 aldeão enviado para colher Fazenda [${resolved.x}, ${resolved.y}].`
        : `${villagersAssignedResource} aldeões enviados para colher Fazenda [${resolved.x}, ${resolved.y}].`;
  } else if (militaryMoved === totalOrdered) {
    actionText =
      militaryMoved === 1
        ? `1 unidade militar marchando para [${resolved.x}, ${resolved.y}].`
        : `${militaryMoved} unidades militares marchando para [${resolved.x}, ${resolved.y}].`;
  } else {
    actionText =
      totalOrdered === 1
        ? `1 unidade movendo-se para [${resolved.x}, ${resolved.y}].`
        : `${totalOrdered} unidades movendo-se para [${resolved.x}, ${resolved.y}].`;
  }

  return {
    planet: {
      ...planet,
      units: nextUnits,
    },
    actionText,
    pingColor,
  };
}

export function stepPlanetUnitsSubTick(
  planet: PlanetState,
  dtSeconds: number,
  tick: number,
  settings: GameSettings = DEFAULT_SETTINGS,
  currentEra: EraId = 1
): {
  planet: PlanetState;
  feedback: SimFeedback[];
  combatEffects: SimCombatEffect[];
  townHallDestroyed: boolean;
} {
  const feedback: SimFeedback[] = [];
  const combatEffects: SimCombatEffect[] = [];
  let townHallDestroyed = false;

  const unlockedTechs = planet.nation.unlockedTechs;
  const hasReinforcedWalls = unlockedTechs.includes('reinforced_walls');
  const diffCfg = DIFFICULTIES[settings.difficulty];
  const gatherMult = diffCfg.playerGatherMult;

  let tiles = planet.tiles;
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

  let resources = planet.resources;
  let resourcesCloned = false;
  const addResource = (res: ResourceId, amount: number): void => {
    if (!resourcesCloned) {
      resources = { ...resources };
      resourcesCloned = true;
    }
    resources[res] = round3(resources[res] + amount);
  };

  const newChronicleEvents: ChronicleEvent[] = [];
  let dropOffsCache: Array<{ x: number; y: number; accepts: ResourceId[] }> | null = null;
  const getDropOffs = (): Array<{ x: number; y: number; accepts: ResourceId[] }> => {
    if (dropOffsCache === null) {
      dropOffsCache = collectDropOffBuildings(tiles);
    }
    return dropOffsCache;
  };

  // Clone mutable copies for combat/movement resolution
  const workingUnits: CitizenUnit[] = planet.units.map((u) => ({
    ...u,
    attackCooldownTimer: Math.max(0, round3(u.attackCooldownTimer - dtSeconds)),
  }));
  const workingEnemies: EnemyUnit[] = planet.enemyUnits.map((e) => ({
    ...e,
    attackCooldownTimer: Math.max(0, round3(e.attackCooldownTimer - dtSeconds)),
  }));
  const workingStructures: EnemyStructure[] = planet.enemyStructures.map((s) => ({ ...s }));
  const workingFactions: RivalFaction[] = planet.factions.map((f) => ({ ...f }));

  const findNearestLivingEnemy = (x: number, y: number, radius: number): EnemyUnit | null => {
    const rSq = radius * radius;
    let best: EnemyUnit | null = null;
    let bestDistSq = rSq;
    for (const enemy of workingEnemies) {
      if (enemy.hp <= 0) continue;
      const dx = enemy.x - x;
      const dy = enemy.y - y;
      const dSq = dx * dx + dy * dy;
      if (dSq <= bestDistSq) {
        bestDistSq = dSq;
        best = enemy;
      }
    }
    return best;
  };

  const findNearestLivingStructure = (
    x: number,
    y: number,
    radius: number
  ): EnemyStructure | null => {
    const rSq = radius * radius;
    let best: EnemyStructure | null = null;
    let bestDistSq = rSq;
    for (const struct of workingStructures) {
      if (struct.hp <= 0) continue;
      const dx = struct.x + 0.5 - x;
      const dy = struct.y + 0.5 - y;
      const dSq = dx * dx + dy * dy;
      if (dSq <= bestDistSq) {
        bestDistSq = dSq;
        best = struct;
      }
    }
    return best;
  };

  // --- PHASE 0: WATCHTOWER AUTO-DEFENSE ---
  const towerDamage = Math.round(
    GAME_CONSTANTS.WATCHTOWER_DAMAGE * (hasReinforcedWalls ? 1.25 : 1)
  );
  for (let y = 0; y < tiles.length; y++) {
    const row = tiles[y];
    if (!row) continue;
    for (let x = 0; x < row.length; x++) {
      const building = row[x]?.building;
      if (!building || building.type !== 'watchtower' || building.hp <= 0) continue;

      const prevCooldown = building.attackCooldownTimer ?? 0;
      const nextCooldown = Math.max(0, round3(prevCooldown - dtSeconds));

      if (nextCooldown <= 0) {
        const target = findNearestLivingEnemy(x + 0.5, y + 0.5, GAME_CONSTANTS.WATCHTOWER_RANGE);
        if (target) {
          target.hp = Math.max(0, target.hp - towerDamage);
          const mutTile = getMutableTile(x, y);
          if (mutTile?.building) {
            mutTile.building = {
              ...mutTile.building,
              attackCooldownTimer: GAME_CONSTANTS.WATCHTOWER_COOLDOWN,
            };
          }
          combatEffects.push({
            x: target.x,
            y: target.y,
            color: '#38bdf8',
          });
          if (target.hp <= 0) {
            feedback.push({
              x: Math.floor(target.x),
              y: Math.floor(target.y),
              text: '✦ Abate (Torre)',
              color: '#38bdf8',
            });
          }
        } else if (prevCooldown > 0) {
          const mutTile = getMutableTile(x, y);
          if (mutTile?.building) {
            mutTile.building = {
              ...mutTile.building,
              attackCooldownTimer: 0,
            };
          }
        }
      } else if (nextCooldown !== prevCooldown) {
        const mutTile = getMutableTile(x, y);
        if (mutTile?.building) {
          mutTile.building = {
            ...mutTile.building,
            attackCooldownTimer: nextCooldown,
          };
        }
      }
    }
  }

  const sendToDropOff = (unit: CitizenUnit, fallbackRes: ResourceId): void => {
    const res = unit.carryingResource ?? fallbackRes;
    const dropOff = findNearestDropOff(getDropOffs(), planet.townHallCoord, unit.x, unit.y, res);
    unit.task = 'returning';
    unit.targetX = dropOff.x + 0.5;
    unit.targetY = dropOff.y + 0.5;
    unit.gatherProgress = 0;
  };

  const searchNextResource = (unit: CitizenUnit): void => {
    if (!unit.preferredResourceType) {
      unit.task = 'idle';
      unit.targetX = null;
      unit.targetY = null;
      unit.targetResourceTile = null;
      unit.gatherProgress = 0;
      return;
    }
    const found = findNearestResourceTile(
      tiles,
      planet.gridWidth,
      planet.gridHeight,
      unit.x,
      unit.y,
      unit.preferredResourceType,
      14
    );
    if (found) {
      unit.task = 'moving';
      unit.targetResourceTile = found;
      unit.targetX = found.x + 0.5;
      unit.targetY = found.y + 0.5;
      unit.gatherProgress = 0;
    } else {
      unit.task = 'idle';
      unit.targetX = null;
      unit.targetY = null;
      unit.targetResourceTile = null;
      unit.gatherProgress = 0;
    }
  };

  const villagerDef = UNITS.villager;
  const thCenterX = planet.townHallCoord.x + 0.5;
  const thCenterY = planet.townHallCoord.y + 0.5;

  // --- PHASE 1: ALLIED UNITS ---
  for (let uIdx = 0; uIdx < workingUnits.length; uIdx++) {
    const unit = workingUnits[uIdx];
    if (!unit || unit.hp <= 0) continue;

    const roleDef = UNITS[unit.role];
    const isMilitary = roleDef.category === 'military';
    const lifeMultiplier =
      unit.lifeStage === 'elder' ? 0.55 : unit.lifeStage === 'child' ? 0.7 : 1;
    const terrainMult = getTerrainSpeedMultiplier(tiles, unit.x, unit.y);
    const maxStep = roleDef.speed * lifeMultiplier * terrainMult * dtSeconds;

    // 1A. Villager Auto-Flee when enemies come close!
    if (unit.role === 'villager' && settings.autoFleeVillagers) {
      const threat = findNearestLivingEnemy(unit.x, unit.y, GAME_CONSTANTS.VILLAGER_FLEE_RADIUS);
      if (threat !== null) {
        const awayDx = unit.x - threat.x;
        const awayDy = unit.y - threat.y;
        const awayLen = Math.hypot(awayDx, awayDy) || 1;
        const awayUx = awayDx / awayLen;
        const awayUy = awayDy / awayLen;

        const thDx = thCenterX - unit.x;
        const thDy = thCenterY - unit.y;
        const thLen = Math.hypot(thDx, thDy);
        const thUx = thLen > 0.01 ? thDx / thLen : 0;
        const thUy = thLen > 0.01 ? thDy / thLen : 0;

        // Only blend toward Town Hall if Town Hall is safely in the direction AWAY from the threat
        const dotAwayTh = awayUx * thUx + awayUy * thUy;
        const threatDistToTh = Math.hypot(threat.x - thCenterX, threat.y - thCenterY);
        const unitDistToTh = thLen;
        const thIsSafeRefuge = dotAwayTh > 0.15 && threatDistToTh > unitDistToTh;

        const blendX = thIsSafeRefuge ? awayUx * 0.65 + thUx * 0.35 : awayUx;
        const blendY = thIsSafeRefuge ? awayUy * 0.65 + thUy * 0.35 : awayUy;
        const blendLen = Math.hypot(blendX, blendY) || 1;

        const fleeDestX = clamp(
          unit.x + (blendX / blendLen) * 4.8,
          0.3,
          planet.gridWidth - 0.3
        );
        const fleeDestY = clamp(
          unit.y + (blendY / blendLen) * 4.8,
          0.3,
          planet.gridHeight - 0.3
        );

        unit.task = 'fleeing';
        unit.idleTimer = 0;
        unit.targetEnemyId = null;
        unit.targetStructureId = null;
        unit.targetX = fleeDestX;
        unit.targetY = fleeDestY;

        const moved = moveWithWaterAvoidance(
          unit.x,
          unit.y,
          fleeDestX,
          fleeDestY,
          maxStep * 1.15,
          tiles,
          planet.gridWidth,
          planet.gridHeight
        );
        unit.x = moved.x;
        unit.y = moved.y;
        continue;
      }

      if (unit.task === 'fleeing') {
        const distantThreat = findNearestLivingEnemy(unit.x, unit.y, 9.0);
        if (distantThreat === null) {
          unit.task = 'idle';
          unit.targetX = null;
          unit.targetY = null;
          unit.idleTimer = 0;
        } else {
          // Move toward Town Hall only if the threat isn't camping at Town Hall; otherwise keep distancing
          const threatDistToTh = Math.hypot(distantThreat.x - thCenterX, distantThreat.y - thCenterY);
          const unitDistToTh = Math.hypot(unit.x - thCenterX, unit.y - thCenterY);
          let safeX = thCenterX;
          let safeY = thCenterY;
          if (threatDistToTh <= unitDistToTh) {
            const awayDx = unit.x - distantThreat.x;
            const awayDy = unit.y - distantThreat.y;
            const awayLen = Math.hypot(awayDx, awayDy) || 1;
            safeX = clamp(unit.x + (awayDx / awayLen) * 4.0, 0.3, planet.gridWidth - 0.3);
            safeY = clamp(unit.y + (awayDy / awayLen) * 4.0, 0.3, planet.gridHeight - 0.3);
          }

          const moved = moveWithWaterAvoidance(
            unit.x,
            unit.y,
            safeX,
            safeY,
            maxStep * 1.15,
            tiles,
            planet.gridWidth,
            planet.gridHeight
          );
          unit.x = moved.x;
          unit.y = moved.y;
          unit.targetX = safeX;
          unit.targetY = safeY;
          if (threatDistToTh > unitDistToTh && Math.hypot(thCenterX - unit.x, thCenterY - unit.y) <= 2.2) {
            unit.task = 'idle';
            unit.targetX = null;
            unit.targetY = null;
            unit.idleTimer = 0;
          }
        }
        continue;
      }
    } else if (unit.task === 'fleeing') {
      unit.task = 'idle';
      unit.targetX = null;
      unit.targetY = null;
    }

    // 1B. Allied Military Auto-Defense (6.5 tiles radius)
    if (isMilitary && (unit.task === 'idle' || unit.task === 'moving')) {
      const nearbyEnemy = findNearestLivingEnemy(unit.x, unit.y, 6.5);
      if (nearbyEnemy) {
        unit.task = 'attacking';
        unit.targetEnemyId = nearbyEnemy.id;
        unit.targetStructureId = null;
        unit.targetX = nearbyEnemy.x;
        unit.targetY = nearbyEnemy.y;
      } else {
        const nearbyStruct = findNearestLivingStructure(unit.x, unit.y, 4.5);
        if (nearbyStruct) {
          unit.task = 'attacking';
          unit.targetStructureId = nearbyStruct.id;
          unit.targetEnemyId = null;
          unit.targetX = nearbyStruct.x + 0.5;
          unit.targetY = nearbyStruct.y + 0.5;
        }
      }
    }

    // 1C. Autonomous Idle Villager AI
    if (unit.task === 'idle') {
      if (unit.role === 'villager' && unit.lifeStage === 'adult' && settings.autonomousVillagers) {
        unit.idleTimer = round3((unit.idleTimer ?? 0) + dtSeconds);
        if (unit.idleTimer >= GAME_CONSTANTS.VILLAGER_AUTONOMOUS_IDLE_SECONDS) {
          unit.idleTimer = 0;
          const safeRes = findNearestSafeAutonomousResource(
            tiles,
            planet.gridWidth,
            planet.gridHeight,
            unit.x,
            unit.y,
            workingEnemies,
            currentEra,
            18,
            8
          );
          if (safeRes !== null) {
            unit.task = 'moving';
            unit.targetResourceTile = safeRes.coord;
            unit.preferredResourceType = safeRes.resource;
            unit.targetX = safeRes.coord.x + 0.5;
            unit.targetY = safeRes.coord.y + 0.5;
          } else {
            // Gently stroll to a nearby safe walkable plains tile around Town Hall
            const strollSeed = hashInt(planet.seed + tick * 71 + uIdx * 193);
            const angle = hashFloat(strollSeed + 11) * Math.PI * 2;
            const radius = 1.5 + hashFloat(strollSeed + 23) * 4.0;
            const sx = clamp(
              Math.floor(thCenterX + Math.cos(angle) * radius),
              0,
              planet.gridWidth - 1
            );
            const sy = clamp(
              Math.floor(thCenterY + Math.sin(angle) * radius),
              0,
              planet.gridHeight - 1
            );
            if (isWalkable(tiles, sx, sy)) {
              unit.task = 'moving';
              unit.targetResourceTile = null;
              unit.preferredResourceType = null;
              unit.targetX = sx + 0.5;
              unit.targetY = sy + 0.5;
            }
          }
        }
      }
      continue;
    }

    unit.idleTimer = 0;

    if (unit.task === 'attacking') {
      let targetEnemy: EnemyUnit | null = null;
      if (unit.targetEnemyId !== null) {
        targetEnemy =
          workingEnemies.find((e) => e.id === unit.targetEnemyId && e.hp > 0) ?? null;
      }

      let targetStruct: EnemyStructure | null = null;
      if (targetEnemy === null && unit.targetStructureId !== null) {
        targetStruct =
          workingStructures.find((s) => s.id === unit.targetStructureId && s.hp > 0) ?? null;
      }

      // Target died or missing -> acquire next nearby enemy or structure
      if (targetEnemy === null && targetStruct === null) {
        const nextEnemy = findNearestLivingEnemy(unit.x, unit.y, 7.0);
        if (nextEnemy) {
          targetEnemy = nextEnemy;
          unit.targetEnemyId = nextEnemy.id;
          unit.targetStructureId = null;
        } else {
          const nextStruct = findNearestLivingStructure(unit.x, unit.y, 5.5);
          if (nextStruct) {
            targetStruct = nextStruct;
            unit.targetStructureId = nextStruct.id;
            unit.targetEnemyId = null;
          } else {
            unit.task = 'idle';
            unit.targetEnemyId = null;
            unit.targetStructureId = null;
            unit.targetX = null;
            unit.targetY = null;
            continue;
          }
        }
      }

      if (targetEnemy !== null) {
        const dist = Math.hypot(targetEnemy.x - unit.x, targetEnemy.y - unit.y);
        if (dist > roleDef.attackRange) {
          const moved = moveWithWaterAvoidance(
            unit.x,
            unit.y,
            targetEnemy.x,
            targetEnemy.y,
            maxStep,
            tiles,
            planet.gridWidth,
            planet.gridHeight
          );
          unit.x = moved.x;
          unit.y = moved.y;
          unit.targetX = targetEnemy.x;
          unit.targetY = targetEnemy.y;
        } else if (unit.attackCooldownTimer <= 0) {
          const stats = getEffectiveUnitStats(unit, workingUnits, unlockedTechs);
          const damage = Math.max(2, Math.round(stats.attack - targetEnemy.defense * 0.45));
          targetEnemy.hp = Math.max(0, targetEnemy.hp - damage);
          unit.attackCooldownTimer = roleDef.attackCooldown;
          combatEffects.push({
            x: targetEnemy.x,
            y: targetEnemy.y,
            color: '#fbbf24',
          });

          if (targetEnemy.hp <= 0) {
            unit.kills += 1;
            unit.targetEnemyId = null;
            feedback.push({
              x: Math.floor(targetEnemy.x),
              y: Math.floor(targetEnemy.y),
              text: '+Abate',
              color: '#f59e0b',
            });
          }
        }
      } else if (targetStruct !== null) {
        const sx = targetStruct.x + 0.5;
        const sy = targetStruct.y + 0.5;
        const dist = Math.hypot(sx - unit.x, sy - unit.y);
        const siegeRange = Math.max(roleDef.attackRange, 1.6);

        if (dist > siegeRange) {
          const moved = moveWithWaterAvoidance(
            unit.x,
            unit.y,
            sx,
            sy,
            maxStep,
            tiles,
            planet.gridWidth,
            planet.gridHeight
          );
          unit.x = moved.x;
          unit.y = moved.y;
          unit.targetX = sx;
          unit.targetY = sy;
        } else if (unit.attackCooldownTimer <= 0) {
          const stats = getEffectiveUnitStats(unit, workingUnits, unlockedTechs);
          const structureDefense = 4;
          const damage = Math.max(2, Math.round(stats.attack - structureDefense * 0.45));
          targetStruct.hp = Math.max(0, targetStruct.hp - damage);
          unit.attackCooldownTimer = roleDef.attackCooldown;
          combatEffects.push({
            x: sx,
            y: sy,
            color: '#fbbf24',
          });

          if (targetStruct.hp <= 0) {
            unit.kills += 1;
            unit.targetStructureId = null;

            for (const [key, amount] of Object.entries(targetStruct.loot)) {
              if (amount === undefined || amount <= 0) continue;
              addResource(key as ResourceId, amount);
            }

            const lootText = formatLootSummary(targetStruct.loot);
            feedback.push({
              x: targetStruct.x,
              y: targetStruct.y,
              text: 'SAQUE CONQUISTADO!',
              color: '#fbbf24',
            });
            newChronicleEvents.push({
              id: nextChronicleId(tick),
              tick,
              kind: 'combat',
              message: lootText
                ? `${targetStruct.name} foi destruído! Saque obtido: ${lootText}.`
                : `${targetStruct.name} foi destruído!`,
            });

            // Check if all structures of this faction are destroyed
            const factionStillHasStructures = workingStructures.some(
              (s) => s.factionId === targetStruct.factionId && s.hp > 0
            );
            if (!factionStillHasStructures) {
              const faction = workingFactions.find((f) => f.id === targetStruct.factionId);
              if (faction && !faction.defeated) {
                faction.defeated = true;
                newChronicleEvents.push({
                  id: nextChronicleId(tick),
                  tick,
                  kind: 'combat',
                  message: `VITÓRIA! ${faction.name} foi derrotada!`,
                });
                feedback.push({
                  x: targetStruct.x,
                  y: targetStruct.y,
                  text: 'NAÇÃO DERROTADA!',
                  color: '#10b981',
                });
              }
            }
          }
        }
      }

      continue;
    }

    if (unit.task === 'moving') {
      if (unit.targetX === null || unit.targetY === null) {
        unit.task = 'idle';
        unit.targetResourceTile = null;
        continue;
      }

      const moved = moveWithWaterAvoidance(
        unit.x,
        unit.y,
        unit.targetX,
        unit.targetY,
        maxStep,
        tiles,
        planet.gridWidth,
        planet.gridHeight
      );
      unit.x = moved.x;
      unit.y = moved.y;

      if (
        unit.targetResourceTile !== null &&
        unit.role === 'villager' &&
        unit.lifeStage === 'adult'
      ) {
        const resDist = Math.hypot(
          unit.targetResourceTile.x + 0.5 - unit.x,
          unit.targetResourceTile.y + 0.5 - unit.y
        );
        if (resDist <= 0.78) {
          const tile = getTile(tiles, unit.targetResourceTile.x, unit.targetResourceTile.y);
          const tileRes = getGatherableResourceAtTile(tile);
          if (tileRes === 'food') {
            unit.task = 'farming';
            unit.targetX = null;
            unit.targetY = null;
          } else if (tileRes !== null) {
            unit.task = 'gathering';
            unit.targetX = null;
            unit.targetY = null;
          } else if (unit.carryingAmount > 0 && unit.carryingResource !== null) {
            unit.targetResourceTile = null;
            sendToDropOff(unit, unit.carryingResource);
          } else {
            searchNextResource(unit);
          }
        }
      } else if (moved.remainingDist <= 0.25) {
        unit.x = unit.targetX;
        unit.y = unit.targetY;
        unit.task = 'idle';
        unit.targetX = null;
        unit.targetY = null;
        unit.targetResourceTile = null;
      }

      continue;
    }

    if (unit.task === 'gathering') {
      if (
        unit.role !== 'villager' ||
        unit.lifeStage !== 'adult' ||
        unit.targetResourceTile === null
      ) {
        unit.task = 'idle';
        unit.targetResourceTile = null;
        continue;
      }

      const tx = unit.targetResourceTile.x;
      const ty = unit.targetResourceTile.y;
      const currentTile = getTile(tiles, tx, ty);
      const tileRes = getGatherableResourceAtTile(currentTile);

      if (
        !currentTile ||
        tileRes === null ||
        tileRes === 'food' ||
        currentTile.resourceAmount <= 0
      ) {
        if (unit.carryingAmount > 0 && unit.carryingResource !== null) {
          unit.targetResourceTile = null;
          sendToDropOff(unit, unit.carryingResource);
        } else {
          searchNextResource(unit);
        }
        continue;
      }

      if (unit.carryingResource !== null && unit.carryingResource !== tileRes) {
        if (unit.carryingAmount > 0) {
          sendToDropOff(unit, unit.carryingResource);
          continue;
        }
        unit.carryingResource = tileRes;
      }

      unit.gatherProgress += villagerDef.gatherRate * gatherMult * dtSeconds;
      let depletedNow = false;

      if (unit.gatherProgress >= 1) {
        const mutTile = getMutableTile(tx, ty);
        if (mutTile) {
          while (
            unit.gatherProgress >= 1 &&
            mutTile.resourceAmount > 0 &&
            unit.carryingAmount < villagerDef.carryCapacity
          ) {
            mutTile.resourceAmount = Math.max(0, round3(mutTile.resourceAmount - 1));
            unit.carryingAmount += 1;
            unit.carryingResource = tileRes;
            unit.gatherProgress -= 1;

            if (mutTile.resourceAmount <= 0) {
              const prevTerrain = mutTile.terrain;
              mutTile.resourceAmount = 0;
              mutTile.maxResourceAmount = 0;
              mutTile.terrain = 'plains';
              depletedNow = true;

              feedback.push({
                x: tx,
                y: ty,
                text: '+Espaço livre',
                color: '#10b981',
              });
              const terrainLabel =
                prevTerrain === 'forest'
                  ? 'Floresta desmatada'
                  : prevTerrain === 'copper_ore'
                    ? 'Veio de Cobre esgotado'
                    : prevTerrain === 'iron_ore'
                      ? 'Veio de Ferro esgotado'
                      : prevTerrain === 'gold_ore'
                        ? 'Veio de Ouro esgotado'
                        : prevTerrain === 'diamond_ore'
                          ? 'Núcleo de Diamante esgotado'
                          : 'Rocha minerada';
              newChronicleEvents.push({
                id: nextChronicleId(tick),
                tick,
                kind: 'depleted',
                message: `${terrainLabel} em [${tx}, ${ty}] — Planície aberta!`,
              });
            }
          }
        }
      }

      if (
        unit.carryingAmount >= villagerDef.carryCapacity ||
        (depletedNow && unit.carryingAmount > 0)
      ) {
        if (depletedNow) {
          unit.targetResourceTile = null;
        }
        sendToDropOff(unit, tileRes);
      } else if (depletedNow) {
        unit.targetResourceTile = null;
        searchNextResource(unit);
      }

      continue;
    }

    if (unit.task === 'farming') {
      if (
        unit.role !== 'villager' ||
        unit.lifeStage !== 'adult' ||
        unit.targetResourceTile === null
      ) {
        unit.task = 'idle';
        unit.targetResourceTile = null;
        continue;
      }

      const farmTile = getTile(tiles, unit.targetResourceTile.x, unit.targetResourceTile.y);
      if (!farmTile || farmTile.building?.type !== 'farm') {
        if (unit.carryingAmount > 0 && unit.carryingResource !== null) {
          unit.targetResourceTile = null;
          sendToDropOff(unit, unit.carryingResource);
        } else {
          searchNextResource(unit);
        }
        continue;
      }

      if (
        unit.carryingResource !== null &&
        unit.carryingResource !== 'food' &&
        unit.carryingAmount > 0
      ) {
        sendToDropOff(unit, unit.carryingResource);
        continue;
      }

      unit.carryingResource = 'food';
      unit.gatherProgress += villagerDef.gatherRate * 0.9 * gatherMult * dtSeconds;
      while (unit.gatherProgress >= 1 && unit.carryingAmount < villagerDef.carryCapacity) {
        unit.carryingAmount += 1;
        unit.gatherProgress -= 1;
      }

      if (unit.carryingAmount >= villagerDef.carryCapacity) {
        sendToDropOff(unit, 'food');
      }

      continue;
    }

    if (unit.task === 'returning') {
      if (unit.targetX === null || unit.targetY === null) {
        sendToDropOff(unit, unit.carryingResource ?? 'wood');
        continue;
      }

      const moved = moveWithWaterAvoidance(
        unit.x,
        unit.y,
        unit.targetX,
        unit.targetY,
        maxStep,
        tiles,
        planet.gridWidth,
        planet.gridHeight
      );
      unit.x = moved.x;
      unit.y = moved.y;

      if (moved.remainingDist <= 0.85) {
        if (unit.carryingAmount > 0 && unit.carryingResource !== null) {
          const modifier = planet.modifiers[unit.carryingResource] ?? 1;
          const deposited = round3(unit.carryingAmount * modifier);
          addResource(unit.carryingResource, deposited);

          const meta = getResourceDepositMeta(unit.carryingResource);
          const displayAmount = Number.isInteger(deposited)
            ? String(deposited)
            : deposited.toFixed(1);
          feedback.push({
            x: Math.floor(unit.targetX),
            y: Math.floor(unit.targetY),
            text: `+${displayAmount} ${meta.label}`,
            color: meta.color,
          });
        }

        unit.carryingAmount = 0;
        unit.carryingResource = null;
        unit.gatherProgress = 0;

        if (
          unit.targetResourceTile !== null &&
          unit.role === 'villager' &&
          unit.lifeStage === 'adult'
        ) {
          const resTile = getTile(tiles, unit.targetResourceTile.x, unit.targetResourceTile.y);
          const tileRes = getGatherableResourceAtTile(resTile);
          if (tileRes !== null && tileRes === unit.preferredResourceType) {
            unit.task = 'moving';
            unit.targetX = unit.targetResourceTile.x + 0.5;
            unit.targetY = unit.targetResourceTile.y + 0.5;
            continue;
          }
        }

        if (
          unit.role === 'villager' &&
          unit.lifeStage === 'adult' &&
          unit.preferredResourceType
        ) {
          searchNextResource(unit);
          continue;
        }

        unit.task = 'idle';
        unit.targetX = null;
        unit.targetY = null;
        unit.targetResourceTile = null;
      }
    }
  }

  // --- PHASE 2: ENEMY UNIT AI — WALL BLOCKING & PLAYER BUILDING SIEGE ---
  const killedAllyIds = new Set<string>();

  const attackPlayerBuilding = (tx: number, ty: number, enemy: EnemyUnit): void => {
    if (enemy.attackCooldownTimer > 0) return;
    const existing = getTile(tiles, tx, ty);
    if (!existing?.building || existing.building.hp <= 0) return;

    const mutTile = getMutableTile(tx, ty);
    if (!mutTile?.building || mutTile.building.hp <= 0) return;

    const b = { ...mutTile.building };
    const bDef = BUILDINGS[b.type];
    const bDefense =
      b.type === 'wall'
        ? (WALL_LEVELS[b.level]?.defense ?? 7)
        : (bDef.defense ?? 3);

    const damage = Math.max(2, Math.round(enemy.attack - bDefense * 0.4));
    b.hp = Math.max(0, b.hp - damage);
    enemy.attackCooldownTimer = enemy.role === 'warlord' ? 0.9 : 1.05;

    combatEffects.push({
      x: tx + 0.5,
      y: ty + 0.5,
      color: '#ef4444',
    });

    if (b.hp <= 0) {
      if (b.type === 'town_hall') {
        b.hp = 0;
        mutTile.building = b;
        townHallDestroyed = true;
        newChronicleEvents.push({
          id: nextChronicleId(tick),
          tick,
          kind: 'combat',
          message: 'A PREFEITURA CAIU! Sua civilização foi eliminada.',
        });
        feedback.push({
          x: tx,
          y: ty,
          text: 'PREFEITURA DESTRUÍDA!',
          color: '#ef4444',
        });
      } else {
        mutTile.building = null;
        dropOffsCache = null;
        feedback.push({
          x: tx,
          y: ty,
          text: `${bDef.name} destruída!`,
          color: '#ef4444',
        });
        newChronicleEvents.push({
          id: nextChronicleId(tick),
          tick,
          kind: 'combat',
          message: `${bDef.name} em [${tx}, ${ty}] foi destruída por invasores!`,
        });
      }
    } else {
      mutTile.building = b;
    }
  };

  for (const enemy of workingEnemies) {
    if (enemy.hp <= 0) continue;

    const terrainMult = getTerrainSpeedMultiplier(tiles, enemy.x, enemy.y);
    const enemyStep = enemy.speed * terrainMult * dtSeconds;
    const distFromHome = Math.hypot(enemy.x - enemy.homeX, enemy.y - enemy.homeY);

    // Leash non-raiding enemies back home if pulled > 16 tiles away
    if (!enemy.isRaiding && distFromHome > 16) {
      const moved = moveEnemyWithWallAndWaterCheck(
        enemy.x,
        enemy.y,
        enemy.homeX,
        enemy.homeY,
        enemyStep,
        tiles,
        planet.gridWidth,
        planet.gridHeight
      );
      if (moved.blockedWall) {
        attackPlayerBuilding(moved.blockedWall.x, moved.blockedWall.y, enemy);
      } else {
        enemy.x = moved.x;
        enemy.y = moved.y;
      }
      continue;
    }

    // 1. Target Priority: Nearest allied military unit (or villager if < 2.5 tiles) within aggroRadius
    const searchRadius = enemy.isRaiding ? Math.max(enemy.aggroRadius, 12) : enemy.aggroRadius;
    const searchRadiusSq = searchRadius * searchRadius;

    let nearestMilitary: CitizenUnit | null = null;
    let bestMilitaryDistSq = searchRadiusSq;
    let nearestCivilian: CitizenUnit | null = null;
    let bestCivilianDistSq = searchRadiusSq;

    for (const ally of workingUnits) {
      if (ally.hp <= 0) continue;
      const dx = ally.x - enemy.x;
      const dy = ally.y - enemy.y;
      const dSq = dx * dx + dy * dy;
      if (dSq > searchRadiusSq) continue;

      if (UNITS[ally.role].category === 'military') {
        if (dSq < bestMilitaryDistSq) {
          bestMilitaryDistSq = dSq;
          nearestMilitary = ally;
        }
      } else if (dSq < bestCivilianDistSq) {
        bestCivilianDistSq = dSq;
        nearestCivilian = ally;
      }
    }

    let targetAlly: CitizenUnit | null = null;
    let targetAllyDist = Infinity;
    if (nearestMilitary !== null && nearestCivilian !== null) {
      const milDist = Math.sqrt(bestMilitaryDistSq);
      const civDist = Math.sqrt(bestCivilianDistSq);
      if (civDist < 2.5 && civDist < milDist) {
        targetAlly = nearestCivilian;
        targetAllyDist = civDist;
      } else {
        targetAlly = nearestMilitary;
        targetAllyDist = milDist;
      }
    } else if (nearestMilitary !== null) {
      targetAlly = nearestMilitary;
      targetAllyDist = Math.sqrt(bestMilitaryDistSq);
    } else if (nearestCivilian !== null) {
      const civDist = Math.sqrt(bestCivilianDistSq);
      if (civDist < 2.5 || enemy.isRaiding || civDist <= enemy.aggroRadius) {
        targetAlly = nearestCivilian;
        targetAllyDist = civDist;
      }
    }

    // Attack allied unit immediately if in melee range
    if (targetAlly !== null && targetAllyDist <= enemy.attackRange) {
      if (enemy.attackCooldownTimer <= 0) {
        const allyStats = getEffectiveUnitStats(targetAlly, workingUnits, unlockedTechs);
        const damage = Math.max(1, Math.round(enemy.attack - allyStats.defense * 0.45));
        targetAlly.hp = Math.max(0, targetAlly.hp - damage);
        enemy.attackCooldownTimer = enemy.role === 'warlord' ? 0.9 : 1.05;
        combatEffects.push({
          x: targetAlly.x,
          y: targetAlly.y,
          color: '#ef4444',
        });

        if (targetAlly.hp <= 0) {
          killedAllyIds.add(targetAlly.id);
          newChronicleEvents.push({
            id: nextChronicleId(tick),
            tick,
            kind: 'combat',
            message: `${targetAlly.name}${targetAlly.isCaptain ? ' (Capitão)' : ''} caiu em combate!`,
          });
          feedback.push({
            x: Math.floor(targetAlly.x),
            y: Math.floor(targetAlly.y),
            text: 'Baixa!',
            color: '#ef4444',
          });
        }
      }
      continue;
    }

    // 2. If adjacent (<= 1.55 tiles) to any player building, siege it!
    const adjacentBuilding = findNearestPlayerBuildingInRange(
      tiles,
      planet.gridWidth,
      planet.gridHeight,
      enemy.x,
      enemy.y,
      1.55
    );
    if (adjacentBuilding !== null && (targetAlly === null || targetAllyDist > 2.2)) {
      attackPlayerBuilding(adjacentBuilding.x, adjacentBuilding.y, enemy);
      continue;
    }

    // 3. Chase allied unit (stopping to attack any Wall blocking the path!)
    if (targetAlly !== null) {
      const moved = moveEnemyWithWallAndWaterCheck(
        enemy.x,
        enemy.y,
        targetAlly.x,
        targetAlly.y,
        enemyStep,
        tiles,
        planet.gridWidth,
        planet.gridHeight
      );
      if (moved.blockedWall) {
        attackPlayerBuilding(moved.blockedWall.x, moved.blockedWall.y, enemy);
      } else {
        enemy.x = moved.x;
        enemy.y = moved.y;
      }
      continue;
    }

    // 4. Raiding squad marches toward raidTargetTile or Town Hall and sieges buildings!
    if (enemy.isRaiding) {
      let destTile: TileCoord = planet.townHallCoord;
      if (enemy.raidTargetTile !== null) {
        const rt = getTile(tiles, enemy.raidTargetTile.x, enemy.raidTargetTile.y);
        if (rt?.building && rt.building.hp > 0) {
          destTile = enemy.raidTargetTile;
        } else {
          enemy.raidTargetTile = planet.townHallCoord;
        }
      }

      const destX = destTile.x + 0.5;
      const destY = destTile.y + 0.5;
      const distToDest = Math.hypot(destX - enemy.x, destY - enemy.y);

      if (distToDest <= 1.55) {
        attackPlayerBuilding(destTile.x, destTile.y, enemy);
      } else {
        const moved = moveEnemyWithWallAndWaterCheck(
          enemy.x,
          enemy.y,
          destX,
          destY,
          enemyStep,
          tiles,
          planet.gridWidth,
          planet.gridHeight
        );
        if (moved.blockedWall) {
          attackPlayerBuilding(moved.blockedWall.x, moved.blockedWall.y, enemy);
        } else {
          enemy.x = moved.x;
          enemy.y = moved.y;
        }
      }
      continue;
    }

    // 5. Return to home garrison post
    if (distFromHome > 1.8) {
      const moved = moveEnemyWithWallAndWaterCheck(
        enemy.x,
        enemy.y,
        enemy.homeX,
        enemy.homeY,
        enemyStep,
        tiles,
        planet.gridWidth,
        planet.gridHeight
      );
      if (moved.blockedWall) {
        attackPlayerBuilding(moved.blockedWall.x, moved.blockedWall.y, enemy);
      } else {
        enemy.x = moved.x;
        enemy.y = moved.y;
      }
    }
  }

  // Filter out defeated entities & clear widowed links from combat deaths
  const survivingAllies =
    killedAllyIds.size > 0 ? workingUnits.filter((u) => u.hp > 0) : workingUnits;

  if (killedAllyIds.size > 0) {
    for (const u of survivingAllies) {
      if (u.spouseId !== null && killedAllyIds.has(u.spouseId)) {
        u.spouseId = null;
      }
    }
  }

  const survivingEnemies = workingEnemies.filter((e) => e.hp > 0);
  const survivingStructures = workingStructures.filter((s) => s.hp > 0);

  const nextChronicle =
    newChronicleEvents.length > 0
      ? [...newChronicleEvents.reverse(), ...planet.chronicle].slice(
          0,
          GAME_CONSTANTS.MAX_CHRONICLE_EVENTS
        )
      : planet.chronicle;

  return {
    planet: {
      ...planet,
      tiles,
      resources,
      units: survivingAllies,
      factions: workingFactions,
      enemyStructures: survivingStructures,
      enemyUnits: survivingEnemies,
      chronicle: nextChronicle,
    },
    feedback,
    combatEffects: settings.showCombatEffects ? combatEffects : [],
    townHallDestroyed,
  };
}

function areCloselyRelated(a: CitizenUnit, b: CitizenUnit): boolean {
  if (a.id === b.id) return true;
  if (a.parentIds && (a.parentIds[0] === b.id || a.parentIds[1] === b.id)) return true;
  if (b.parentIds && (b.parentIds[0] === a.id || b.parentIds[1] === a.id)) return true;
  if (a.parentIds && b.parentIds) {
    if (
      a.parentIds[0] === b.parentIds[0] ||
      a.parentIds[0] === b.parentIds[1] ||
      a.parentIds[1] === b.parentIds[0] ||
      a.parentIds[1] === b.parentIds[1]
    ) {
      return true;
    }
  }
  return false;
}

function hasModernHousing(planet: PlanetState): boolean {
  for (let y = 0; y < planet.tiles.length; y++) {
    const row = planet.tiles[y];
    if (!row) continue;
    for (let x = 0; x < row.length; x++) {
      const bType = row[x]?.building?.type;
      if (bType === 'rural_house' || bType === 'apartment' || bType === 'skyscraper') {
        return true;
      }
    }
  }
  return false;
}

export function stepPlanetDemographics(
  planet: PlanetState,
  tick: number
): { planet: PlanetState; feedback: SimFeedback[] } {
  const feedback: SimFeedback[] = [];
  const newEvents: ChronicleEvent[] = [];
  const deceasedIds = new Set<string>();

  const survivingUnits: CitizenUnit[] = [];

  for (const orig of planet.units) {
    const nextAge = round3(orig.age + GAME_CONSTANTS.YEARS_PER_ECONOMIC_TICK);
    const prevStage = orig.lifeStage;
    const nextStage = getLifeStageFromAge(nextAge);
    const deathThreshold = planet.population.isStarving ? orig.maxAge - 10 : orig.maxAge;

    if (nextAge >= deathThreshold) {
      deceasedIds.add(orig.id);
      newEvents.push({
        id: nextChronicleId(tick),
        tick,
        kind: 'death',
        message: `${orig.name} faleceu aos ${Math.floor(nextAge)} anos.`,
      });
      continue;
    }

    const updated: CitizenUnit = {
      ...orig,
      age: nextAge,
      lifeStage: nextStage,
      birthCooldown: Math.max(0, orig.birthCooldown - 1),
    };

    if (prevStage === 'child' && nextStage === 'adult') {
      newEvents.push({
        id: nextChronicleId(tick),
        tick,
        kind: 'info',
        message: `${updated.name} atingiu a maioridade e pode trabalhar!`,
      });
    } else if (prevStage === 'adult' && nextStage === 'elder') {
      if (
        updated.task === 'gathering' ||
        updated.task === 'farming' ||
        updated.task === 'returning'
      ) {
        updated.task = 'idle';
        updated.targetX = null;
        updated.targetY = null;
        updated.targetResourceTile = null;
        updated.preferredResourceType = null;
        updated.gatherProgress = 0;
      }
    }

    survivingUnits.push(updated);
  }

  if (deceasedIds.size > 0) {
    for (const u of survivingUnits) {
      if (u.spouseId !== null && deceasedIds.has(u.spouseId)) {
        u.spouseId = null;
      }
    }
  }

  if (tick > 0 && tick % 4 === 0 && !planet.population.isStarving) {
    const eligibleMales = survivingUnits.filter(
      (u) =>
        u.gender === 'M' &&
        u.spouseId === null &&
        u.age >= GAME_CONSTANTS.MIN_MARRIAGE_AGE &&
        u.age <= GAME_CONSTANTS.MAX_MARRIAGE_AGE
    );
    const eligibleFemales = survivingUnits.filter(
      (u) =>
        u.gender === 'F' &&
        u.spouseId === null &&
        u.age >= GAME_CONSTANTS.MIN_MARRIAGE_AGE &&
        u.age <= GAME_CONSTANTS.MAX_MARRIAGE_AGE
    );

    const pairedFemaleIds = new Set<string>();
    let marriagesThisCheck = 0;

    for (let i = 0; i < eligibleMales.length && marriagesThisCheck < 2; i++) {
      const male = eligibleMales[i];
      if (!male) continue;
      const roll = hashFloat(planet.seed + tick * 353 + i * 97 + survivingUnits.length * 17);
      if (roll > 0.24) continue;

      const partner = eligibleFemales.find(
        (fem) => !pairedFemaleIds.has(fem.id) && !areCloselyRelated(male, fem)
      );
      if (!partner) continue;

      male.spouseId = partner.id;
      partner.spouseId = male.id;
      pairedFemaleIds.add(partner.id);
      marriagesThisCheck += 1;

      newEvents.push({
        id: nextChronicleId(tick),
        tick,
        kind: 'marriage',
        message: `${male.name} e ${partner.name} se casaram!`,
      });
      feedback.push({
        x: Math.floor(male.x),
        y: Math.floor(male.y),
        text: '♥ Casamento',
        color: '#f472b6',
      });
    }

    const housingCap = planet.population.housingCap;
    if (survivingUnits.length < housingCap) {
      const unitById = new Map<string, CitizenUnit>();
      for (const u of survivingUnits) {
        unitById.set(u.id, u);
      }

      const taxBirthMult = TAX_RATE_CONFIG[planet.nation.taxRate].birthMult;
      const baseBirthChance = hasModernHousing(planet) ? 0.25 : 0.18;
      const birthChance = baseBirthChance * taxBirthMult;
      const newBabies: CitizenUnit[] = [];

      for (let i = 0; i < survivingUnits.length; i++) {
        if (survivingUnits.length + newBabies.length >= housingCap) break;
        const mom = survivingUnits[i];
        if (
          !mom ||
          mom.gender !== 'F' ||
          mom.spouseId === null ||
          mom.birthCooldown > 0 ||
          mom.age < GAME_CONSTANTS.MIN_BIRTH_AGE ||
          mom.age > GAME_CONSTANTS.MAX_BIRTH_AGE
        ) {
          continue;
        }

        const dad = unitById.get(mom.spouseId);
        if (!dad) continue;

        const roll = hashFloat(planet.seed + tick * 617 + i * 131 + newBabies.length * 43);
        if (roll >= birthChance) continue;

        const babySeed = hashInt(planet.seed + tick * 997 + i * 59 + survivingUnits.length * 29);
        const babyGender: Gender = hashInt(babySeed + 7) % 2 === 0 ? 'M' : 'F';
        const safeTile =
          findNearestWalkableTile(
            planet.tiles,
            planet.gridWidth,
            planet.gridHeight,
            mom.x,
            mom.y,
            3
          ) ?? planet.townHallCoord;

        const inheritedSkin =
          hashInt(babySeed + 73) % 2 === 0 ? mom.appearance.skinTone : dad.appearance.skinTone;
        const inheritedHairColor =
          hashInt(babySeed + 89) % 2 === 0 ? mom.appearance.hairColor : dad.appearance.hairColor;

        const baby = createCitizen({
          id: nextUnitId(tick),
          x: clamp(
            safeTile.x + 0.5 + (hashFloat(babySeed + 19) - 0.5) * 0.3,
            0.2,
            planet.gridWidth - 0.2
          ),
          y: clamp(
            safeTile.y + 0.5 + (hashFloat(babySeed + 31) - 0.5) * 0.3,
            0.2,
            planet.gridHeight - 0.2
          ),
          role: 'villager',
          gender: babyGender,
          age: 0,
          seed: babySeed,
          parentIds: [mom.id, dad.id],
          appearanceOverride: {
            skinTone: inheritedSkin,
            hairColor: inheritedHairColor,
          },
        });

        mom.childrenIds = [...mom.childrenIds, baby.id];
        dad.childrenIds = [...dad.childrenIds, baby.id];
        mom.birthCooldown = GAME_CONSTANTS.BIRTH_COOLDOWN_TICKS;
        newBabies.push(baby);

        newEvents.push({
          id: nextChronicleId(tick),
          tick,
          kind: 'birth',
          message: `Nasceu ${baby.name}, filho(a) de ${mom.name} e ${dad.name}!`,
        });
        feedback.push({
          x: Math.floor(baby.x),
          y: Math.floor(baby.y),
          text: '★ +1 Bebê',
          color: '#38bdf8',
        });
      }

      if (newBabies.length > 0) {
        survivingUnits.push(...newBabies);
      }
    }
  }

  const nextChronicle =
    newEvents.length > 0
      ? [...newEvents.reverse(), ...planet.chronicle].slice(0, GAME_CONSTANTS.MAX_CHRONICLE_EVENTS)
      : planet.chronicle;

  return {
    planet: {
      ...planet,
      units: survivingUnits,
      chronicle: nextChronicle,
    },
    feedback,
  };
}
