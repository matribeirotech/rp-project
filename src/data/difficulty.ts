import type { DifficultyConfig, DifficultyId, GameSettings } from '../types/game';

export const DIFFICULTY_LIST: DifficultyConfig[] = [
  {
    id: 'easy',
    name: 'Explorador',
    tagline: 'Foco em construção e exploração. Rivais crescem devagar e atacam com menos força.',
    enemyHpMult: 0.75,
    enemyAtkMult: 0.75,
    raidIntervalMult: 1.45,
    raidSquadBonus: 0,
    expansionIntervalMult: 1.5,
    playerGatherMult: 1.2,
    startingResourceMult: 1.25,
    colorClass: 'text-emerald-400 border-emerald-500/50 bg-emerald-950/30',
  },
  {
    id: 'normal',
    name: 'Estrategista',
    tagline: 'Equilíbrio real de guerra e economia. Rivais se expandem e enviam esquadrões.',
    enemyHpMult: 1.0,
    enemyAtkMult: 1.0,
    raidIntervalMult: 1.0,
    raidSquadBonus: 1,
    expansionIntervalMult: 1.0,
    playerGatherMult: 1.0,
    startingResourceMult: 1.0,
    colorClass: 'text-sky-400 border-sky-500/50 bg-sky-950/30',
  },
  {
    id: 'hard',
    name: 'Conquistador',
    tagline: 'Países rivais agressivos e expansão rápida. Exige muralhas, torres e Capitão ativo.',
    enemyHpMult: 1.32,
    enemyAtkMult: 1.28,
    raidIntervalMult: 0.72,
    raidSquadBonus: 2,
    expansionIntervalMult: 0.72,
    playerGatherMult: 0.95,
    startingResourceMult: 0.9,
    colorClass: 'text-amber-400 border-amber-500/50 bg-amber-950/30',
  },
  {
    id: 'brutal',
    name: 'Imperador',
    tagline: 'Sobrevivência extrema! Incursões pesadas constantes — sua Prefeitura está sempre em risco.',
    enemyHpMult: 1.65,
    enemyAtkMult: 1.55,
    raidIntervalMult: 0.52,
    raidSquadBonus: 3,
    expansionIntervalMult: 0.55,
    playerGatherMult: 0.9,
    startingResourceMult: 0.85,
    colorClass: 'text-red-400 border-red-500/50 bg-red-950/30',
  },
];

export const DIFFICULTIES: Record<DifficultyId, DifficultyConfig> = DIFFICULTY_LIST.reduce(
  (acc, cfg) => {
    acc[cfg.id] = cfg;
    return acc;
  },
  {} as Record<DifficultyId, DifficultyConfig>
);

export const DEFAULT_SETTINGS: GameSettings = {
  difficulty: 'normal',
  autonomousVillagers: true,
  autoFleeVillagers: true,
  showCombatEffects: true,
};
