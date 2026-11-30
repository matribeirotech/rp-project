import type { BuildingDefinition, BuildingId, EraId, ResourceId, TerrainType } from '../types/game';

export const BUILDING_LIST: BuildingDefinition[] = [
  // ---- ERA 1: VILA ----
  {
    id: 'town_hall',
    name: 'Prefeitura',
    shortDesc: 'Coração da nação. Proteja-a! Se cair, sua civilização é eliminada.',
    era: 1,
    buildable: false,
    maxPerPlanet: 1,
    cost: {},
    allowedTerrains: ['plains'],
    maxHp: 550,
    defense: 8,
    housingBonus: 6,
    workersRequired: 0,
    energyOutput: 4,
    isDropOffFor: ['wood', 'stone', 'food', 'copper', 'iron', 'gold', 'diamond'],
    baseProduction: {},
    accentHex: '#f59e0b',
  },
  {
    id: 'cabin',
    name: 'Cabana',
    shortDesc: 'Moradia inicial (+5 hab.). Atrai 2 aldeões e expande seu raio territorial.',
    era: 1,
    buildable: true,
    cost: {
      wood: 14,
      stone: 4,
    },
    allowedTerrains: ['plains', 'desert', 'tundra'],
    maxHp: 110,
    defense: 3,
    housingBonus: 5,
    spawnVillagersOnBuild: 2,
    workersRequired: 0,
    baseProduction: {},
    accentHex: '#eab308',
  },
  {
    id: 'wall',
    name: 'Muro Defensivo',
    shortDesc: 'Bloqueia inimigos e protege sua fortaleza. Evoluível: Madeira → Pedra → Aço!',
    era: 1,
    buildable: true,
    cost: {
      wood: 6,
      stone: 6,
    },
    allowedTerrains: ['plains', 'desert', 'tundra', 'swamp', 'fertile'],
    maxHp: 130,
    defense: 7,
    housingBonus: 0,
    workersRequired: 0,
    baseProduction: {},
    accentHex: '#a8a29e',
  },
  {
    id: 'watchtower',
    name: 'Torre de Guarda',
    shortDesc: 'Dispara automaticamente contra inimigos em raio de 5.5 tiles.',
    era: 1,
    buildable: true,
    cost: {
      wood: 22,
      stone: 18,
    },
    allowedTerrains: ['plains', 'rock', 'desert', 'tundra', 'swamp'],
    maxHp: 210,
    defense: 9,
    housingBonus: 0,
    workersRequired: 1,
    baseProduction: {},
    accentHex: '#f97316',
  },
  {
    id: 'lumber_mill',
    name: 'Serraria',
    shortDesc: 'Extrator de madeira (exige construção sua a até 8 tiles).',
    era: 1,
    buildable: true,
    isExtractor: true,
    cost: {
      wood: 18,
      stone: 6,
    },
    allowedTerrains: ['plains', 'forest'],
    maxHp: 120,
    defense: 3,
    housingBonus: 0,
    workersRequired: 2,
    isDropOffFor: ['wood'],
    baseProduction: {
      wood: 0.9,
    },
    sameTerrainBonus: {
      terrain: 'forest',
      resource: 'wood',
      bonusPerTick: 0.5,
    },
    adjacencyBonus: {
      terrain: 'forest',
      resource: 'wood',
      bonusPerNeighbor: 0.3,
    },
    accentHex: '#d97706',
  },
  {
    id: 'quarry',
    name: 'Pedreira',
    shortDesc: 'Extrator de pedra em rocha (exige construção sua a até 8 tiles).',
    era: 1,
    buildable: true,
    isExtractor: true,
    cost: {
      wood: 18,
      stone: 8,
    },
    allowedTerrains: ['rock'],
    maxHp: 140,
    defense: 4,
    housingBonus: 0,
    workersRequired: 2,
    isDropOffFor: ['stone'],
    baseProduction: {
      stone: 1.0,
    },
    adjacencyBonus: {
      terrain: 'rock',
      resource: 'stone',
      bonusPerNeighbor: 0.25,
    },
    accentHex: '#94a3b8',
  },

  // ---- ERA 2: ÁREA RURAL ----
  {
    id: 'rural_house',
    name: 'Casa Rural',
    shortDesc: 'Residência ampla (+10 hab.). Atrai 3 aldeões e fortalece famílias.',
    era: 2,
    buildable: true,
    cost: {
      wood: 26,
      stone: 14,
      food: 10,
    },
    allowedTerrains: ['plains', 'tundra'],
    maxHp: 160,
    defense: 4,
    housingBonus: 10,
    spawnVillagersOnBuild: 3,
    workersRequired: 0,
    baseProduction: {},
    accentHex: '#fbbf24',
  },
  {
    id: 'farm',
    name: 'Fazenda',
    shortDesc: 'Produz alimento contínuo. Bônus em Solo Fértil e adjacente a Silos.',
    era: 2,
    buildable: true,
    cost: {
      wood: 16,
      stone: 4,
    },
    allowedTerrains: ['fertile', 'plains'],
    maxHp: 90,
    defense: 2,
    housingBonus: 0,
    workersRequired: 1,
    baseProduction: {
      food: 1.5,
    },
    sameTerrainBonus: {
      terrain: 'fertile',
      resource: 'food',
      bonusPerTick: 1.1,
    },
    adjacencyBonus: {
      building: 'silo',
      resource: 'food',
      bonusPerNeighbor: 0.7,
    },
    accentHex: '#84cc16',
  },
  {
    id: 'silo',
    name: 'Silo Agrícola',
    shortDesc: 'Ponto de entrega de alimento. Aumenta produção de Fazendas adjacentes.',
    era: 2,
    buildable: true,
    cost: {
      wood: 20,
      stone: 16,
    },
    allowedTerrains: ['plains', 'fertile'],
    maxHp: 150,
    defense: 5,
    housingBonus: 0,
    workersRequired: 0,
    isDropOffFor: ['food'],
    baseProduction: {},
    accentHex: '#65a30d',
  },
  {
    id: 'mill',
    name: 'Moinho',
    shortDesc: 'Processa grãos e multiplica o excedente de Fazendas vizinhas.',
    era: 2,
    buildable: true,
    cost: {
      wood: 28,
      stone: 18,
    },
    allowedTerrains: ['plains', 'fertile'],
    maxHp: 145,
    defense: 4,
    housingBonus: 0,
    workersRequired: 2,
    isDropOffFor: ['food'],
    baseProduction: {
      food: 2.1,
    },
    adjacencyBonus: {
      building: 'farm',
      resource: 'food',
      bonusPerNeighbor: 0.85,
    },
    accentHex: '#a3e635',
  },
  {
    id: 'market',
    name: 'Mercado',
    shortDesc: 'Comércio interno de recursos básicos, industriais e preciosos.',
    era: 2,
    buildable: true,
    maxPerPlanet: 4,
    cost: {
      wood: 35,
      stone: 22,
      food: 12,
    },
    allowedTerrains: ['plains', 'desert'],
    maxHp: 170,
    defense: 5,
    housingBonus: 0,
    workersRequired: 2,
    isDropOffFor: ['wood', 'stone', 'food', 'copper', 'iron', 'gold', 'diamond'],
    baseProduction: {},
    accentHex: '#10b981',
  },

  // ---- ERA 3: CIDADE & METRÓPOLE ----
  {
    id: 'copper_mine',
    name: 'Mina de Cobre',
    shortDesc: 'Extrator de Cobre (exige construção sua a até 8 tiles).',
    era: 3,
    buildable: true,
    isExtractor: true,
    cost: {
      wood: 28,
      stone: 22,
    },
    allowedTerrains: ['copper_ore'],
    maxHp: 180,
    defense: 5,
    housingBonus: 0,
    workersRequired: 2,
    energyConsumption: 2,
    isDropOffFor: ['copper'],
    baseProduction: {
      copper: 1.2,
    },
    adjacencyBonus: {
      terrain: 'copper_ore',
      resource: 'copper',
      bonusPerNeighbor: 0.35,
    },
    accentHex: '#ea580c',
  },
  {
    id: 'iron_mine',
    name: 'Mina de Ferro',
    shortDesc: 'Extrator de Ferro (exige construção sua a até 8 tiles).',
    era: 3,
    buildable: true,
    isExtractor: true,
    cost: {
      wood: 30,
      stone: 26,
    },
    allowedTerrains: ['iron_ore'],
    maxHp: 195,
    defense: 6,
    housingBonus: 0,
    workersRequired: 3,
    energyConsumption: 2,
    isDropOffFor: ['iron'],
    baseProduction: {
      iron: 1.1,
    },
    adjacencyBonus: {
      terrain: 'iron_ore',
      resource: 'iron',
      bonusPerNeighbor: 0.35,
    },
    accentHex: '#71717a',
  },
  {
    id: 'power_plant',
    name: 'Usina Elétrica',
    shortDesc: 'Gera +22 MW para siderúrgicas, laboratórios, prédios e porto espacial.',
    era: 3,
    buildable: true,
    cost: {
      stone: 35,
      copper: 16,
      iron: 10,
    },
    allowedTerrains: ['plains', 'desert', 'tundra'],
    maxHp: 210,
    defense: 6,
    housingBonus: 0,
    workersRequired: 2,
    energyOutput: 22,
    baseProduction: {},
    inputConsumption: {
      wood: 0.5,
    },
    accentHex: '#38bdf8',
  },
  {
    id: 'steelworks',
    name: 'Siderúrgica',
    shortDesc: 'Refina Ferro (1.2/s) + Energia em Aço (0.9/s) para metrópoles e tropas pesadas.',
    era: 3,
    buildable: true,
    cost: {
      stone: 45,
      copper: 18,
      iron: 28,
    },
    allowedTerrains: ['plains', 'rock', 'desert', 'tundra'],
    maxHp: 230,
    defense: 7,
    housingBonus: 0,
    workersRequired: 3,
    energyConsumption: 6,
    isDropOffFor: ['iron', 'copper'],
    baseProduction: {
      steel: 0.9,
    },
    inputConsumption: {
      iron: 1.2,
    },
    adjacencyBonus: {
      building: 'iron_mine',
      resource: 'steel',
      bonusPerNeighbor: 0.25,
    },
    accentHex: '#0ea5e9',
  },
  {
    id: 'apartment',
    name: 'Prédio Residencial',
    shortDesc: 'Habitação urbana densa (+22 hab., +4 moradores). Consome 3 MW.',
    era: 3,
    buildable: true,
    cost: {
      stone: 45,
      copper: 14,
      iron: 20,
    },
    allowedTerrains: ['plains', 'desert', 'tundra'],
    maxHp: 240,
    defense: 6,
    housingBonus: 22,
    spawnVillagersOnBuild: 4,
    workersRequired: 0,
    energyConsumption: 3,
    baseProduction: {},
    accentHex: '#60a5fa',
  },
  {
    id: 'skyscraper',
    name: 'Arranha-Céu',
    shortDesc: 'Torre metropolitana de Aço e vidro (+48 hab., +6 moradores). Consome 6 MW.',
    era: 3,
    buildable: true,
    cost: {
      stone: 65,
      copper: 28,
      steel: 32,
    },
    allowedTerrains: ['plains'],
    maxHp: 340,
    defense: 8,
    housingBonus: 48,
    spawnVillagersOnBuild: 6,
    workersRequired: 0,
    energyConsumption: 6,
    baseProduction: {},
    accentHex: '#38bdf8',
  },

  // ---- ERA 4: NAÇÃO / PAÍS ----
  {
    id: 'research_lab',
    name: 'Laboratório Nacional',
    shortDesc: 'Gera +1.8 Pontos de Pesquisa/s para a Árvore Tecnológica. Consome 4 MW.',
    era: 2, // Available from Era 2 so players can begin researching early, scales hard in Era 4!
    buildable: true,
    cost: {
      wood: 32,
      stone: 28,
      food: 15,
    },
    allowedTerrains: ['plains', 'tundra', 'desert'],
    maxHp: 190,
    defense: 5,
    housingBonus: 0,
    workersRequired: 2,
    energyConsumption: 4,
    scienceOutput: 1.8,
    baseProduction: {},
    accentHex: '#c084fc',
  },
  {
    id: 'gold_mine',
    name: 'Mina de Ouro',
    shortDesc: 'Extrator de Ouro (exige construção sua a até 8 tiles). Gera riqueza e tech.',
    era: 4,
    buildable: true,
    isExtractor: true,
    cost: {
      stone: 40,
      copper: 18,
      steel: 16,
    },
    allowedTerrains: ['gold_ore'],
    maxHp: 220,
    defense: 7,
    housingBonus: 0,
    workersRequired: 3,
    energyConsumption: 4,
    isDropOffFor: ['gold'],
    baseProduction: {
      gold: 0.75,
    },
    adjacencyBonus: {
      terrain: 'gold_ore',
      resource: 'gold',
      bonusPerNeighbor: 0.25,
    },
    accentHex: '#facc15',
  },
  {
    id: 'diamond_mine',
    name: 'Escavadora de Diamante',
    shortDesc: 'Extrator profundo lendário (exige construção sua a até 8 tiles).',
    era: 4,
    buildable: true,
    isExtractor: true,
    cost: {
      copper: 28,
      steel: 30,
      gold: 25,
    },
    allowedTerrains: ['diamond_ore'],
    maxHp: 260,
    defense: 8,
    housingBonus: 0,
    workersRequired: 4,
    energyConsumption: 8,
    isDropOffFor: ['diamond'],
    baseProduction: {
      diamond: 0.35,
    },
    adjacencyBonus: {
      terrain: 'diamond_ore',
      resource: 'diamond',
      bonusPerNeighbor: 0.15,
    },
    accentHex: '#22d3ee',
  },
  {
    id: 'spaceport',
    name: 'Porto Espacial',
    shortDesc: 'Base de lançamento orbital (requer tech Propulsão Espacial). Prepara Era 5!',
    era: 4,
    buildable: true,
    maxPerPlanet: 1,
    cost: {
      steel: 80,
      copper: 50,
      gold: 60,
      diamond: 20,
    },
    allowedTerrains: ['plains', 'desert', 'tundra'],
    maxHp: 600,
    defense: 12,
    housingBonus: 10,
    workersRequired: 5,
    energyConsumption: 16,
    scienceOutput: 2.5,
    baseProduction: {},
    accentHex: '#22d3ee',
  },
];

