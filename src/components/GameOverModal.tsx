import {
  Clock,
  Crown,
  Flag,
  Landmark,
  Rocket,
  RotateCcw,
  ShieldAlert,
  Skull,
  Swords,
  TrendingUp,
  Trophy,
  Users,
} from 'lucide-react';
import { DIFFICULTIES } from '../data/difficulty';
import { ERA_METADATA } from '../data/resources';
import { useGameStore } from '../store/useGameStore';
import type { DifficultyId } from '../types/game';

function getNextDifficulty(current: DifficultyId): DifficultyId {
  switch (current) {
    case 'easy':
      return 'normal';
    case 'normal':
      return 'hard';
    case 'hard':
      return 'brutal';
    case 'brutal':
      return 'brutal';
  }
}

function getLowerDifficulty(current: DifficultyId): DifficultyId {
  switch (current) {
    case 'brutal':
      return 'normal';
    case 'hard':
      return 'normal';
    case 'normal':
      return 'easy';
    case 'easy':
      return 'easy';
  }
}

export function GameOverModal() {
  const gameStatus = useGameStore((s) => s.gameStatus);
  const tick = useGameStore((s) => s.tick);
  const currentEra = useGameStore((s) => s.currentEra);
  const settings = useGameStore((s) => s.settings);
  const activePlanetId = useGameStore((s) => s.activePlanetId);
  const planets = useGameStore((s) => s.planets);
  const resetGame = useGameStore((s) => s.resetGame);
  const continueAfterVictory = useGameStore((s) => s.continueAfterVictory);

  if (gameStatus === 'playing') {
    return null;
  }

  const planet = planets[activePlanetId];
  const diffCfg = DIFFICULTIES[settings.difficulty];
  const isVictory = gameStatus === 'victory';

  const popCount = planet?.population.current ?? 0;
  const gdp = Math.floor(planet?.nation.gdp ?? 0);
  const totalFactions = planet?.factions.length ?? 0;
  const defeatedFactions = planet
    ? planet.factions.filter((f) => f.defeated).length
    : 0;
  const totalKills = planet
    ? planet.units.reduce((sum, u) => sum + u.kills, 0)
    : 0;

  const lowerDifficulty = getLowerDifficulty(settings.difficulty);
  const nextDifficulty = getNextDifficulty(settings.difficulty);

  return (
    <div
      className="fixed inset-0 z-50 bg-[#04060a]/88 backdrop-blur-md flex items-center justify-center p-4 select-none animate-panel-fade"
      role="dialog"
      aria-modal="true"
      aria-labelledby="gameover-modal-title"
    >
      <div
        className={`w-full max-w-2xl hud-panel-solid rounded-sm border-2 overflow-hidden ${
          isVictory ? 'border-[#d4a359]' : 'border-red-600/90'
        }`}
      >
        {/* Dramatic Banner Header */}
        <div
          className={`px-6 py-6 border-b text-center space-y-3 ${
            isVictory
              ? 'border-[#d4a359]/35 bg-gradient-to-b from-[#d4a359]/20 via-emerald-950/25 to-[#090d14]'
              : 'border-red-900/70 bg-gradient-to-b from-red-950/70 via-red-950/25 to-[#090d14]'
          }`}
        >
          <div className="flex justify-center">
            <div
              className={`h-14 w-14 rounded-sm border-2 flex items-center justify-center ${
                isVictory
                  ? 'border-[#e8c27d] bg-[#d4a359]/18 text-[#f2d399]'
                  : 'border-red-500 bg-red-600/20 text-red-400'
              }`}
            >
              {isVictory ? (
                <Trophy className="h-7 w-7" />
              ) : (
                <Skull className="h-7 w-7" />
              )}
            </div>
          </div>

          <div className="space-y-1">
            <div
              className={`font-mono text-[10px] font-bold uppercase tracking-[0.3em] ${
                isVictory ? 'text-emerald-400' : 'text-red-400'
              }`}
            >
              {isVictory ? 'VITÓRIA ESTRATÉGICA' : 'DERROTA TOTAL'}
            </div>
            <h2
              id="gameover-modal-title"
              className={`font-mono text-2xl sm:text-3xl font-black uppercase tracking-wider ${
                isVictory ? 'text-[#f2d399]' : 'text-red-400'
              }`}
            >
              {isVictory
                ? 'DOMÍNIO CONTINENTAL ALCANÇADO'
                : 'CIVILIZAÇÃO ELIMINADA'}
            </h2>
            <p className="text-sm text-slate-300 max-w-lg mx-auto">
              {isVictory
                ? 'Todas as nações rivais foram derrotadas! O continente agora responde à sua bandeira.'
                : 'Sua Prefeitura foi destruída pelas forças rivais.'}
            </p>
          </div>
        </div>

        {/* Match Summary Stats */}
        <div className="p-5 space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 font-mono">
            <div className="rounded-sm border border-[#222c3c] bg-[#0d131d]/80 p-2.5">
              <div className="text-[9px] uppercase tracking-wider text-slate-500 flex items-center gap-1">
                <Clock className="h-3 w-3 text-[#d4a359]" />
                <span>Ticks Sobrevividos</span>
              </div>
              <div className="text-base font-bold text-slate-100 tabular-nums mt-1">
                {tick.toLocaleString('pt-BR')}
              </div>
            </div>

            <div className="rounded-sm border border-[#222c3c] bg-[#0d131d]/80 p-2.5">
              <div className="text-[9px] uppercase tracking-wider text-slate-500 flex items-center gap-1">
                <Landmark className="h-3 w-3 text-[#d4a359]" />
                <span>Era Alcançada</span>
              </div>
              <div className="text-xs font-bold text-[#f2d399] mt-1.5 truncate">
                {ERA_METADATA[currentEra].name}
              </div>
            </div>

            <div className="rounded-sm border border-[#222c3c] bg-[#0d131d]/80 p-2.5">
              <div className="text-[9px] uppercase tracking-wider text-slate-500 flex items-center gap-1">
                <ShieldAlert className="h-3 w-3 text-sky-400" />
                <span>Dificuldade</span>
              </div>
              <div className="mt-1">
                <span
                  className={`inline-block rounded-sm border px-1.5 py-0.5 text-[10px] font-bold uppercase ${diffCfg.colorClass}`}
                >
                  {diffCfg.name}
                </span>
              </div>
            </div>

            <div className="rounded-sm border border-[#222c3c] bg-[#0d131d]/80 p-2.5">
              <div className="text-[9px] uppercase tracking-wider text-slate-500 flex items-center gap-1">
                <TrendingUp className="h-3 w-3 text-emerald-400" />
                <span>PIB Nacional</span>
              </div>
              <div className="text-base font-bold text-emerald-300 tabular-nums mt-1">
                {gdp.toLocaleString('pt-BR')}
              </div>
            </div>

            <div className="rounded-sm border border-[#222c3c] bg-[#0d131d]/80 p-2.5">
              <div className="text-[9px] uppercase tracking-wider text-slate-500 flex items-center gap-1">
                <Flag className="h-3 w-3 text-rose-400" />
                <span>Rivais Derrotados</span>
              </div>
              <div className="text-base font-bold text-slate-100 tabular-nums mt-1">
                {defeatedFactions} / {totalFactions}
              </div>
            </div>

            <div className="rounded-sm border border-[#222c3c] bg-[#0d131d]/80 p-2.5">
              <div className="text-[9px] uppercase tracking-wider text-slate-500 flex items-center gap-1">
                <Users className="h-3 w-3 text-sky-400" />
                <span>Pop. / Abates</span>
              </div>
              <div className="text-sm font-bold text-slate-100 tabular-nums mt-1 flex items-center gap-2">
                <span>{popCount} hab.</span>
                <span className="text-rose-400 inline-flex items-center gap-0.5">
                  <Swords className="h-3 w-3" />
                  {totalKills}
                </span>
              </div>
            </div>
          </div>

          {/* Action Buttons */}
          {isVictory ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2">
              <button
                type="button"
                onClick={continueAfterVictory}
                className="py-2.5 px-4 rounded-sm border border-emerald-400 bg-emerald-500 hover:bg-emerald-400 text-[#090d14] font-mono text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-2 transition-colors"
              >
                <Rocket className="h-4 w-4 shrink-0" />
                <span>Continuar Construindo (Porto Espacial)</span>
              </button>

              <button
                type="button"
                onClick={() => resetGame(nextDifficulty)}
                className="py-2.5 px-4 rounded-sm border border-[#d4a359] bg-[#d4a359]/18 hover:bg-[#d4a359]/30 text-[#f2d399] font-mono text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-2 transition-colors"
              >
                <Crown className="h-4 w-4 shrink-0 text-[#e8c27d]" />
                <span>Novo Mapa ({DIFFICULTIES[nextDifficulty].name})</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => resetGame()}
                className="py-2.5 px-4 rounded-sm border border-red-400 bg-red-600 hover:bg-red-500 text-slate-950 font-mono text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-2 transition-colors"
              >
                <RotateCcw className="h-4 w-4 shrink-0" />
                <span>Tentar Novamente</span>
              </button>

              <button
                type="button"
                onClick={() => resetGame(lowerDifficulty)}
                className="py-2.5 px-4 rounded-sm border border-[#2b384c] bg-[#0d131d] hover:bg-[#141d2b] hover:border-[#d4a359]/65 text-slate-100 font-mono text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-2 transition-colors"
              >
                <ShieldAlert className="h-4 w-4 shrink-0 text-[#d4a359]" />
                <span>
                  Reduzir Dificuldade ({DIFFICULTIES[lowerDifficulty].name})
                </span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
