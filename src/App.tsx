import { useCallback, useEffect, useState } from 'react';
import { Hammer, Trash2, X } from 'lucide-react';
import { BuildMenu } from './components/BuildMenu';
import { CommandDock } from './components/CommandDock';
import { GameOverModal } from './components/GameOverModal';
import { InspectorPanel } from './components/InspectorPanel';
import { MapCanvas } from './components/MapCanvas';
import { SaveModal } from './components/SaveModal';
import { SettingsModal } from './components/SettingsModal';
import { TechModal } from './components/TechModal';
import { TopHud } from './components/TopHud';
import { BUILDINGS, GAME_CONSTANTS } from './data/buildings';
import { useGameStore } from './store/useGameStore';
import type { BuildingId, ToolMode } from './types/game';

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    target.isContentEditable
  );
}

function isBuildingTool(tool: ToolMode): tool is BuildingId {
  return tool !== 'select' && tool !== 'demolish';
}

export function App() {
  const currentEra = useGameStore((s) => s.currentEra);
  const speed = useGameStore((s) => s.speed);
  const gameStatus = useGameStore((s) => s.gameStatus);
  const activePlanetId = useGameStore((s) => s.activePlanetId);
  const planets = useGameStore((s) => s.planets);
  const activeTool = useGameStore((s) => s.activeTool);
  const selectedTile = useGameStore((s) => s.selectedTile);
  const selectedUnitIds = useGameStore((s) => s.selectedUnitIds);
  const selectedEnemyStructureId = useGameStore((s) => s.selectedEnemyStructureId);
  const lastActionMessage = useGameStore((s) => s.lastActionMessage);
  const stepSubTick = useGameStore((s) => s.stepSubTick);
  const setSpeed = useGameStore((s) => s.setSpeed);
  const setActiveTool = useGameStore((s) => s.setActiveTool);
  const selectTile = useGameStore((s) => s.selectTile);
  const selectUnits = useGameStore((s) => s.selectUnits);
  const selectEnemyStructure = useGameStore((s) => s.selectEnemyStructure);
  const selectIdleVillagers = useGameStore((s) => s.selectIdleVillagers);
  const selectArmy = useGameStore((s) => s.selectArmy);
  const focusCaptain = useGameStore((s) => s.focusCaptain);
  const focusCameraOn = useGameStore((s) => s.focusCameraOn);

  const [isSaveModalOpen, setIsSaveModalOpen] = useState(false);
  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false);
  const [isTechModalOpen, setIsTechModalOpen] = useState(false);
  const [isBuildMenuOpen, setIsBuildMenuOpen] = useState(false);
  const [isIntelOpen, setIsIntelOpen] = useState(false);
  const [visibleToast, setVisibleToast] = useState<string | null>(null);

  const planet = planets[activePlanetId];

  const hasSelection =
    selectedUnitIds.length > 0 ||
    selectedTile !== null ||
    selectedEnemyStructureId !== null;

  // Auto-close Intel drawer when player explicitly selects an entity/tile on map
  useEffect(() => {
    if (hasSelection && isIntelOpen) {
      setIsIntelOpen(false);
    }
  }, [hasSelection, isIntelOpen]);

  // Transient toast for lastActionMessage (replaces permanent bottom footer bar)
  useEffect(() => {
    if (!lastActionMessage) return;
    setVisibleToast(lastActionMessage);
    const timer = window.setTimeout(() => {
      setVisibleToast(null);
    }, 3600);
    return () => window.clearTimeout(timer);
  }, [lastActionMessage]);

  const handleToggleIntel = useCallback(() => {
    if (isIntelOpen) {
      setIsIntelOpen(false);
    } else {
      selectUnits([]);
      selectTile(null);
      selectEnemyStructure(null);
      setIsIntelOpen(true);
    }
  }, [isIntelOpen, selectUnits, selectTile, selectEnemyStructure]);

  const handleFocusTownHall = useCallback(() => {
    if (!planet) return;
    setIsIntelOpen(false);
    setIsBuildMenuOpen(false);
    selectUnits([]);
    selectEnemyStructure(null);
    selectTile(planet.townHallCoord);
    focusCameraOn(planet.townHallCoord.x, planet.townHallCoord.y);
  }, [planet, selectUnits, selectEnemyStructure, selectTile, focusCameraOn]);

  // Deterministic RTS sub-tick simulation loop (5Hz at 1x -> 1 economic tick per second)
  useEffect(() => {
    if (speed === 0 || gameStatus !== 'playing') {
      return;
    }
    const intervalMs = Math.round(
      1000 / (GAME_CONSTANTS.SUBTICKS_PER_TICK * speed)
    );
    const intervalId = window.setInterval(() => {
      stepSubTick();
    }, intervalMs);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [speed, gameStatus, stepSubTick]);

  // Global keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (isSaveModalOpen || isSettingsModalOpen || isTechModalOpen) {
          event.preventDefault();
          setIsSaveModalOpen(false);
          setIsSettingsModalOpen(false);
          setIsTechModalOpen(false);
          return;
        }
        if (isBuildMenuOpen) {
          event.preventDefault();
          setIsBuildMenuOpen(false);
          return;
        }
        if (isIntelOpen) {
          event.preventDefault();
          setIsIntelOpen(false);
          return;
        }
        if (activeTool !== 'select') {
          event.preventDefault();
          setActiveTool('select');
          return;
        }
        if (
          selectedUnitIds.length > 0 ||
          selectedTile !== null ||
          selectedEnemyStructureId !== null
        ) {
          event.preventDefault();
          selectUnits([]);
          selectTile(null);
          selectEnemyStructure(null);
        }
        return;
      }

      if (isEditableElement(event.target)) {
        return;
      }

      if (event.ctrlKey || event.metaKey || event.altKey) {
        return;
      }

      // Allow T to toggle TechModal cleanly (even when TechModal is open)
      if (
        (event.key === 't' || event.key === 'T') &&
        !isSaveModalOpen &&
        !isSettingsModalOpen &&
        gameStatus === 'playing'
      ) {
        event.preventDefault();
        setIsTechModalOpen((prev) => !prev);
        return;
      }

      if (
        isSaveModalOpen ||
        isSettingsModalOpen ||
        isTechModalOpen ||
        gameStatus !== 'playing'
      ) {
        return;
      }

      if (event.code === 'Space') {
        event.preventDefault();
        if (!event.repeat) {
          setSpeed(speed === 0 ? 1 : 0);
        }
        return;
      }

      switch (event.key) {
        case 'b':
        case 'B':
          event.preventDefault();
          setIsBuildMenuOpen((prev) => !prev);
          break;
        case 'l':
        case 'L':
          event.preventDefault();
          handleToggleIntel();
          break;
        case '1':
          setIsBuildMenuOpen(false);
          setActiveTool('select');
          break;
        case '2':
          setIsBuildMenuOpen(false);
          setActiveTool('cabin');
          break;
        case '3':
          setIsBuildMenuOpen(false);
          setActiveTool('lumber_mill');
          break;
        case '4':
          setIsBuildMenuOpen(false);
          setActiveTool('quarry');
          break;
        case '5':
          if (currentEra >= 2) {
            setIsBuildMenuOpen(false);
            setActiveTool('rural_house');
          }
          break;
        case '6':
          if (currentEra >= 2) {
            setIsBuildMenuOpen(false);
            setActiveTool('farm');
          }
          break;
        case '7':
          if (currentEra >= 2) {
            setIsBuildMenuOpen(false);
            setActiveTool('silo');
          }
          break;
        case '8':
          if (currentEra >= 2) {
            setIsBuildMenuOpen(false);
            setActiveTool('mill');
          }
          break;
        case '9':
          if (currentEra >= 2) {
            setIsBuildMenuOpen(false);
            setActiveTool('market');
          }
          break;
        case 'x':
        case 'X':
          setIsBuildMenuOpen(false);
          setActiveTool('demolish');
          break;
        case 'i':
        case 'I':
          setIsIntelOpen(false);
          selectIdleVillagers();
          break;
        case 'e':
        case 'E':
          setIsIntelOpen(false);
          selectArmy();
          break;
        case 'c':
        case 'C':
          setIsIntelOpen(false);
          focusCaptain();
          break;
        case 'h':
        case 'H':
          handleFocusTownHall();
          break;
        default:
          break;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [
    isSaveModalOpen,
    isSettingsModalOpen,
    isTechModalOpen,
    isBuildMenuOpen,
    isIntelOpen,
    gameStatus,
    activeTool,
    selectedTile,
    selectedUnitIds,
    selectedEnemyStructureId,
    speed,
    currentEra,
    setSpeed,
    setActiveTool,
    selectTile,
    selectUnits,
    selectEnemyStructure,
    selectIdleVillagers,
    selectArmy,
    focusCaptain,
    handleToggleIntel,
    handleFocusTownHall,
  ]);

  const activeBuildingDef = isBuildingTool(activeTool)
    ? BUILDINGS[activeTool]
    : null;
  const showActiveToolBanner = activeTool !== 'select';
  const isInspectorVisible = hasSelection || isIntelOpen;

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden bg-[#070b11] text-slate-100">
      <TopHud
        onOpenSaveModal={() => setIsSaveModalOpen(true)}
        onOpenSettingsModal={() => setIsSettingsModalOpen(true)}
        onOpenTechModal={() => setIsTechModalOpen(true)}
      />

      {/* Full-bleed 100% map viewport with floating tactical HUD overlays */}
      <main className="flex-1 relative min-h-0 overflow-hidden">
        <MapCanvas />

        {/* Active Tool Floating Banner (top-center, only when placing or demolishing) */}
        {showActiveToolBanner && (
          <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20 animate-panel-fade select-none">
            <div
              className={`hud-panel rounded-sm px-3 py-1.5 flex items-center gap-2.5 border ${
                activeTool === 'demolish'
                  ? 'border-red-500/70'
                  : 'border-[#d4a359]/80'
              }`}
            >
              <div className="flex items-center gap-1.5 font-mono text-[11px] font-bold uppercase tracking-wider whitespace-nowrap">
                {activeTool === 'demolish' ? (
                  <>
                    <Trash2 className="h-3.5 w-3.5 text-red-400 shrink-0" />
                    <span className="text-red-200">Modo Demolir</span>
                  </>
                ) : (
                  <>
                    <Hammer className="h-3.5 w-3.5 text-[#d4a359] shrink-0" />
                    <span className="text-[#f2d399]">
                      Construir: {activeBuildingDef?.name}
                    </span>
                  </>
                )}
              </div>

              <div className="h-4 w-px bg-[#222c3c]" />

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setIsBuildMenuOpen(true)}
                  className="h-6 px-2 rounded-sm border border-[#d4a359]/50 bg-[#d4a359]/12 hover:bg-[#d4a359]/25 font-mono text-[10px] font-bold uppercase tracking-wider text-[#e8c27d] flex items-center gap-1 transition-colors"
                  title="Trocar construção no catálogo [B]"
                >
                  <span>Trocar</span>
                  <kbd className="hud-kbd">B</kbd>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTool('select')}
                  className="h-6 px-2 rounded-sm border border-[#2b384c] bg-[#080c12] hover:border-red-500/60 hover:text-red-300 font-mono text-[10px] font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1 transition-colors"
                  title="Cancelar ferramenta [Esc / Botão Direito]"
                >
                  <X className="h-3 w-3" />
                  <span>Cancelar</span>
                  <kbd className="hud-kbd">Esc</kbd>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Subtle Transient Action Toast (auto-fades; never collides with BuildMenu or Inspector) */}
        {visibleToast && !isBuildMenuOpen && (
          <div
            className="pointer-events-none absolute bottom-[68px] left-1/2 -translate-x-1/2 z-20 max-w-[min(520px,calc(100vw-32px))] animate-panel-fade select-none"
            role="status"
            aria-live="polite"
          >
            <div className="hud-panel rounded-sm px-3 py-1.5 flex items-center gap-2 font-mono text-[11px] text-slate-200">
              <span
                className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                  speed === 0 || gameStatus !== 'playing'
                    ? 'bg-red-400'
                    : 'bg-emerald-400'
                }`}
              />
              <span className="truncate">{visibleToast}</span>
            </div>
          </div>
        )}

        {visibleToast && isBuildMenuOpen && !isInspectorVisible && (
          <div
            className="pointer-events-none absolute top-3 right-3 z-20 max-w-[320px] animate-panel-fade select-none"
            role="status"
            aria-live="polite"
          >
            <div className="hud-panel rounded-sm px-3 py-1.5 flex items-center gap-2 font-mono text-[11px] text-slate-200">
              <span className="h-1.5 w-1.5 rounded-full bg-[#d4a359] shrink-0" />
              <span className="truncate">{visibleToast}</span>
            </div>
          </div>
        )}

        {/* Unified Floating Construction Menu */}
        <BuildMenu
          isOpen={isBuildMenuOpen}
          onClose={() => setIsBuildMenuOpen(false)}
        />

        {/* Centered Bottom Floating RTS Command Dock */}
        <CommandDock
          isBuildMenuOpen={isBuildMenuOpen}
          onToggleBuildMenu={() => setIsBuildMenuOpen((prev) => !prev)}
          onOpenTechModal={() => setIsTechModalOpen(true)}
          isIntelOpen={isIntelOpen}
          onToggleIntel={handleToggleIntel}
          onFocusTownHall={handleFocusTownHall}
        />

        {/* Floating Contextual Right Drawer (returns null when nothing selected & Intel closed!) */}
        <InspectorPanel
          onOpenTechModal={() => setIsTechModalOpen(true)}
          intelDrawerOpen={isIntelOpen}
          onCloseIntelDrawer={() => setIsIntelOpen(false)}
        />
      </main>

      <SaveModal
        isOpen={isSaveModalOpen}
        onClose={() => setIsSaveModalOpen(false)}
      />

      <SettingsModal
        isOpen={isSettingsModalOpen}
        onClose={() => setIsSettingsModalOpen(false)}
      />

      <TechModal
        isOpen={isTechModalOpen}
        onClose={() => setIsTechModalOpen(false)}
      />

      <GameOverModal />
    </div>
  );
}
