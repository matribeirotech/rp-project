import type {
  CitizenAppearance,
  EnemyRole,
  EraId,
  FemaleHairStyle,
  Gender,
  MaleHairStyle,
  UnitDefinition,
  UnitRole,
} from '../types/game';

export const UNIT_LIST: UnitDefinition[] = [
  {
    role: 'villager',
    name: 'Aldeão',
    category: 'civilian',
    era: 1,
    shortDesc: 'Coleta madeira, pedra, cobre, ferro e colhe fazendas sob comando direto.',
    cost: {
      food: 18,
    },
    maxHp: 45,
    speed: 2.5,
    carryCapacity: 10,
    gatherRate: 2.2,
    attack: 3,
    defense: 1,
    attackRange: 1.0,
    attackCooldown: 1.2,
    accentHex: '#38bdf8',
  },
  {
    role: 'militia',
    name: 'Milícia',
    category: 'military',
    era: 1,
    shortDesc: 'Guarda primitivo armado com lança de madeira e escudo leve.',
    cost: {
      food: 22,
      wood: 12,
    },
    maxHp: 75,
    speed: 2.7,
    carryCapacity: 0,
    gatherRate: 0,
    attack: 9,
    defense: 4,
    attackRange: 1.15,
    attackCooldown: 1.0,
    accentHex: '#f59e0b',
  },
  {
    role: 'soldier',
    name: 'Soldado',
    category: 'military',
    era: 2,
    shortDesc: 'Infantaria disciplinada da Era Rural com espada e escudo reforçado.',
    cost: {
      food: 30,
      wood: 15,
      stone: 10,
    },
    maxHp: 115,
    speed: 2.9,
    carryCapacity: 0,
    gatherRate: 0,
    attack: 16,
    defense: 9,
    attackRange: 1.2,
    attackCooldown: 0.95,
    accentHex: '#ef4444',
  },
  {
    role: 'cavalry',
    name: 'Cavalaria',
    category: 'military',
    era: 2,
    shortDesc: 'Unidade montada veloz para flanquear desafios e fortalezas rivais.',
    cost: {
      food: 45,
      wood: 22,
      stone: 12,
    },
    maxHp: 140,
    speed: 4.6,
    carryCapacity: 0,
    gatherRate: 0,
    attack: 22,
    defense: 10,
    attackRange: 1.3,
    attackCooldown: 0.9,
    accentHex: '#a855f7',
  },
  {
    role: 'heavy_infantry',
    name: 'Infantaria de Aço',
    category: 'military',
    era: 3,
    shortDesc: 'Soldado metropolitano de armadura de Aço com alta resistência em cercos.',
    cost: {
      food: 40,
      iron: 14,
      steel: 10,
    },
    maxHp: 210,
    speed: 2.8,
    carryCapacity: 0,
    gatherRate: 0,
    attack: 30,
    defense: 18,
    attackRange: 1.25,
    attackCooldown: 0.9,
    accentHex: '#38bdf8',
  },
  {
    role: 'heavy_cavalry',
    name: 'Cavalaria Blindada',
    category: 'military',
    era: 3,
    shortDesc: 'Lanceiro montado com bardo de Aço — devastador contra cidadelas rivais.',
    cost: {
      food: 55,
      copper: 12,
      steel: 16,
    },
    maxHp: 250,
    speed: 4.8,
    carryCapacity: 0,
    gatherRate: 0,
    attack: 40,
    defense: 20,
    attackRange: 1.35,
    attackCooldown: 0.85,
    accentHex: '#f43f5e',
  },
];

export const UNITS: Record<UnitRole, UnitDefinition> = UNIT_LIST.reduce(
  (acc, def) => {
    acc[def.role] = def;
    return acc;
  },
  {} as Record<UnitRole, UnitDefinition>
);

export function getUnitsForEra(era: EraId): UnitDefinition[] {
  return UNIT_LIST.filter((u) => u.era <= era);
}

export interface EnemyTemplate {
  role: EnemyRole;
  name: string;
  maxHp: number;
  attack: number;
  defense: number;
  speed: number;
  attackRange: number;
  aggroRadius: number;
}

