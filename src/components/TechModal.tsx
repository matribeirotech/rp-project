import {
  Check,
  Coins,
  FlaskConical,
  Landmark,
  Lock,
  Sparkles,
  TrendingUp,
  X,
} from 'lucide-react';
import { TAX_RATE_CONFIG, TECH_LIST, TECHS } from '../data/tech';
import { useGameStore } from '../store/useGameStore';
import type { EraId, TaxRateId, TechDefinition } from '../types/game';

interface TechModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const TAX_RATES: readonly TaxRateId[] = ['low', 'balanced', 'high'];

const TECH_ERA_GROUPS: readonly { era: EraId; title: string; accentClass: string }[] = [
  { era: 2, title: 'Era 2 — Área Rural', accentClass: 'text-emerald-400 border-emerald-500/30' },
  { era: 3, title: 'Era 3 — Metrópole', accentClass: 'text-sky-400 border-sky-500/30' },
  { era: 4, title: 'Era 4 — Nação & Espaço', accentClass: 'text-purple-300 border-purple-500/30' },
];

function formatRate(rate: number): string {
  if (Math.abs(rate) < 0.005) return '0.0/s';
  const sign = rate > 0 ? '+' : '';
  return `${sign}${rate.toFixed(1)}/s`;
}

export function TechModal({ isOpen, onClose }: TechModalProps) {
  const currentEra = useGameStore((s) => s.currentEra);
  const activePlanetId = useGameStore((s) => s.activePlanetId);
  const planets = useGameStore((s) => s.planets);
  const setTaxRate = useGameStore((s) => s.setTaxRate);
  const researchTech = useGameStore((s) => s.researchTech);

  if (!isOpen) {
    return null;
  }

  const planet = planets[activePlanetId];
  if (!planet) {
    return null;
  }

  const { nation } = planet;
  const activeTaxCfg = TAX_RATE_CONFIG[nation.taxRate];
  const goldAmount = planet.resources.gold;
  const goldRate = planet.productionRates.gold;

  const renderTechCard = (tech: TechDefinition) => {
    const isUnlocked = nation.unlockedTechs.includes(tech.id);
    const hasEra = currentEra >= tech.era;
    const prereqsMet = tech.prerequisites.every((pid) =>
      nation.unlockedTechs.includes(pid)
    );
    const hasScience = nation.sciencePoints >= tech.scienceCost;
    const hasGold = goldAmount >= tech.goldCost;
    const canResearch = !isUnlocked && hasEra && prereqsMet && hasScience && hasGold;

    let statusLabel = 'BLOQUEADA';
    let statusClass = 'border-[#2b384c] bg-[#080c12] text-slate-400';

    if (isUnlocked) {
      statusLabel = 'PESQUISADA';
      statusClass = 'border-emerald-500/60 bg-emerald-950/50 text-emerald-300';
    } else if (hasEra && prereqsMet) {
      statusLabel = 'DISPONÍVEL';
      statusClass = canResearch
        ? 'border-purple-400/80 bg-purple-950/60 text-purple-200'
        : 'border-[#d4a359]/50 bg-[#d4a359]/15 text-[#e8c27d]';
    }

    let buttonLabel = 'Pesquisar Tecnologia';
    if (isUnlocked) {
      buttonLabel = 'Tecnologia Concluída';
    } else if (!hasEra) {
      buttonLabel = `Requer Prefeitura Era ${tech.era}`;
    } else if (!prereqsMet) {
      buttonLabel = 'Pré-requisito Pendente';
    } else if (!hasScience || !hasGold) {
      buttonLabel = 'Pesquisa ou Ouro Insuficiente';
    }

    return (
      <div
        key={tech.id}
        className={`rounded-sm border p-3 flex flex-col justify-between gap-2.5 transition-colors ${
          isUnlocked
            ? 'border-emerald-500/45 bg-emerald-950/15'
            : canResearch
              ? 'border-purple-500/65 bg-purple-950/20'
              : 'border-[#222c3c] bg-[#0d131d]/75'
        }`}
      >
        <div className="space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs font-bold text-slate-100 leading-tight">
                {tech.name}
              </div>
              <p className="text-[11px] leading-snug text-slate-400 mt-0.5">
                {tech.shortDesc}
              </p>
            </div>
            <span
              className={`rounded-sm border px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase tracking-wider shrink-0 ${statusClass}`}
            >
              {statusLabel}
            </span>
          </div>

          <div className="rounded-sm border border-purple-500/30 bg-[#080c12]/85 px-2 py-1.5 text-[11px] text-purple-200 leading-snug flex items-start gap-1.5">
            <Sparkles className="h-3.5 w-3.5 text-purple-400 shrink-0 mt-0.5" />
            <span>{tech.effectSummary}</span>
          </div>

          <div className="space-y-1">
            <div className="font-mono text-[9px] uppercase tracking-wider text-slate-500">
              Pré-requisitos
            </div>
            {tech.prerequisites.length === 0 ? (
              <div className="font-mono text-[10px] text-slate-500">
                Nenhum pré-requisito (apenas Era {tech.era})
              </div>
            ) : (
              <div className="flex flex-wrap gap-1">
                {tech.prerequisites.map((prereqId) => {
                  const met = nation.unlockedTechs.includes(prereqId);
                  return (
                    <span
                      key={prereqId}
                      className={`rounded-sm inline-flex items-center gap-1 border px-1.5 py-0.5 font-mono text-[10px] ${
                        met
                          ? 'border-emerald-500/40 bg-emerald-950/40 text-emerald-300'
                          : 'border-red-500/40 bg-red-950/35 text-red-300'
                      }`}
                    >
                      {met ? (
                        <Check className="h-2.5 w-2.5 shrink-0" />
                      ) : (
                        <Lock className="h-2.5 w-2.5 shrink-0" />
                      )}
                      <span>{TECHS[prereqId].name}</span>
                    </span>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div className="pt-2 border-t border-[#1c2535] space-y-2">
          <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px] tabular-nums">
            <span
              className={`rounded-sm border px-1.5 py-0.5 inline-flex items-center gap-1 ${
                isUnlocked || hasScience
                  ? 'border-purple-500/40 bg-purple-950/35 text-purple-200'
                  : 'border-red-500/50 bg-red-950/40 text-red-300'
              }`}
            >
              <FlaskConical className="h-3 w-3 shrink-0" />
              <span>{tech.scienceCost} Pesquisa</span>
            </span>

            <span
              className={`rounded-sm border px-1.5 py-0.5 inline-flex items-center gap-1 ${
                isUnlocked || hasGold
                  ? 'border-[#d4a359]/45 bg-[#d4a359]/12 text-[#f2d399]'
                  : 'border-red-500/50 bg-red-950/40 text-red-300'
              }`}
            >
              <Coins className="h-3 w-3 shrink-0" />
              <span>{tech.goldCost} Ouro</span>
            </span>

            {!hasEra && !isUnlocked && (
              <span className="ml-auto rounded-sm border border-[#d4a359]/40 bg-[#d4a359]/10 px-1.5 py-0.5 text-[#e8c27d]">
                Era {tech.era}
              </span>
            )}
          </div>

          <button
            type="button"
            disabled={!canResearch}
            onClick={() => researchTech(tech.id)}
            className={`w-full py-1.5 px-3 rounded-sm border font-mono text-[11px] font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 transition-colors ${
              isUnlocked
                ? 'border-emerald-500/40 bg-emerald-950/30 text-emerald-400 cursor-default'
                : canResearch
                  ? 'border-purple-400 bg-purple-500 hover:bg-purple-400 text-[#090d14] cursor-pointer'
                  : 'border-[#1c2535] bg-[#080c12] text-slate-500 cursor-not-allowed'
            }`}
          >
            {isUnlocked ? (
              <Check className="h-3.5 w-3.5" />
            ) : !hasEra || !prereqsMet ? (
              <Lock className="h-3.5 w-3.5" />
            ) : (
              <FlaskConical className="h-3.5 w-3.5" />
            )}
            <span>{buttonLabel}</span>
          </button>
        </div>
      </div>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#04060a]/80 backdrop-blur-sm flex items-center justify-center p-4 select-none animate-panel-fade"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="tech-modal-title"
    >
      <div
        className="w-full max-w-4xl hud-panel-solid rounded-sm flex flex-col max-h-[90vh] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 py-3 border-b border-[#222c3c] flex items-center justify-between bg-[#0d131d]/90">
          <div className="flex items-center gap-2.5">
            <FlaskConical className="h-4 w-4 text-purple-400" />
            <h2
              id="tech-modal-title"
              className="font-mono text-xs font-bold uppercase tracking-[0.16em] text-slate-100"
            >
              Gestão Nacional &amp; Árvore Tecnológica
            </h2>
            <span className="rounded-sm border border-purple-500/40 bg-purple-950/40 px-2 py-0.5 font-mono text-[10px] font-bold text-purple-300 tabular-nums">
              {nation.unlockedTechs.length}/{TECH_LIST.length} Techs
            </span>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="h-7 w-7 rounded-sm border border-[#222c3c] bg-[#080c12] hover:border-[#d4a359]/60 hover:text-[#e8c27d] text-slate-400 flex items-center justify-center transition-colors"
            title="Fechar [Esc]"
            aria-label="Fechar gestão nacional e tecnologia"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 overflow-y-auto space-y-5">
          {/* Top National Metrics + Fiscal Policy */}
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-3">
            <div className="lg:col-span-6 grid grid-cols-3 gap-2 font-mono">
              <div className="rounded-sm border border-[#222c3c] bg-[#0d131d]/85 p-2.5 flex flex-col justify-between">
                <div className="text-[9px] uppercase tracking-wider text-slate-400 flex items-center gap-1">
                  <TrendingUp className="h-3 w-3 text-emerald-400 shrink-0" />
                  <span>PIB Nacional</span>
                </div>
                <div className="text-base font-bold text-emerald-300 tabular-nums mt-1">
                  {Math.floor(nation.gdp).toLocaleString('pt-BR')}
                </div>
                <div className="text-[9px] text-slate-500 mt-0.5">Índice Econômico</div>
              </div>

              <div className="rounded-sm border border-purple-500/35 bg-purple-950/20 p-2.5 flex flex-col justify-between">
                <div className="text-[9px] uppercase tracking-wider text-purple-300 flex items-center gap-1">
                  <FlaskConical className="h-3 w-3 text-purple-400 shrink-0" />
                  <span>Pesquisa</span>
                </div>
                <div className="text-base font-bold text-slate-100 tabular-nums mt-1">
                  {Math.floor(nation.sciencePoints).toLocaleString('pt-BR')}
                </div>
                <div className="text-[10px] font-bold text-purple-300 tabular-nums mt-0.5">
                  +{nation.sciencePerTick.toFixed(1)}/s
                </div>
              </div>

              <div className="rounded-sm border border-[#d4a359]/40 bg-[#d4a359]/10 p-2.5 flex flex-col justify-between">
                <div className="text-[9px] uppercase tracking-wider text-[#e8c27d] flex items-center gap-1">
                  <Coins className="h-3 w-3 text-[#d4a359] shrink-0" />
                  <span>Ouro</span>
                </div>
                <div className="text-base font-bold text-slate-100 tabular-nums mt-1">
                  {Math.floor(goldAmount).toLocaleString('pt-BR')}
                </div>
                <div
                  className={`text-[10px] font-bold tabular-nums mt-0.5 ${
                    goldRate >= 0 ? 'text-[#e8c27d]' : 'text-red-400'
                  }`}
                >
                  {formatRate(goldRate)}
                </div>
              </div>
            </div>

            <div className="lg:col-span-6 rounded-sm border border-[#222c3c] bg-[#0d131d]/80 p-2.5 flex flex-col justify-between gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-slate-300 flex items-center gap-1.5">
                  <Landmark className="h-3.5 w-3.5 text-[#d4a359]" />
                  <span>Política Fiscal (Impostos)</span>
                </span>
                <span className="font-mono text-[10px] font-bold text-[#e8c27d] tabular-nums">
                  +{nation.taxGoldPerTick.toFixed(2)} Ouro/s
                </span>
              </div>

              <div className="grid grid-cols-3 rounded-sm border border-[#2b384c] bg-[#080c12] overflow-hidden">
                {TAX_RATES.map((rate) => {
                  const cfg = TAX_RATE_CONFIG[rate];
                  const isActive = nation.taxRate === rate;
                  return (
                    <button
                      key={rate}
                      type="button"
                      onClick={() => setTaxRate(rate)}
                      className={`py-1.5 px-2 font-mono text-[10px] font-bold uppercase tracking-wide border-r border-[#1c2535] last:border-r-0 transition-colors ${
                        isActive
                          ? 'bg-[#d4a359] text-[#090d14]'
                          : 'bg-[#080c12] text-slate-400 hover:bg-[#141d2b] hover:text-slate-100'
                      }`}
                    >
                      {cfg.label}
                    </button>
                  );
                })}
              </div>

              <p className="text-[11px] leading-snug text-slate-400">
                {activeTaxCfg.desc}
              </p>
            </div>
          </section>

          <div className="hud-brass-line opacity-40" />

          {/* Tech Tree Grouped by Era */}
          <section className="space-y-4">
            {TECH_ERA_GROUPS.map((group) => {
              const techsInEra = TECH_LIST.filter((t) => t.era === group.era);
              const eraUnlocked = currentEra >= group.era;
              return (
                <div key={group.era} className="space-y-2">
                  <div className="flex items-center justify-between gap-2 border-b border-[#1c2535] pb-1.5">
                    <h3
                      className={`font-mono text-[11px] font-bold uppercase tracking-widest ${group.accentClass}`}
                    >
                      {group.title}
                    </h3>
                    <span
                      className={`font-mono text-[10px] uppercase ${
                        eraUnlocked ? 'text-emerald-400' : 'text-[#d4a359]/80'
                      }`}
                    >
                      {eraUnlocked ? 'Era Alcançada' : `Bloqueada — Requer Era ${group.era}`}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    {techsInEra.map(renderTechCard)}
                  </div>
                </div>
              );
            })}
          </section>
        </div>

        {/* Footer */}
        <div className="px-4 py-2.5 border-t border-[#222c3c] bg-[#080c12]/90 flex items-center justify-between gap-2">
          <span className="font-mono text-[10px] text-slate-400">
            Dica: Construa Laboratórios Nacionais (Era 2+) para acelerar Pontos de Pesquisa. Atalho [T].
          </span>
          <button
            type="button"
            onClick={onClose}
            className="h-8 px-4 rounded-sm border border-[#2b384c] bg-[#0d131d] hover:border-[#d4a359]/65 hover:text-[#e8c27d] text-slate-100 font-mono text-xs font-bold uppercase tracking-wider transition-colors"
          >
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
}
