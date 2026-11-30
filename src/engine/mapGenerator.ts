import { BUILDINGS, GAME_CONSTANTS } from '../data/buildings';
import { DIFFICULTIES } from '../data/difficulty';
import { createEmptyResourceRecord } from '../data/resources';
import { ENEMY_TEMPLATES } from '../data/units';
import type {
  CitizenUnit,
  DifficultyConfig,
  DifficultyId,
  EnemyRole,
  EnemyStructure,
  EnemyUnit,
  Gender,
  PlanetState,
  ResourceId,
  RivalFaction,
  TerrainType,
  TileState,
} from '../types/game';
import { recalculatePlanetMetrics } from './simulation';
import { createCitizen } from './unitsSimulation';

const DEFAULT_SEED = 202604;

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2D(ix: number, iy: number, seed: number): number {
  let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function smoothstep(t: number): number {
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function valueNoise2D(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = smoothstep(x - ix);
  const fy = smoothstep(y - iy);

  const v00 = hash2D(ix, iy, seed);
  const v10 = hash2D(ix + 1, iy, seed);
  const v01 = hash2D(ix, iy + 1, seed);
  const v11 = hash2D(ix + 1, iy + 1, seed);

  return lerp(lerp(v00, v10, fx), lerp(v01, v11, fx), fy);
}

function fbm2D(x: number, y: number, seed: number, octaves = 3): number {
  let value = 0;
  let amplitude = 0.55;
  let frequency = 1;
  let norm = 0;

  for (let i = 0; i < octaves; i++) {
    value += amplitude * valueNoise2D(x * frequency, y * frequency, seed + i * 1013);
    norm += amplitude;
    amplitude *= 0.5;
    frequency *= 2;
  }

  return norm > 0 ? value / norm : 0.5;
}

function createStarterUnits(
  centerX: number,
  centerY: number,
  seed: number,
  rng: () => number
): CitizenUnit[] {
  const totalCount = GAME_CONSTANTS.INITIAL_VILLAGERS; // 6 total: 5 villagers + 1 militia
  const units: CitizenUnit[] = [];
  const usedNames = new Set<string>();
  const radius = 2.0;

  for (let i = 0; i < totalCount; i++) {
    const isStarterMilitia = i === totalCount - 1;
    const angle = (i / totalCount) * Math.PI * 2 + Math.PI / 6;
    const r = isStarterMilitia ? 2.45 : radius;
    const x = centerX + 0.5 + Math.cos(angle) * r;
    const y = centerY + 0.5 + Math.sin(angle) * r;
    // 5 villagers (3F / 2M) + 1 militia (M)
    const gender: Gender = isStarterMilitia ? 'M' : i % 2 === 0 ? 'F' : 'M';
    const age = 20 + Math.floor(rng() * 9); // 20..28
    const role = isStarterMilitia ? 'militia' : 'villager';
    const id = isStarterMilitia ? 'init-militia-1' : `init-villager-${i + 1}`;

    let candidateSeed = seed + (i + 1) * 409;
    let citizen = createCitizen({
      id,
      x: Math.round(x * 100) / 100,
      y: Math.round(y * 100) / 100,
      role,
      gender,
      age,
      seed: candidateSeed,
    });

    let tries = 0;
    while (usedNames.has(citizen.name) && tries < 14) {
      tries += 1;
      candidateSeed += 97;
      citizen = createCitizen({
        id,
        x: Math.round(x * 100) / 100,
        y: Math.round(y * 100) / 100,
        role,
        gender,
        age,
        seed: candidateSeed,
      });
    }
    usedNames.add(citizen.name);
    units.push(citizen);
  }

  return units;
}

interface StructureBlueprint {
  id: string;
  factionId: string;
  kind: 'raider_camp' | 'outpost' | 'citadel';
  name: string;
  x: number;
  y: number;
  maxHp: number;
  loot: Partial<Record<ResourceId, number>>;
  garrison: EnemyRole[];
  padTerrain: TerrainType;
}

function buildRivalNationsAndChallenges(cfg: DifficultyConfig): {
  factions: RivalFaction[];
  blueprints: StructureBlueprint[];
} {
  const factionSeeds: Array<{
    id: string;
    name: string;
    colorHex: string;
    biomeHint: string;
    description: string;
  }> = [
    {
      id: 'republica-deserto',
      name: 'República do Deserto',
      colorHex: '#f97316',
      biomeHint: 'Sudeste — Deserto Árido',
      description:
        'República militarizada das dunas do sudeste que controla vastas minas de Cobre e Ouro.',
    },
    {
      id: 'imperio-ferro',
      name: 'Império de Ferro',
      colorHex: '#ef4444',
      biomeHint: 'Norte — Tundra Gelada',
      description:
        'Legião blindada das terras altas do norte que guarda as maiores reservas de Ferro e Diamante.',
    },
    {
      id: 'confederacao-pantano',
      name: 'Confederação do Pântano',
      colorHex: '#a855f7',
      biomeHint: 'Oeste — Pântano & Fronteiras',
      description:
        'Clãs guerrilheiros dos pântanos ocidentais especializados em emboscadas e expansão rápida.',
    },
    {
      id: 'reino-montanhas',
      name: 'Reino das Montanhas',
      colorHex: '#06b6d4',
      biomeHint: 'Nordeste — Picos & Diamantes',
      description:
        'Monarquia fortificada dos picos do nordeste, protetora dos núcleos lendários de Diamante.',
    },
    {
      id: 'horda-dourada',
      name: 'Horda Dourada',
      colorHex: '#eab308',
      biomeHint: 'Sudoeste — Dunas Douradas',
      description:
        'Cavaleiros saqueadores das planícies douradas do sudoeste, ávidos por incursões relâmpago.',
    },
  ];

  const factions: RivalFaction[] = factionSeeds.map((f, idx) => ({
    ...f,
    defeated: false,
    expansionTimer: Math.round(95 * cfg.expansionIntervalMult) + idx * 14,
    outpostsBuilt: 0,
    raidTimer: Math.round(75 * cfg.raidIntervalMult) + idx * 18,
    techTier: 1,
  }));

  const blueprints: StructureBlueprint[] = [
    // 1. República do Deserto (South-East Citadel + 1 Outpost)
    {
      id: 'struct-deserto-citadel',
      factionId: 'republica-deserto',
      kind: 'citadel',
      name: 'Cidadela das Dunas',
      x: 78,
      y: 55,
      maxHp: 560,
      loot: { wood: 90, stone: 85, food: 70, copper: 80, steel: 28, gold: 45 },
      garrison: ['enemy_soldier', 'enemy_soldier', 'enemy_cavalry', 'enemy_cavalry', 'warlord'],
      padTerrain: 'desert',
    },
    {
      id: 'struct-deserto-outpost',
      factionId: 'republica-deserto',
      kind: 'outpost',
      name: 'Posto Avançado das Dunas',
      x: 61,
      y: 51,
      maxHp: 280,
      loot: { wood: 45, stone: 40, food: 35, copper: 45, gold: 18 },
      garrison: ['raider', 'enemy_soldier', 'enemy_cavalry'],
      padTerrain: 'desert',
    },

    // 2. Império de Ferro (North Citadel + 1 Outpost)
    {
      id: 'struct-ferro-citadel',
      factionId: 'imperio-ferro',
      kind: 'citadel',
      name: 'Fortaleza de Ferro',
      x: 52,
      y: 7,
      maxHp: 600,
      loot: { wood: 85, stone: 100, food: 75, iron: 90, steel: 36, diamond: 10 },
      garrison: ['enemy_soldier', 'enemy_soldier', 'enemy_cavalry', 'enemy_cavalry', 'warlord'],
      padTerrain: 'tundra',
    },
    {
      id: 'struct-ferro-outpost',
      factionId: 'imperio-ferro',
      kind: 'outpost',
      name: 'Bastião da Tundra',
      x: 36,
      y: 12,
      maxHp: 300,
      loot: { wood: 45, stone: 50, food: 35, iron: 46, gold: 16 },
      garrison: ['enemy_soldier', 'enemy_soldier', 'enemy_cavalry'],
      padTerrain: 'tundra',
    },

    // 3. Confederação do Pântano (West Citadel)
    {
      id: 'struct-pantano-citadel',
      factionId: 'confederacao-pantano',
      kind: 'citadel',
      name: 'Cidadela do Pântano',
      x: 12,
      y: 34,
      maxHp: 500,
      loot: { wood: 80, stone: 70, food: 65, copper: 45, iron: 45, gold: 38 },
      garrison: ['raider', 'enemy_soldier', 'enemy_soldier', 'enemy_cavalry', 'warlord'],
      padTerrain: 'swamp',
    },

    // 4. Reino das Montanhas (North-East Citadel)
    {
      id: 'struct-montanhas-citadel',
      factionId: 'reino-montanhas',
      kind: 'citadel',
      name: 'Cidadela dos Picos',
      x: 84,
      y: 12,
      maxHp: 580,
      loot: { stone: 110, iron: 80, steel: 35, gold: 40, diamond: 14 },
      garrison: ['enemy_soldier', 'enemy_soldier', 'enemy_cavalry', 'enemy_cavalry', 'warlord'],
      padTerrain: 'tundra',
    },

    // 5. Horda Dourada (South-West Citadel)
    {
      id: 'struct-horda-citadel',
      factionId: 'horda-dourada',
      kind: 'citadel',
      name: 'Trono Dourado',
      x: 15,
      y: 55,
      maxHp: 540,
      loot: { wood: 75, stone: 75, food: 70, copper: 65, gold: 65 },
      garrison: ['enemy_cavalry', 'enemy_cavalry', 'enemy_cavalry', 'enemy_soldier', 'warlord'],
      padTerrain: 'desert',
    },

    // 6 Road Challenges (~16–24 tiles from Town Hall (48, 33)) guarding copper/iron/gold veins!
    {
      id: 'struct-road-ne',
      factionId: 'reino-montanhas',
      kind: 'raider_camp',
      name: 'Acampamento da Estrada Nordeste',
      x: 64,
      y: 21,
      maxHp: 175,
      loot: { wood: 40, stone: 32, food: 30, iron: 26, gold: 12 },
      garrison: ['raider', 'raider', 'enemy_soldier'],
      padTerrain: 'plains',
    },
    {
      id: 'struct-road-se',
      factionId: 'republica-deserto',
      kind: 'raider_camp',
      name: 'Acampamento da Rota do Cobre',
      x: 64,
      y: 45,
      maxHp: 175,
      loot: { wood: 40, stone: 30, food: 30, copper: 28, gold: 12 },
      garrison: ['raider', 'raider', 'enemy_soldier'],
      padTerrain: 'plains',
    },
    {
      id: 'struct-road-nw',
      factionId: 'imperio-ferro',
      kind: 'raider_camp',
      name: 'Emboscada do Vale Noroeste',
      x: 32,
      y: 20,
      maxHp: 170,
      loot: { wood: 36, stone: 32, food: 32, iron: 24, gold: 10 },
      garrison: ['raider', 'raider', 'enemy_soldier'],
      padTerrain: 'plains',
    },
    {
      id: 'struct-road-sw',
      factionId: 'horda-dourada',
      kind: 'raider_camp',
      name: 'Covil da Fronteira Sudoeste',
      x: 31,
      y: 45,
      maxHp: 170,
      loot: { wood: 36, stone: 28, food: 30, copper: 24, gold: 14 },
      garrison: ['raider', 'raider', 'enemy_cavalry'],
      padTerrain: 'plains',
    },
    {
      id: 'struct-road-west',
      factionId: 'confederacao-pantano',
      kind: 'raider_camp',
      name: 'Barricada do Pântano Oeste',
      x: 27,
      y: 33,
      maxHp: 165,
      loot: { wood: 38, stone: 30, food: 28, iron: 18, gold: 14 },
      garrison: ['raider', 'raider'],
      padTerrain: 'plains',
    },
    {
      id: 'struct-road-east',
      factionId: 'reino-montanhas',
      kind: 'raider_camp',
      name: 'Guarnição da Fronteira Leste',
      x: 70,
      y: 31,
      maxHp: 180,
      loot: { wood: 40, stone: 34, food: 28, copper: 22, gold: 16 },
      garrison: ['raider', 'enemy_soldier', 'enemy_soldier'],
      padTerrain: 'plains',
    },
  ];

  return { factions, blueprints };
}

export function createInitialPlanet(
  seed: number = DEFAULT_SEED,
  difficulty: DifficultyId = 'normal'
): PlanetState {
  const gridWidth = GAME_CONSTANTS.GRID_WIDTH;
  const gridHeight = GAME_CONSTANTS.GRID_HEIGHT;
  const townHallCoord = { x: 48, y: 33 };
  const rng = mulberry32(seed);
  const diffCfg = DIFFICULTIES[difficulty];

  const { factions, blueprints } = buildRivalNationsAndChallenges(diffCfg);

  // Scenic lakes safely away from central clearing and enemy bases
  const lakes: Array<{ x: number; y: number; rx: number; ry: number }> = [
    { x: 22 + rng() * 2.2, y: 24 + rng() * 2.2, rx: 4.1, ry: 2.9 },
    { x: 75 + rng() * 2.2, y: 38 + rng() * 2.2, rx: 4.4, ry: 3.1 },
  ];

  // Winding temperate river passing through central belt without touching center clearing
  const riverPhase = rng() * Math.PI * 2;
  const riverSlope = 0.08;

  // Guaranteed starter pockets near Town Hall for smooth Era 1 -> Era 2 start
  const nearbyFertileCenters = [
    { x: townHallCoord.x - 9, y: townHallCoord.y + 4, r: 3.1 },
    { x: townHallCoord.x + 9, y: townHallCoord.y - 5, r: 3.0 },
  ];
  const starterForestCenter = { x: townHallCoord.x - 8, y: townHallCoord.y - 6, r: 3.6 };
  const starterRockCenter = { x: townHallCoord.x + 9, y: townHallCoord.y + 5, r: 2.9 };

  // Guaranteed mid-range & regional Era 3/4 ore clusters (mid-range guarded by road camps!)
  const ironClusters = [
    { x: 67, y: 19, r: 2.3 }, // NE mid-range (~23 tiles)
    { x: 28, y: 19, r: 2.2 }, // NW mid-range (~24 tiles)
    { x: 46, y: 11, r: 2.8 }, // North tundra
    { x: 74, y: 10, r: 2.5 }, // NE highlands
    { x: 20, y: 9, r: 2.5 }, // NW highlands
  ];

  const copperClusters = [
    { x: 67, y: 47, r: 2.3 }, // SE mid-range (~23 tiles)
    { x: 28, y: 47, r: 2.2 }, // SW mid-range (~24 tiles)
    { x: 47, y: 57, r: 2.8 }, // South desert
    { x: 82, y: 53, r: 2.5 }, // SE desert
    { x: 23, y: 57, r: 2.4 }, // SW desert
  ];

  // Rare Gold Ore clusters: mid-range guarded pockets + southern dunes & mountain flanks
  const goldClusters = [
    { x: 73, y: 29, r: 1.9 }, // East mid-range (~25 tiles, guarded by East camp)
    { x: 23, y: 36, r: 1.9 }, // West mid-range (~25 tiles, guarded by West camp)
    { x: 65, y: 58, r: 2.3 }, // Southern desert dunes
    { x: 32, y: 58, r: 2.2 }, // South-West golden dunes
    { x: 86, y: 47, r: 2.0 }, // Far-East desert flank
    { x: 11, y: 47, r: 2.0 }, // Far-West gold flank
  ];

  // Legendary Diamond Ore clusters: far-north high peaks & guarded basins
  const diamondClusters = [
    { x: 47, y: 4, r: 1.9 }, // Guarded behind Fortaleza de Ferro
    { x: 88, y: 7, r: 1.9 }, // Guarded by Reino das Montanhas
    { x: 14, y: 6, r: 1.8 }, // Far North-West peak
  ];

  // Hidden mineral veins inside East & West swamp fringes
  const swampOrePockets: Array<{
    x: number;
    y: number;
    r: number;
    terrain: 'copper_ore' | 'iron_ore' | 'gold_ore';
  }> = [
    { x: 9, y: 28, r: 2.0, terrain: 'iron_ore' },
    { x: 10, y: 41, r: 2.0, terrain: 'copper_ore' },
    { x: 15, y: 27, r: 1.7, terrain: 'gold_ore' },
    { x: 85, y: 25, r: 2.0, terrain: 'iron_ore' },
    { x: 86, y: 39, r: 2.0, terrain: 'copper_ore' },
    { x: 83, y: 33, r: 1.7, terrain: 'gold_ore' },
  ];

  // First pass: assign regional biome terrains
  const terrainGrid: TerrainType[][] = [];

  for (let y = 0; y < gridHeight; y++) {
    const row: TerrainType[] = [];
    for (let x = 0; x < gridWidth; x++) {
      const dxCenter = x - townHallCoord.x;
      const dyCenter = y - townHallCoord.y;
      const distCenter = Math.hypot(dxCenter, dyCenter);

      // Guaranteed central plains clearing (radius ~7 tiles)
      if (distCenter <= 7.1) {
        row.push('plains');
        continue;
      }

      // Noise layers
      const forestNoise = fbm2D(x * 0.095, y * 0.095, seed + 101, 3);
      const rockNoise = fbm2D(x * 0.115 + 17.3, y * 0.115 + 9.1, seed + 211, 3);
      const moistureNoise = fbm2D(x * 0.085 + 31.7, y * 0.085 + 23.4, seed + 307, 3);
      const oreNoise = fbm2D(x * 0.16 + 51.2, y * 0.16 + 42.8, seed + 419, 3);
      const rareNoise = fbm2D(x * 0.21 + 73.1, y * 0.21 + 61.9, seed + 733, 2);
      const borderNoise = (fbm2D(x * 0.07, y * 0.07, seed + 613, 2) - 0.5) * 4.5;

      // Guaranteed starter pockets near village
      if (
        Math.hypot(x - starterRockCenter.x, y - starterRockCenter.y) <=
        starterRockCenter.r + (rockNoise - 0.5) * 0.9
      ) {
        row.push('rock');
        continue;
      }

      if (
        Math.hypot(x - starterForestCenter.x, y - starterForestCenter.y) <=
        starterForestCenter.r + (forestNoise - 0.5) * 1.1
      ) {
        row.push('forest');
        continue;
      }

      let inNearbyFertile = false;
      for (const patch of nearbyFertileCenters) {
        if (Math.hypot(x - patch.x, y - patch.y) <= patch.r + (moistureNoise - 0.5) * 0.9) {
          inNearbyFertile = true;
          break;
        }
      }
      if (inNearbyFertile) {
        row.push('fertile');
        continue;
      }

      // Guaranteed rare & regional ore clusters (Diamond -> Gold -> Iron -> Copper -> Swamp pockets)
      let placedClusterOre: TerrainType | null = null;
      for (const c of diamondClusters) {
        if (Math.hypot(x - c.x, y - c.y) <= c.r + (rareNoise - 0.5) * 0.65) {
          placedClusterOre = 'diamond_ore';
          break;
        }
      }
      if (placedClusterOre) {
        row.push(placedClusterOre);
        continue;
      }

      for (const c of goldClusters) {
        if (Math.hypot(x - c.x, y - c.y) <= c.r + (rareNoise - 0.5) * 0.7) {
          placedClusterOre = 'gold_ore';
          break;
        }
      }
      if (placedClusterOre) {
        row.push(placedClusterOre);
        continue;
      }

      for (const c of ironClusters) {
        if (Math.hypot(x - c.x, y - c.y) <= c.r + (oreNoise - 0.5) * 0.85) {
          placedClusterOre = 'iron_ore';
          break;
        }
      }
      if (placedClusterOre) {
        row.push(placedClusterOre);
        continue;
      }

      for (const c of copperClusters) {
        if (Math.hypot(x - c.x, y - c.y) <= c.r + (oreNoise - 0.5) * 0.85) {
          placedClusterOre = 'copper_ore';
          break;
        }
      }
      if (placedClusterOre) {
        row.push(placedClusterOre);
        continue;
      }

      for (const s of swampOrePockets) {
        if (Math.hypot(x - s.x, y - s.y) <= s.r + (oreNoise - 0.5) * 0.7) {
          placedClusterOre = s.terrain;
          break;
        }
      }
      if (placedClusterOre) {
        row.push(placedClusterOre);
        continue;
      }

      // River & lakes in central temperate belt (y ~ 22..44, staying >= 10.5 from center)
      const riverCenterY =
        39.5 -
        (x - 48) * riverSlope +
        Math.sin(x * 0.1 + riverPhase) * 3.2 +
        (fbm2D(x * 0.1, y * 0.1, seed + 501, 2) - 0.5) * 2.8;
      const riverDist = Math.abs(y - riverCenterY);

      let isLake = false;
      for (const lake of lakes) {
        const lx = (x - lake.x) / lake.rx;
        const ly = (y - lake.y) / lake.ry;
        const lakeNoise = (fbm2D(x * 0.2, y * 0.2, seed + 709, 2) - 0.5) * 0.35;
        if (lx * lx + ly * ly + lakeNoise <= 1.0) {
          isLake = true;
          break;
        }
      }

      const isRiver = riverDist <= 1.2 && distCenter >= 11.0 && y > 18 && y < 47;
      if ((isRiver || isLake) && distCenter >= 10.5) {
        row.push('water');
        continue;
      }

      // --- REGIONAL BIOME ZONES ---
      const northBoundary = 17.5 + borderNoise;
      const southBoundary = 47.5 + borderNoise;
      const isNorthHighlands = y < northBoundary;
      const isSouthDunes = y > southBoundary;
      const isWestMarsh = x < 20 + borderNoise && y >= 21 && y <= 46;
      const isEastMarsh = x > 76 + borderNoise && y >= 21 && y <= 46;

      if (isNorthHighlands) {
        if (y < 10 && rareNoise >= 0.78) {
          row.push('diamond_ore');
        } else if (oreNoise >= 0.67) {
          row.push('iron_ore');
        } else if (rockNoise >= 0.6) {
          row.push('rock');
        } else if (forestNoise >= 0.69) {
          row.push('forest');
        } else {
          row.push('tundra');
        }
        continue;
      }

      if (isSouthDunes) {
        if (y > 53 && rareNoise >= 0.76) {
          row.push('gold_ore');
        } else if (oreNoise >= 0.67) {
          row.push('copper_ore');
        } else if (rockNoise >= 0.67) {
          row.push('rock');
        } else {
          row.push('desert');
        }
        continue;
      }

      if (isWestMarsh || isEastMarsh) {
        if (rareNoise >= 0.8) {
          row.push('gold_ore');
        } else if (oreNoise >= 0.74) {
          row.push(hash2D(x, y, seed + 991) < 0.5 ? 'copper_ore' : 'iron_ore');
        } else if (forestNoise >= 0.66) {
          row.push('forest');
        } else if (moistureNoise >= 0.36) {
          row.push('swamp');
        } else {
          row.push('plains');
        }
        continue;
      }

      // Central temperate belt
      const nearRiver = riverDist <= 3.6 && distCenter >= 8.2 && y > 18 && y < 47;
      if (nearRiver && moistureNoise >= 0.45) {
        row.push('fertile');
        continue;
      }

      if (rockNoise >= 0.63) {
        row.push('rock');
      } else if (forestNoise >= 0.555) {
        row.push('forest');
      } else if (moistureNoise >= 0.64) {
        row.push('fertile');
      } else {
        row.push('plains');
      }
    }
    terrainGrid.push(row);
  }

  // Second pass: lush fertile rims adjacent to lakes (outside central clearing)
  for (let y = 18; y <= 47; y++) {
    const row = terrainGrid[y];
    if (!row) continue;
    for (let x = 18; x <= gridWidth - 18; x++) {
      if (row[x] !== 'plains') continue;
      if (Math.hypot(x - townHallCoord.x, y - townHallCoord.y) <= 7.1) continue;

      let touchesWater = false;
      for (let dy = -2; dy <= 2 && !touchesWater; dy++) {
        for (let dx = -2; dx <= 2 && !touchesWater; dx++) {
          if (dx === 0 && dy === 0) continue;
          if (terrainGrid[y + dy]?.[x + dx] === 'water') {
            touchesWater = true;
          }
        }
      }

      if (touchesWater && hash2D(x, y, seed + 881) < 0.58) {
        row[x] = 'fertile';
      }
    }
  }

  // Third pass: ensure every enemy structure has a walkable 3x3 pad (never water, clean center)
  for (const bp of blueprints) {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const tx = bp.x + dx;
        const ty = bp.y + dy;
        const row = terrainGrid[ty];
        if (!row || tx < 0 || tx >= gridWidth) continue;
        if (dx === 0 && dy === 0) {
          row[tx] = bp.padTerrain;
        } else if (row[tx] === 'water') {
          row[tx] = bp.padTerrain;
        }
      }
    }
  }

  // Build final TileState matrix with finite resource deposits
  const structureCoordSet = new Set(blueprints.map((bp) => `${bp.x},${bp.y}`));
  const tiles: TileState[][] = [];
  const townHallMaxHp = BUILDINGS.town_hall.maxHp;

  for (let y = 0; y < gridHeight; y++) {
    const tRow = terrainGrid[y];
    const row: TileState[] = [];
    for (let x = 0; x < gridWidth; x++) {
      const terrain: TerrainType = tRow?.[x] ?? 'plains';
      const variant = Math.floor(rng() * 4);
      const isTownHall = x === townHallCoord.x && y === townHallCoord.y;
      const isEnemyStructTile = structureCoordSet.has(`${x},${y}`);

      let maxResourceAmount = 0;
      if (!isTownHall && !isEnemyStructTile) {
        if (terrain === 'forest') {
          maxResourceAmount = 70 + Math.floor(rng() * 51); // 70..120
        } else if (terrain === 'rock') {
          maxResourceAmount = 90 + Math.floor(rng() * 61); // 90..150
        } else if (terrain === 'copper_ore') {
          maxResourceAmount = 110 + Math.floor(rng() * 61); // 110..170
        } else if (terrain === 'iron_ore') {
          maxResourceAmount = 110 + Math.floor(rng() * 61); // 110..170
        } else if (terrain === 'gold_ore') {
          maxResourceAmount = 75 + Math.floor(rng() * 56); // 75..130
        } else if (terrain === 'diamond_ore') {
          maxResourceAmount = 60 + Math.floor(rng() * 51); // 60..110
        }
      }

      row.push({
        x,
        y,
        terrain: isTownHall ? 'plains' : terrain,
        variant,
        resourceAmount: maxResourceAmount,
        maxResourceAmount,
        building: isTownHall
          ? {
              id: 'b-town-hall-initial',
              type: 'town_hall',
              builtAtTick: 0,
              level: 1,
              hp: townHallMaxHp,
              maxHp: townHallMaxHp,
            }
          : null,
      });
    }
    tiles.push(row);
  }

  // Spawn Enemy Structures & Initial Garrisons (scaled by difficulty HP & Attack multipliers!)
  const enemyStructures: EnemyStructure[] = [];
  const enemyUnits: EnemyUnit[] = [];
  let enemySeq = 1;

  for (const bp of blueprints) {
    const scaledStructHp = Math.max(80, Math.round(bp.maxHp * diffCfg.enemyHpMult));
    enemyStructures.push({
      id: bp.id,
      factionId: bp.factionId,
      kind: bp.kind,
      name: bp.name,
      x: bp.x,
      y: bp.y,
      hp: scaledStructHp,
      maxHp: scaledStructHp,
      loot: bp.loot,
      spawnTimer: 0,
      maxGarrison: bp.garrison.length,
    });

    for (let i = 0; i < bp.garrison.length; i++) {
      const role = bp.garrison[i];
      if (!role) continue;
      const tmpl = ENEMY_TEMPLATES[role];
      const angle = (i / Math.max(1, bp.garrison.length)) * Math.PI * 2 + 0.4;
      const offsetRadius = 1.15;
      let ex = bp.x + 0.5 + Math.cos(angle) * offsetRadius;
      let ey = bp.y + 0.5 + Math.sin(angle) * offsetRadius;

      const tile = tiles[Math.floor(ey)]?.[Math.floor(ex)];
      if (
        !tile ||
        tile.terrain === 'water' ||
        Math.hypot(ex - (townHallCoord.x + 0.5), ey - (townHallCoord.y + 0.5)) < 15
      ) {
        ex = bp.x + 0.5;
        ey = bp.y + 0.5;
      }

      const scaledUnitHp = Math.max(20, Math.round(tmpl.maxHp * diffCfg.enemyHpMult));
      const scaledUnitAtk = Math.max(4, Math.round(tmpl.attack * diffCfg.enemyAtkMult));

      enemyUnits.push({
        id: `init-enemy-${enemySeq}`,
        factionId: bp.factionId,
        homeStructureId: bp.id,
        role,
        name: tmpl.name,
        x: Math.round(ex * 100) / 100,
        y: Math.round(ey * 100) / 100,
        homeX: bp.x + 0.5,
        homeY: bp.y + 0.5,
        hp: scaledUnitHp,
        maxHp: scaledUnitHp,
        attack: scaledUnitAtk,
        defense: tmpl.defense,
        speed: tmpl.speed,
        attackRange: tmpl.attackRange,
        attackCooldownTimer: 0,
        aggroRadius: tmpl.aggroRadius,
        isRaiding: false,
        raidTargetTile: null,
      });
      enemySeq += 1;
    }
  }

  const resources = createEmptyResourceRecord();
  resources.wood = Math.round(GAME_CONSTANTS.INITIAL_WOOD * diffCfg.startingResourceMult);
  resources.stone = Math.round(GAME_CONSTANTS.INITIAL_STONE * diffCfg.startingResourceMult);
  resources.food = Math.round(GAME_CONSTANTS.INITIAL_FOOD * diffCfg.startingResourceMult);

  const initialUnits = createStarterUnits(townHallCoord.x, townHallCoord.y, seed, rng);

  const planet: PlanetState = {
    id: GAME_CONSTANTS.INITIAL_PLANET_ID,
    name: 'Terra Primordial',
    subtitle: 'Planeta Natal — 5 Nações Rivais & Era Espacial',
    seed,
    gridWidth,
    gridHeight,
    tiles,
    townHallCoord,
    townHallLevel: 1,
    units: initialUnits,
    factions,
    enemyStructures,
    enemyUnits,
    resources,
    productionRates: createEmptyResourceRecord(),
    population: {
      current: initialUnits.length,
      housingCap: 6,
      childrenCount: 0,
      adultsCount: initialUnits.length,
      eldersCount: 0,
      militaryCount: 1,
      idleVillagersCount: 5,
      workersRequired: 0,
      workersAllocated: 0,
      efficiency: 1,
      foodConsumptionPerTick: 0,
      isStarving: false,
    },
    energy: {
      produced: 4,
      consumed: 0,
      net: 4,
      efficiency: 1,
      hasDeficit: false,
    },
    nation: {
      taxRate: 'balanced',
      gdp: 0,
      taxGoldPerTick: 0,
      sciencePoints: 0,
      sciencePerTick: 0,
      unlockedTechs: [],
      hasSpaceport: false,
    },
    modifiers: {
      wood: 1,
      stone: 1,
      food: 1,
      copper: 1,
      iron: 1,
      steel: 1,
      gold: 1,
      diamond: 1,
    },
    chronicle: [
      {
        id: 'chr-welcome-0',
        tick: 0,
        kind: 'info',
        message: `Nação fundada em Terra Primordial (${diffCfg.name})! Proteja a Prefeitura com Muros e Torres, pesquise tecnologias e enfrente as 5 nações rivais em expansão!`,
      },
    ],
  };

  return recalculatePlanetMetrics(planet, difficulty);
}