export const BUILDINGS: Record<BuildingId, BuildingDefinition> = BUILDING_LIST.reduce(
  (acc, def) => {
    acc[def.id] = def;
    return acc;
  },
  {} as Record<BuildingId, BuildingDefinition>
);

export function getBuildableBuildingsForEra(era: EraId): BuildingDefinition[] {
  return BUILDING_LIST.filter((b) => b.buildable && b.era <= era);
}

export function getAllBuildableBuildings(): BuildingDefinition[] {
  return BUILDING_LIST.filter((b) => b.buildable);
}

export interface WallLevelSpec {
  level: number;
  name: string;
  eraRequired: EraId;
  maxHp: number;
  defense: number;
  upgradeCost?: Partial<Record<ResourceId, number>>;
}

export const WALL_LEVELS: Record<number, WallLevelSpec> = {
  1: {
    level: 1,
    name: 'Paliçada de Madeira',
    eraRequired: 1,
    maxHp: 130,
    defense: 7,
    upgradeCost: { stone: 12, wood: 4 },
  },
  2: {
    level: 2,
    name: 'Muralha de Pedra',
    eraRequired: 2,
    maxHp: 290,
    defense: 13,
    upgradeCost: { stone: 16, steel: 6 },
  },
  3: {
    level: 3,
    name: 'Muralha de Aço Fortificada',
    eraRequired: 3,
    maxHp: 580,
    defense: 22,
  },
};