export const ENEMY_TEMPLATES: Record<EnemyRole, EnemyTemplate> = {
  raider: {
    role: 'raider',
    name: 'Saqueador',
    maxHp: 60,
    attack: 8,
    defense: 3,
    speed: 2.5,
    attackRange: 1.15,
    aggroRadius: 6.5,
  },
  enemy_soldier: {
    role: 'enemy_soldier',
    name: 'Soldado Rival',
    maxHp: 110,
    attack: 15,
    defense: 8,
    speed: 2.7,
    attackRange: 1.2,
    aggroRadius: 7.5,
  },
  enemy_cavalry: {
    role: 'enemy_cavalry',
    name: 'Cavalaria Rival',
    maxHp: 145,
    attack: 22,
    defense: 10,
    speed: 4.1,
    attackRange: 1.3,
    aggroRadius: 8.5,
  },
  warlord: {
    role: 'warlord',
    name: 'Comandante Rival',
    maxHp: 240,
    attack: 30,
    defense: 15,
    speed: 3.0,
    attackRange: 1.35,
    aggroRadius: 8.0,
  },
};

export const SKIN_TONES = ['#fde0c4', '#f3c59b', '#d99b6c', '#a96c45', '#6e4229'] as const;

export const HAIR_COLORS = [
  '#1f1712',
  '#4a2e1b',
  '#7c4322',
  '#b45309',
  '#d4a147',
  '#9a3412',
  '#33261d',
] as const;

export const MALE_HAIR_STYLES: readonly MaleHairStyle[] = [
  'short',
  'spiky',
  'beard',
  'balding',
];

export const FEMALE_HAIR_STYLES: readonly FemaleHairStyle[] = [
  'long',
  'bun',
  'ponytail',
  'bob',
];

export const MALE_TUNIC_COLORS = [
  '#2563eb',
  '#0284c7',
  '#0f766e',
  '#4d7c0f',
  '#b45309',
  '#475569',
  '#1d4ed8',
] as const;

export const FEMALE_TUNIC_COLORS = [
  '#0d9488',
  '#0891b2',
  '#be185d',
  '#7e22ce',
  '#ca8a04',
  '#c2410c',
  '#059669',
] as const;

export const TUNIC_ACCENT_COLORS = [
  '#e2e8f0',
  '#fde68a',
  '#bae6fd',
  '#fbcfe8',
  '#d9f99d',
  '#fed7aa',
] as const;

export function generateAppearance(gender: Gender, seed: number): CitizenAppearance {
  const h = (salt: number) => {
    let x = Math.imul((seed + salt) | 0, 2654435761) ^ ((seed + salt) >>> 13);
    x = Math.imul(x, 1597334677);
    return (x ^ (x >>> 16)) >>> 0;
  };

  const skinTone = SKIN_TONES[h(11) % SKIN_TONES.length] ?? '#f3c59b';
  const hairColor = HAIR_COLORS[h(23) % HAIR_COLORS.length] ?? '#4a2e1b';
  const hairStyle =
    gender === 'M'
      ? (MALE_HAIR_STYLES[h(37) % MALE_HAIR_STYLES.length] ?? 'short')
      : (FEMALE_HAIR_STYLES[h(37) % FEMALE_HAIR_STYLES.length] ?? 'long');
  const tunicPool = gender === 'M' ? MALE_TUNIC_COLORS : FEMALE_TUNIC_COLORS;
  const tunicColor = tunicPool[h(53) % tunicPool.length] ?? '#0284c7';
  const accentColor = TUNIC_ACCENT_COLORS[h(71) % TUNIC_ACCENT_COLORS.length] ?? '#fde68a';

  return {
    skinTone,
    hairColor,
    hairStyle,
    tunicColor,
    accentColor,
  };
}

export const MALE_NAMES = [
  'Lucas',
  'Mateus',
  'Henrique',
  'Rafael',
  'Gabriel',
  'Pedro',
  'Artur',
  'Bruno',
  'Diego',
  'Caio',
  'Vitor',
  'Tiago',
  'Eduardo',
  'Daniel',
  'Samuel',
  'Leonardo',
  'André',
  'Tomás',
  'Heitor',
  'Bernardo',
];

export const FEMALE_NAMES = [
  'Helena',
  'Sofia',
  'Clara',
  'Laura',
  'Beatriz',
  'Marina',
  'Camila',
  'Alice',
  'Júlia',
  'Isabela',
  'Lívia',
  'Manuela',
  'Cecília',
  'Valentina',
  'Lorena',
  'Bianca',
  'Natália',
  'Olívia',
  'Estela',
  'Luísa',
];
