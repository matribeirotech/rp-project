import type { TaxRateId, TechDefinition, TechId } from '../types/game';

export const TECH_LIST: TechDefinition[] = [
  {
    id: 'reinforced_walls',
    name: 'Muralhas Reforçadas',
    era: 2,
    shortDesc: 'Engenharia defensiva para proteger a fortaleza contra cercos rivais.',
    effectSummary: '+45% HP em Muros e Torres de Guarda; +25% dano de Torres.',
    scienceCost: 25,
    goldCost: 15,
    prerequisites: [],
  },
  {
    id: 'modern_agronomy',
    name: 'Agronomia Moderna',
    era: 2,
    shortDesc: 'Rotação de culturas e irrigação para sustentar grandes populações.',
    effectSummary: '+30% produção de Alimento em Fazendas e Moinhos.',
    scienceCost: 30,
    goldCost: 18,
    prerequisites: [],
  },
  {
    id: 'advanced_metallurgy',
    name: 'Metalurgia Avançada',
    era: 3,
    shortDesc: 'Fornos de alta eficiência para refino industrial.',
    effectSummary: '+30% produção de Cobre, Ferro e Aço.',
    scienceCost: 50,
    goldCost: 35,
    prerequisites: ['reinforced_walls'],
  },
  {
    id: 'war_doctrine',
    name: 'Doutrina de Guerra',
    era: 3,
    shortDesc: 'Táticas coordenadas de infantaria, cavalaria e oficiais.',
    effectSummary: '+20% ATQ e +15% DEF para todas as tropas aliadas.',
    scienceCost: 55,
    goldCost: 40,
    prerequisites: ['reinforced_walls'],
  },
  {
    id: 'deep_excavation',
    name: 'Escavação Profunda',
    era: 4,
    shortDesc: 'Perfuração geotérmica para jazidas raras de Ouro e Diamante.',
    effectSummary: '+35% produção em Minas de Ouro e Escavadoras de Diamante.',
    scienceCost: 85,
    goldCost: 60,
    prerequisites: ['advanced_metallurgy'],
  },
  {
    id: 'orbital_propulsion',
    name: 'Propulsão Espacial',
    era: 4,
    shortDesc: 'Motores foguete e telemetria orbital — pré-requisito para o Porto Espacial.',
    effectSummary: 'Desbloqueia a construção do Porto Espacial (Era 4 → Etapa 5).',
    scienceCost: 130,
    goldCost: 90,
    prerequisites: ['deep_excavation', 'war_doctrine'],
  },
];

export const TECHS: Record<TechId, TechDefinition> = TECH_LIST.reduce(
  (acc, tech) => {
    acc[tech.id] = tech;
    return acc;
  },
  {} as Record<TechId, TechDefinition>
);

export const TAX_RATE_CONFIG: Record<
  TaxRateId,
  {
    label: string;
    ratePct: number;
    goldPerCitizen: number;
    efficiencyMult: number;
    birthMult: number;
    desc: string;
  }
> = {
  low: {
    label: 'Baixo (5%)',
    ratePct: 5,
    goldPerCitizen: 0.04,
    efficiencyMult: 1.05,
    birthMult: 1.25,
    desc: 'Estimula natalidade (+25%) e produtividade (+5%), baixa arrecadação.',
  },
  balanced: {
    label: 'Equilibrado (10%)',
    ratePct: 10,
    goldPerCitizen: 0.09,
    efficiencyMult: 1.0,
    birthMult: 1.0,
    desc: 'Equilíbrio saudável entre tesouro nacional e crescimento populacional.',
  },
  high: {
    label: 'Alto (20%)',
    ratePct: 20,
    goldPerCitizen: 0.17,
    efficiencyMult: 0.9,
    birthMult: 0.65,
    desc: 'Máxima arrecadação de Ouro, mas reduz produtividade (-10%) e natalidade.',
  },
};