export interface TownHallUpgradeSpec {
  targetLevel: number;
  targetEra: EraId;
  title: string;
  description: string;
  cost: Partial<Record<ResourceId, number>>;
  housingBonus: number;
  maxHp: number;
  energyOutput: number;
}

export const TOWN_HALL_UPGRADES: Record<number, TownHallUpgradeSpec> = {
  1: {
    targetLevel: 2,
    targetEra: 2,
    title: 'Evoluir para Era 2 — Área Rural',
    description:
      'Desbloqueia Fazendas, Silos, Moinhos, Casas Rurais, Mercado, Laboratório, Soldados e Cavalaria.',
    cost: {
      wood: 45,
      stone: 25,
    },
    housingBonus: 12,
    maxHp: 850,
    energyOutput: 8,
  },
  2: {
    targetLevel: 3,
    targetEra: 3,
    title: 'Evoluir para Era 3 — Cidade & Metrópole',
    description:
      'Desbloqueia Cobre, Ferro, Aço, Usina Elétrica, Siderúrgica, Prédios, Arranha-Céus e Tropas Pesadas.',
    cost: {
      wood: 90,
      stone: 75,
      food: 60,
    },
    housingBonus: 20,
    maxHp: 1300,
    energyOutput: 12,
  },
  3: {
    targetLevel: 4,
    targetEra: 4,
    title: 'Evoluir para Era 4 — Nação / País',
    description:
      'Desbloqueia Ouro, Diamante, Gestão Fiscal (Impostos & PIB), Tecnologias Avançadas e Porto Espacial.',
    cost: {
      stone: 110,
      copper: 45,
      steel: 45,
      food: 80,
    },
    housingBonus: 32,
    maxHp: 1900,
    energyOutput: 18,
  },
};

