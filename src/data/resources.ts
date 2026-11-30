import type { EraId, ResourceDefinition, ResourceId } from '../types/game';

export const RESOURCE_LIST: ResourceDefinition[] = [
  {
    id: 'wood',
    name: 'Madeira',
    category: 'basic',
    categoryLabel: 'Básico',
    rarity: 'common',
    rarityLabel: 'Comum',
    origin: 'Florestas / Serrarias',
    unlockEra: 1,
    accentHex: '#d97706',
    badgeClass: 'text-amber-400 border-amber-500/40 bg-amber-950/40',
  },
  {
    id: 'stone',
    name: 'Pedra',
    category: 'basic',
    categoryLabel: 'Básico',
    rarity: 'common',
    rarityLabel: 'Comum',
    origin: 'Pedreiras / Afloramentos',
    unlockEra: 1,
    accentHex: '#94a3b8',
    badgeClass: 'text-slate-300 border-slate-500/40 bg-slate-900/60',
  },
  {
    id: 'food',
    name: 'Alimento',
    category: 'subsistence',
    categoryLabel: 'Subsistência',
    rarity: 'common',
    rarityLabel: 'Comum',
    origin: 'Fazendas / Área Rural',
    unlockEra: 1,
    accentHex: '#84cc16',
    badgeClass: 'text-lime-400 border-lime-500/40 bg-lime-950/40',
  },
  {
    id: 'copper',
    name: 'Cobre',
    category: 'industrial',
    categoryLabel: 'Industrial',
    rarity: 'uncommon',
    rarityLabel: 'Incomum',
    origin: 'Minas de Cobre',
    unlockEra: 3,
    accentHex: '#ea580c',
    badgeClass: 'text-orange-400 border-orange-500/40 bg-orange-950/40',
  },
  {
    id: 'iron',
    name: 'Ferro',
    category: 'industrial',
    categoryLabel: 'Industrial',
    rarity: 'uncommon',
    rarityLabel: 'Incomum',
    origin: 'Minas de Ferro',
    unlockEra: 3,
    accentHex: '#71717a',
    badgeClass: 'text-zinc-300 border-zinc-500/40 bg-zinc-900/60',
  },
  {
    id: 'steel',
    name: 'Aço',
    category: 'refined',
    categoryLabel: 'Refinado',
    rarity: 'rare',
    rarityLabel: 'Raro',
    origin: 'Siderúrgica',
    unlockEra: 3,
    accentHex: '#38bdf8',
    badgeClass: 'text-sky-400 border-sky-500/40 bg-sky-950/40',
  },
  {
    id: 'gold',
    name: 'Ouro',
    category: 'economy',
    categoryLabel: 'Economia / Tech',
    rarity: 'very_rare',
    rarityLabel: 'Muito Raro',
    origin: 'Minas Profundas / Comércio',
    unlockEra: 4,
    accentHex: '#facc15',
    badgeClass: 'text-yellow-400 border-yellow-500/40 bg-yellow-950/40',
  },
  {
    id: 'diamond',
    name: 'Diamante',
    category: 'hightech',
    categoryLabel: 'Alta Tecnologia',
    rarity: 'legendary',
    rarityLabel: 'Lendário',
    origin: 'Escavação Profunda / Outros Planetas',
    unlockEra: 4,
    accentHex: '#22d3ee',
    badgeClass: 'text-cyan-300 border-cyan-400/50 bg-cyan-950/40',
  },
];

export const RESOURCES: Record<ResourceId, ResourceDefinition> = RESOURCE_LIST.reduce(
  (acc, def) => {
    acc[def.id] = def;
    return acc;
  },
  {} as Record<ResourceId, ResourceDefinition>
);

export function createEmptyResourceRecord(): Record<ResourceId, number> {
  return {
    wood: 0,
    stone: 0,
    food: 0,
    copper: 0,
    iron: 0,
    steel: 0,
    gold: 0,
    diamond: 0,
  };
}

export function getResourcesForEra(era: EraId): ResourceDefinition[] {
  return RESOURCE_LIST.filter((r) => r.unlockEra <= era);
}

export const ERA_METADATA: Record<EraId, { name: string; subtitle: string }> = {
  1: { name: 'Era 1 — Vila', subtitle: 'Coleta Básica & Assentamento Inicial' },
  2: { name: 'Era 2 — Área Rural', subtitle: 'Agricultura & Excedente Alimentar' },
  3: { name: 'Era 3 — Metrópole', subtitle: 'Indústria Pesada, Energia & Arranha-Céus' },
  4: { name: 'Era 4 — Nação', subtitle: 'Distritos Integrados, Pesquisa & Base Espacial' },
  5: { name: 'Era 5 — Domínio Planetário', subtitle: 'Colônias & Logística Interplanetária' },
};
