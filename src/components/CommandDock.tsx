import {
  FlaskConical,
  Hammer,
  Landmark,
  MousePointer2,
  ScrollText,
  Star,
  Swords,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { BUILDINGS, TOWN_HALL_UPGRADES } from '../data/buildings';
import { TECH_LIST } from '../data/tech';
import { hasEnoughResources } from '../engine/simulation';
import { useGameStore } from '../store/useGameStore';
import type { BuildingId, ToolMode } from '../types/game';

interface CommandDockProps {
  isBuildMenuOpen: boolean;
  onToggleBuildMenu: () => void;
  onOpenTechModal: () => void;
  isIntelOpen: boolean;
  onToggleIntel: () => void;
  onFocusTownHall: () => void;
}

function isBuildingTool(tool: ToolMode): tool is BuildingId {
  return tool !== 'select' && tool !== 'demolish';
}

export function CommandDock({
  isBuildMenuOpen,
  onToggleBuildMenu,
  onOpenTechModal,
  isIntelOpen,
  onToggleIntel,
  onFocusTownHall,
}: CommandDockProps) {
  const currentEra = useGameStore((s) => s.currentEra);
  const activePlanetId = useGameStore((s) => s.activePlanetId);
  const planets = useGameStore((s) => s.planets);
  const activeTool = useGameStore((s) => s.activeTool);
  const setActiveTool = useGameStore((s) => s.setActiveTool);
  const selectIdleVillagers = useGameStore((s) => s.selectIdleVillagers);
  const selectArmy = useGameStore((s) => s.selectArmy);
  const focusCaptain = useGameStore((s) => s.focusCaptain);

  const planet = planets[activePlanetId];
  if (!planet) {
    return null;
  }

  const { population, nation } = planet;
  const hasIdle = population.idleVillagersCount > 0;
  const hasArmy = population.militaryCount > 0;
  const captain = planet.units.find((u) => u.isCaptain) ?? null;
  const remainingRivals = planet.enemyStructures.length;

  const nextTownHallUpgrade = TOWN_HALL_UPGRADES[planet.townHallLevel];
  const canUpgradeTownHall = nextTownHallUpgrade
    ? hasEnoughResources(planet.resources, nextTownHallUpgrade.cost)
    : false;

  const hasAffordableTech = TECH_LIST.some((tech) => {
    if (nation.unlockedTechs.includes(tech.id)) return false;
    if (currentEra < tech.era) return false;
    if (!tech.prerequisites.every((pid) => nation.unlockedTechs.includes(pid))) {
      return false;
    }
    return (
      nation.sciencePoints >= tech.scienceCost &&
      planet.resources.gold >= tech.goldCost
    );
  });

  const activeBuildingDef = isBuildingTool(activeTool)
    ? BUILDINGS[activeTool]
    : null;
  const isBuildHighlighted = isBuildMenuOpen || activeBuildingDef !== null;

  return (
    <nav
      aria-label="Barra de Comando RTS"
      className="absolute bottom-3 left-1/2 -translate-x-1/2 z-20 max-w-[calc(100vw-436px)] hud-panel rounded-sm px-1.5 py-1.5 flex items-center gap-1 select-none"
    >
      {/* PRIMARY BRASS CTA: Construir [B] */}
      <div className="flex items-center shrink-0">
        <button
          type="button"
          onClick={onToggleBuildMenu}
          title={
            activeBuildingDef
              ? `Construindo: ${activeBuildingDef.name} — Clique para abrir catálogo [B]`
              : 'Abrir Catálogo de Construção [B]'
          }
          className={`h-9 px-2.5 rounded-sm border font-mono text-[11px] font-bold uppercase tracking-wider flex items-center gap-1.5 transition-all whitespace-nowrap ${
            activeBuildingDef ? 'rounded-r-none border-r-0' : ''
          } ${
            isBuildHighlighted
              ? 'border-[#e8c27d] bg-[#d4a359] hover:bg-[#e1b46b] text-[#090d14] shadow-[0_0_16px_rgba(212,163,89,0.35)]'
              : 'border-[#d4a359]/65 bg-[#d4a359]/15 hover:bg-[#d4a359]/25 hover:border-[#e8c27d] text-[#f2d399]'
          }`}
        >
          <Hammer className="h-3.5 w-3.5 shrink-0" />
          <span className="max-w-[104px] truncate">
            {activeBuildingDef ? activeBuildingDef.name : 'Construir'}
          </span>
          {!activeBuildingDef && (
            <kbd
              className={`hidden sm:inline-flex items-center justify-center min-w-[16px] h-4 px-1 rounded-sm font-mono text-[9px] font-bold ${
                isBuildHighlighted
                  ? 'bg-[#090d14]/25 text-[#090d14] border border-[#090d14]/30'
                  : 'bg-[#080c12]/80 text-[#e8c27d] border border-[#d4a359]/45'
              }`}
            >
              B
            </kbd>
          )}
        </button>

        {activeBuildingDef && (
          <button
            type="button"
            onClick={() => setActiveTool('select')}
            title="Cancelar ferramenta de construção [Esc]"
            aria-label="Cancelar construção"
            className="h-9 w-7 rounded-sm rounded-l-none border border-[#e8c27d] bg-[#b88940] hover:bg-red-500 hover:border-red-400 text-[#090d14] flex items-center justify-center transition-colors shrink-0"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      <div className="h-6 w-px bg-[#222c3c] mx-0.5 shrink-0" />

      {/* FERRAMENTAS: Selecionar [1] & Demolir [X] */}
      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          onClick={() => setActiveTool('select')}
          title="Selecionar / Comandar unidades [1]"
          className={`h-9 px-2 rounded-sm border font-mono text-[10px] font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap ${
            activeTool === 'select'
              ? 'border-[#d4a359]/80 bg-[#141d2b] text-[#f2d399]'
              : 'border-transparent bg-transparent hover:border-[#222c3c] hover:bg-[#141d2b]/70 text-slate-400 hover:text-slate-100'
          }`}
        >
          <MousePointer2 className="h-3.5 w-3.5 shrink-0" />
          <span className="hidden 2xl:inline uppercase">Selecionar</span>
          <kbd className="hud-kbd hidden xl:inline-flex">1</kbd>
        </button>

        <button
          type="button"
          onClick={() => setActiveTool('demolish')}
          title="Demolir estruturas (50% reembolso) [X]"
          className={`h-9 px-2 rounded-sm border font-mono text-[10px] font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap ${
            activeTool === 'demolish'
              ? 'border-red-500/80 bg-red-950/60 text-red-200'
              : 'border-transparent bg-transparent hover:border-red-500/40 hover:bg-red-950/25 text-slate-400 hover:text-red-300'
          }`}
        >
          <Trash2 className="h-3.5 w-3.5 shrink-0" />
          <span className="hidden 2xl:inline uppercase">Demolir</span>
          <kbd className="hud-kbd hidden xl:inline-flex">X</kbd>
        </button>
      </div>

      <div className="h-6 w-px bg-[#222c3c] mx-0.5 shrink-0" />

      {/* COMANDO RÁPIDO: Prefeitura [H], Ociosos [I], Exército [E], Capitão [C] */}
      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          onClick={onFocusTownHall}
          title={
            canUpgradeTownHall && nextTownHallUpgrade
              ? `Prefeitura [H] — Evolução para Era ${nextTownHallUpgrade.targetEra} disponível!`
              : 'Focar e abrir Prefeitura [H]'
          }
          className={`relative h-9 px-2 rounded-sm border font-mono text-[10px] font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap ${
            canUpgradeTownHall
              ? 'border-[#d4a359] bg-[#d4a359]/18 hover:bg-[#d4a359]/28 text-[#f2d399]'
              : 'border-[#222c3c] bg-[#0d131d]/80 hover:border-[#d4a359]/60 hover:bg-[#141d2b] text-slate-200'
          }`}
        >
          <Landmark className="h-3.5 w-3.5 text-[#d4a359] shrink-0" />
          <span className="hidden xl:inline uppercase">Prefeitura</span>
          {canUpgradeTownHall && (
            <span
              className="absolute -top-1 -right-1 h-2.5 w-2.5 rounded-full bg-amber-400 ring-2 ring-[#090d14] animate-pulse"
              aria-label="Evolução disponível"
            />
          )}
          <kbd className="hud-kbd hidden 2xl:inline-flex">H</kbd>
        </button>

        <button
          type="button"
          onClick={selectIdleVillagers}
          title={`Selecionar aldeões ociosos (${population.idleVillagersCount}) [I]`}
          className={`h-9 px-2 rounded-sm border font-mono text-[10px] font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap ${
            hasIdle
              ? 'border-amber-500/70 bg-amber-500/15 hover:bg-amber-500/25 text-amber-200'
              : 'border-[#222c3c] bg-[#0d131d]/70 hover:bg-[#141d2b] text-slate-400'
          }`}
        >
          <UserCheck
            className={`h-3.5 w-3.5 shrink-0 ${hasIdle ? 'text-amber-400' : 'text-slate-500'}`}
          />
          <span className="hidden xl:inline uppercase">Ociosos</span>
          <span
            className={`px-1 py-[1px] rounded-sm text-[9px] font-bold tabular-nums leading-none ${
              hasIdle
                ? 'bg-amber-400 text-[#090d14]'
                : 'bg-[#080c12] border border-[#222c3c] text-slate-500'
            }`}
          >
            {population.idleVillagersCount}
          </span>
        </button>

        <button
          type="button"
          onClick={selectArmy}
          title={`Selecionar todo o Exército (${population.militaryCount} tropas) [E]`}
          className={`h-9 px-2 rounded-sm border font-mono text-[10px] font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap ${
            hasArmy
              ? 'border-red-500/60 bg-red-950/40 hover:bg-red-950/65 text-red-200'
              : 'border-[#222c3c] bg-[#0d131d]/70 hover:bg-[#141d2b] text-slate-500'
          }`}
        >
          <Swords
            className={`h-3.5 w-3.5 shrink-0 ${hasArmy ? 'text-red-400' : 'text-slate-600'}`}
          />
          <span className="hidden xl:inline uppercase">Exército</span>
          <span
            className={`px-1 py-[1px] rounded-sm text-[9px] font-bold tabular-nums leading-none ${
              hasArmy
                ? 'bg-red-500 text-[#090d14]'
                : 'bg-[#080c12] border border-[#222c3c] text-slate-500'
            }`}
          >
            {population.militaryCount}
          </span>
        </button>

        <button
          type="button"
          onClick={focusCaptain}
          title={
            captain
              ? `Focar Capitão ${captain.name} [C]`
              : 'Nenhum Capitão nomeado — selecione uma tropa militar para promover [C]'
          }
          className={`h-9 px-2 rounded-sm border font-mono text-[10px] font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap ${
            captain
              ? 'border-yellow-500/65 bg-yellow-950/35 hover:bg-yellow-950/55 text-yellow-200'
              : 'border-[#222c3c] bg-[#0d131d]/70 hover:bg-[#141d2b] text-slate-500'
          }`}
        >
          <Star
            className={`h-3.5 w-3.5 shrink-0 ${
              captain ? 'text-yellow-400 fill-yellow-400' : 'text-slate-600'
            }`}
          />
          <span className="hidden xl:inline uppercase">Capitão</span>
        </button>
      </div>

      <div className="h-6 w-px bg-[#222c3c] mx-0.5 shrink-0" />

      {/* GESTÃO: Tech & Nação [T], Intel & Crônica [L] */}
      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          onClick={onOpenTechModal}
          title={`Gestão Nacional & Árvore Tecnológica [T] — Pesquisa: ${Math.floor(nation.sciencePoints)} (+${nation.sciencePerTick.toFixed(1)}/s) | PIB: ${Math.floor(nation.gdp)}`}
          className={`relative h-9 px-2 rounded-sm border font-mono text-[10px] font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap ${
            hasAffordableTech
              ? 'border-purple-400/85 bg-purple-950/55 hover:bg-purple-900/60 text-purple-100'
              : 'border-purple-500/40 bg-purple-950/25 hover:bg-purple-950/45 text-purple-200'
          }`}
        >
          <FlaskConical className="h-3.5 w-3.5 text-purple-400 shrink-0" />
          <span className="hidden xl:inline uppercase">Tech</span>
          <span className="px-1 py-[1px] rounded-sm bg-[#080c12] border border-purple-500/40 text-[9px] font-bold tabular-nums text-purple-200 leading-none">
            {Math.floor(nation.sciencePoints)}
          </span>
          {hasAffordableTech && (
            <span
              className="absolute -top-1 -right-1 h-2.5 w-2.5 rounded-full bg-purple-400 ring-2 ring-[#090d14] animate-pulse"
              aria-label="Tecnologia disponível"
            />
          )}
        </button>

        <button
          type="button"
          onClick={onToggleIntel}
          title={
            remainingRivals > 0
              ? `Painel de Inteligência, Rivais & Crônica [L] — ${remainingRivals} estruturas rivais restantes`
              : 'Painel de Inteligência & Crônica [L] — Todos os rivais derrotados!'
          }
          className={`h-9 px-2 rounded-sm border font-mono text-[10px] font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap ${
            isIntelOpen
              ? 'border-[#d4a359] bg-[#d4a359]/18 text-[#f2d399]'
              : 'border-[#222c3c] bg-[#0d131d]/80 hover:border-[#d4a359]/60 hover:bg-[#141d2b] text-slate-200'
          }`}
        >
          <ScrollText className="h-3.5 w-3.5 text-[#d4a359] shrink-0" />
          <span className="hidden xl:inline uppercase">Intel</span>
          <span
            className={`px-1 py-[1px] rounded-sm text-[9px] font-bold tabular-nums leading-none ${
              remainingRivals > 0
                ? 'bg-rose-500/90 text-[#090d14]'
                : 'bg-emerald-500/90 text-[#090d14]'
            }`}
          >
            {remainingRivals}
          </span>
        </button>
      </div>
    </nav>
  );
}