export const TERRAIN_METADATA: Record<
  TerrainType,
  {
    name: string;
    description: string;
    manualGather?: {
      resource: 'wood' | 'stone' | 'copper' | 'iron' | 'gold' | 'diamond';
      amount: number;
    };
    speedMultiplier: number;
    colorHex: string;
  }
> = {
  plains: {
    name: 'Planície',
    description: 'Terreno firme ideal para expansão urbana, muralhas e arranha-céus.',
    speedMultiplier: 1.0,
    colorHex: '#2f4534',
  },
  forest: {
    name: 'Floresta Densa',
    description:
      'Fonte finita de madeira. Envie aldeões ou construa Serraria próxima; ao esgotar abre Planície.',
    manualGather: { resource: 'wood', amount: 2 },
    speedMultiplier: 0.92,
    colorHex: '#1b3826',
  },
  rock: {
    name: 'Afloramento Rochoso',
    description:
      'Depósito finito de pedra. Envie aldeões ou construa Pedreira próxima; ao esgotar abre Planície.',
    manualGather: { resource: 'stone', amount: 2 },
    speedMultiplier: 0.9,
    colorHex: '#3f444c',
  },
  water: {
    name: 'Água',
    description: 'Corpo hídrico intransponível para unidades terrestres.',
    speedMultiplier: 0,
    colorHex: '#17364d',
  },
  fertile: {
    name: 'Solo Fértil',
    description: 'Terra arável de alta produtividade para Fazendas (+1.1/s bônus).',
    speedMultiplier: 1.0,
    colorHex: '#3c5228',
  },
  desert: {
    name: 'Deserto Árido',
    description:
      'Dunas quentes (-15% vel.). Abriga veios de cobre, ouro e países rivais do sul.',
    speedMultiplier: 0.85,
    colorHex: '#7c6438',
  },
  tundra: {
    name: 'Tundra Gelada',
    description:
      'Terras altas frias (-10% vel.). Ricas em Ferro e diamantes profundos.',
    speedMultiplier: 0.9,
    colorHex: '#465a69',
  },
  swamp: {
    name: 'Pântano',
    description:
      'Terreno alagadiço lento (-30% vel.). Barreira natural com ameaças ocultas.',
    speedMultiplier: 0.7,
    colorHex: '#283c32',
  },
  copper_ore: {
    name: 'Veio de Cobre',
    description:
      'Minério finito de Cobre (Era 3). Requer construção próxima (≤ 8 tiles) para Mina.',
    manualGather: { resource: 'copper', amount: 2 },
    speedMultiplier: 0.9,
    colorHex: '#8a4c28',
  },
  iron_ore: {
    name: 'Veio de Ferro',
    description:
      'Minério finito de Ferro (Era 3). Requer construção próxima (≤ 8 tiles) para Mina.',
    manualGather: { resource: 'iron', amount: 2 },
    speedMultiplier: 0.9,
    colorHex: '#4e5561',
  },
  gold_ore: {
    name: 'Veio de Ouro',
    description:
      'Depósito raro de Ouro (Era 4). Essencial para tesouro nacional e pesquisa.',
    manualGather: { resource: 'gold', amount: 1 },
    speedMultiplier: 0.88,
    colorHex: '#b48a1e',
  },
  diamond_ore: {
    name: 'Núcleo de Diamante',
    description:
      'Jazida lendária de Diamante (Era 4). Necessária para o Porto Espacial.',
    manualGather: { resource: 'diamond', amount: 1 },
    speedMultiplier: 0.85,
    colorHex: '#155e75',
  },
};

