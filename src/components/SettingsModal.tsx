import {
  Check,
  Eye,
  Footprints,
  Pickaxe,
  RotateCcw,
  Settings,
  ShieldAlert,
  Swords,
  X,
} from 'lucide-react';
import { DIFFICULTIES, DIFFICULTY_LIST } from '../data/difficulty';
import { useGameStore } from '../store/useGameStore';
import type { DifficultyId } from '../types/game';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

function formatPct(mult: number): string {
  return `${Math.round(mult * 100)}%`;
}

export function SettingsModal({ isOpen, onClose }: SettingsModalProps) {
  const settings = useGameStore((s) => s.settings);
  const updateSettings = useGameStore((s) => s.updateSettings);
  const resetGame = useGameStore((s) => s.resetGame);

  if (!isOpen) {
    return null;
  }

  const activeDiff = DIFFICULTIES[settings.difficulty];

  const handleSelectDifficulty = (difficulty: DifficultyId) => {
    updateSettings({ difficulty });
  };

  const handleApplyNewMap = () => {
    resetGame(settings.difficulty);
    onClose();
  };

  const toggleItems = [
    {
      key: 'autonomousVillagers' as const,
      title: 'Aldeões Autônomos',
      description:
        'Aldeões ociosos procuram e coletam madeira, pedra, fazendas ou minérios próximos automaticamente.',
      icon: Pickaxe,
      enabled: settings.autonomousVillagers,
    },
    {
      key: 'autoFleeVillagers' as const,
      title: 'Fuga Inteligente de Aldeões',
      description:
        'Aldeões recuam automaticamente em direção à Prefeitura ao avistar ou sofrer ataques inimigos.',
      icon: Footprints,
      enabled: settings.autoFleeVillagers,
    },
    {
      key: 'showCombatEffects' as const,
      title: 'Efeitos Visuais de Combate',
      description:
        'Exibe flashes de impacto, disparos de Torres de Guarda e alertas visuais no campo de batalha.',
      icon: Eye,
      enabled: settings.showCombatEffects,
    },
  ];

  return (
    <div
      className="fixed inset-0 z-50 bg-[#04060a]/80 backdrop-blur-sm flex items-center justify-center p-4 select-none animate-panel-fade"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
    >
      <div
        className="w-full max-w-3xl hud-panel-solid rounded-sm flex flex-col max-h-[90vh] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 py-3 border-b border-[#222c3c] flex items-center justify-between bg-[#0d131d]/90">
          <div className="flex items-center gap-2.5">
            <Settings className="h-4 w-4 text-[#d4a359]" />
            <h2
              id="settings-modal-title"
              className="font-mono text-xs font-bold uppercase tracking-[0.16em] text-slate-100"
            >
              Configurações &amp; Dificuldade
            </h2>
            <span
              className={`rounded-sm border px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${activeDiff.colorClass}`}
            >
              {activeDiff.name}
            </span>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="h-7 w-7 rounded-sm border border-[#222c3c] bg-[#080c12] hover:border-[#d4a359]/60 hover:text-[#e8c27d] text-slate-400 flex items-center justify-center transition-colors"
            title="Fechar [Esc]"
            aria-label="Fechar configurações"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 overflow-y-auto space-y-5">
          {/* Difficulty Selection */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-mono text-[11px] font-bold uppercase tracking-widest text-slate-200 flex items-center gap-1.5">
                  <Swords className="h-3.5 w-3.5 text-[#d4a359]" />
                  <span>Nível de Dificuldade</span>
                </h3>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Ajuste em tempo real na partida atual ou inicie um novo continente com a dificuldade escolhida.
                </p>
              </div>

              <button
                type="button"
                onClick={handleApplyNewMap}
                className="h-8 px-3 rounded-sm border border-[#d4a359]/75 bg-[#d4a359]/15 hover:bg-[#d4a359]/25 text-[#f2d399] font-mono text-[11px] font-bold uppercase tracking-wider flex items-center gap-1.5 transition-colors shrink-0"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Aplicar em Novo Mapa</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {DIFFICULTY_LIST.map((cfg) => {
                const isSelected = settings.difficulty === cfg.id;
                const raidFreqMult = 1 / cfg.raidIntervalMult;
                const expansionSpeedMult = 1 / cfg.expansionIntervalMult;

                return (
                  <button
                    key={cfg.id}
                    type="button"
                    onClick={() => handleSelectDifficulty(cfg.id)}
                    className={`text-left p-3 rounded-sm border transition-all flex flex-col justify-between gap-2.5 ${
                      isSelected
                        ? 'border-[#d4a359] bg-[#d4a359]/10 shadow-[inset_0_0_0_1px_rgba(212,163,89,0.28)]'
                        : 'border-[#222c3c] bg-[#0d131d]/70 hover:bg-[#141d2b]/80 hover:border-[#2f3d52]'
                    }`}
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`rounded-sm border px-2 py-0.5 font-mono text-xs font-bold uppercase tracking-wider ${cfg.colorClass}`}
                        >
                          {cfg.name}
                        </span>
                        {isSelected ? (
                          <span className="inline-flex items-center gap-1 font-mono text-[10px] font-bold uppercase text-[#e8c27d]">
                            <Check className="h-3.5 w-3.5" />
                            ATIVA
                          </span>
                        ) : (
                          <span className="font-mono text-[10px] uppercase text-slate-500">
                            Selecionar
                          </span>
                        )}
                      </div>

                      <p className="text-[11px] leading-snug text-slate-400">
                        {cfg.tagline}
                      </p>
                    </div>

                    <div className="grid grid-cols-2 gap-1 pt-2 border-t border-[#1c2535] font-mono text-[10px] tabular-nums">
                      <div className="flex items-center justify-between rounded-sm border border-[#1c2535] bg-[#080c12] px-1.5 py-1">
                        <span className="text-slate-500">HP Inimigo</span>
                        <span
                          className={
                            cfg.enemyHpMult > 1
                              ? 'text-red-400 font-bold'
                              : cfg.enemyHpMult < 1
                                ? 'text-emerald-400 font-bold'
                                : 'text-slate-200 font-bold'
                          }
                        >
                          {formatPct(cfg.enemyHpMult)}
                        </span>
                      </div>

                      <div className="flex items-center justify-between rounded-sm border border-[#1c2535] bg-[#080c12] px-1.5 py-1">
                        <span className="text-slate-500">ATQ Inimigo</span>
                        <span
                          className={
                            cfg.enemyAtkMult > 1
                              ? 'text-red-400 font-bold'
                              : cfg.enemyAtkMult < 1
                                ? 'text-emerald-400 font-bold'
                                : 'text-slate-200 font-bold'
                          }
                        >
                          {formatPct(cfg.enemyAtkMult)}
                        </span>
                      </div>

                      <div className="flex items-center justify-between rounded-sm border border-[#1c2535] bg-[#080c12] px-1.5 py-1">
                        <span className="text-slate-500">Incursões</span>
                        <span
                          className={
                            raidFreqMult > 1.05
                              ? 'text-red-400 font-bold'
                              : raidFreqMult < 0.95
                                ? 'text-emerald-400 font-bold'
                                : 'text-slate-200 font-bold'
                          }
                        >
                          {formatPct(raidFreqMult)}
                          {cfg.raidSquadBonus > 0 ? ` (+${cfg.raidSquadBonus})` : ''}
                        </span>
                      </div>

                      <div className="flex items-center justify-between rounded-sm border border-[#1c2535] bg-[#080c12] px-1.5 py-1">
                        <span className="text-slate-500">Expansão Rival</span>
                        <span
                          className={
                            expansionSpeedMult > 1.05
                              ? 'text-[#e8c27d] font-bold'
                              : expansionSpeedMult < 0.95
                                ? 'text-emerald-400 font-bold'
                                : 'text-slate-200 font-bold'
                          }
                        >
                          {formatPct(expansionSpeedMult)}
                        </span>
                      </div>

                      <div className="col-span-2 flex items-center justify-between rounded-sm border border-[#1c2535] bg-[#080c12] px-1.5 py-1">
                        <span className="text-slate-500">Coleta &amp; Recursos Iniciais</span>
                        <span
                          className={
                            cfg.playerGatherMult > 1
                              ? 'text-emerald-400 font-bold'
                              : cfg.playerGatherMult < 1
                                ? 'text-[#e8c27d] font-bold'
                                : 'text-slate-200 font-bold'
                          }
                        >
                          Coleta {formatPct(cfg.playerGatherMult)} • Início{' '}
                          {formatPct(cfg.startingResourceMult)}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          <div className="hud-brass-line opacity-40" />

          {/* AI & Visual Behavior Toggles */}
          <section className="space-y-2.5">
            <h3 className="font-mono text-[11px] font-bold uppercase tracking-widest text-slate-200 flex items-center gap-1.5">
              <ShieldAlert className="h-3.5 w-3.5 text-sky-400" />
              <span>Comportamento da IA &amp; Visual</span>
            </h3>

            <div className="space-y-2">
              {toggleItems.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.key}
                    type="button"
                    role="switch"
                    aria-checked={item.enabled}
                    onClick={() => updateSettings({ [item.key]: !item.enabled })}
                    className={`w-full text-left p-3 rounded-sm border transition-colors flex items-center justify-between gap-3 ${
                      item.enabled
                        ? 'border-emerald-500/45 bg-emerald-950/15 hover:bg-emerald-950/25'
                        : 'border-[#222c3c] bg-[#0d131d]/60 hover:bg-[#141d2b]/70'
                    }`}
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      <div
                        className={`h-8 w-8 rounded-sm border flex items-center justify-center shrink-0 mt-0.5 ${
                          item.enabled
                            ? 'border-emerald-500/50 bg-[#080c12] text-emerald-400'
                            : 'border-[#2b384c] bg-[#080c12] text-slate-500'
                        }`}
                      >
                        <Icon className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-100">{item.title}</div>
                        <p className="text-[11px] leading-snug text-slate-400 mt-0.5">
                          {item.description}
                        </p>
                      </div>
                    </div>

                    <div
                      className={`shrink-0 rounded-sm border px-2.5 py-1 font-mono text-[10px] font-bold uppercase tracking-wider ${
                        item.enabled
                          ? 'border-emerald-400/70 bg-emerald-500 text-[#090d14]'
                          : 'border-[#2b384c] bg-[#080c12] text-slate-500'
                      }`}
                    >
                      {item.enabled ? 'ATIVO' : 'DESATIVADO'}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        </div>

        {/* Footer */}
        <div className="px-4 py-2.5 border-t border-[#222c3c] bg-[#080c12]/90 flex items-center justify-between gap-2">
          <span className="font-mono text-[10px] text-slate-400">
            Alterações são aplicadas instantaneamente e gravadas no Save v4.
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