export const GAME_CONSTANTS = {
  INITIAL_PLANET_ID: 'terra-01',
  GRID_WIDTH: 96,
  GRID_HEIGHT: 66,
  SUBTICKS_PER_TICK: 5,
  EXTRACTOR_PROXIMITY_RADIUS: 8, // Max Euclidean distance from any existing player building
  WATCHTOWER_RANGE: 5.5,
  WATCHTOWER_DAMAGE: 16,
  WATCHTOWER_COOLDOWN: 1.25,
  VILLAGER_AUTONOMOUS_IDLE_SECONDS: 3.0,
  VILLAGER_FLEE_RADIUS: 6.0,
  INITIAL_WOOD: 75,
  INITIAL_STONE: 45,
  INITIAL_FOOD: 55,
  INITIAL_VILLAGERS: 6,
  FOOD_CONSUMPTION_PER_CITIZEN: 0.13,
  YEARS_PER_ECONOMIC_TICK: 0.12,
  CHILD_TO_ADULT_AGE: 16,
  ADULT_TO_ELDER_AGE: 60,
  MIN_MARRIAGE_AGE: 18,
  MAX_MARRIAGE_AGE: 52,
  MIN_BIRTH_AGE: 19,
  MAX_BIRTH_AGE: 44,
  BIRTH_COOLDOWN_TICKS: 28,
  CAPTAIN_AURA_RADIUS: 6.5,
  CAPTAIN_AURA_ATK_BONUS: 0.25,
  CAPTAIN_AURA_DEF_BONUS: 0.2,
  CAPTAIN_SELF_HP_BONUS: 0.4,
  CAPTAIN_SELF_ATK_BONUS: 0.35,
  CAPTAIN_SELF_DEF_BONUS: 0.3,
  DEMOLISH_REFUND_RATIO: 0.5,
  MARKET_TRADE_FEE: 0.2,
  MAX_CHRONICLE_EVENTS: 90,
  LOCAL_STORAGE_KEY: 'civ-dominion-save-v4',
} as const;
