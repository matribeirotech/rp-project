import { useMemo, useState } from 'react';
import {
  Anvil,
  Axe,
  Building,
  Building2,
  Castle,
  Coins,
  Cpu,
  Eye,
  EyeOff,
  Factory,
  Fan,
  FlaskConical,
  Gem,
  Hammer,
  Home,
  Landmark,
  Layers,
  Lock,
  Pickaxe,
  Rocket,
  Shield,
  Store,
  Warehouse,
  Wheat,
  X,
  Zap,
} from 'lucide-react';
import { GAME_CONSTANTS, getAllBuildableBuildings } from '../data/buildings';
import { RESOURCES } from '../data/resources';
import { countBuildingType, hasEnoughResources } from '../engine/simulation';
import { useGameStore } from '../store/useGameStore';
import type { BuildingDefinition, BuildingId, ResourceId } from '../types/game';

interface BuildMenuProps {
  isOpen: boolean;
  onClose: () => void;
}

type BuildCategoryId =
  | 'all'
  | 'housing'
  | 'extraction'
  | 'rural'
  | 'industry'
  | 'defense'
  | 'nation';

interface CategorySpec {
  id: BuildCategoryId;
  label: string;
  buildingIds?: readonly BuildingId[];
}

const CATEGORIES: readonly CategorySpec[] = [
  { id: 'all', label: 'Todas' },
  {
    id: 'housing',
    label: 'Habitação',
    buildingIds: ['cabin', 'rural_house', 'apartment', 'skyscraper'],
  },
  {
    id: 'extraction',
    label: 'Extração',
    buildingIds: [
      'lumber_mill',
      'quarry',
      'copper_mine',
      'iron_mine',
      'gold_mine',
      'diamond_mine',
    ],
  },
  {
    id: 'rural',
    label: 'Rural',
    buildingIds: ['farm', 'silo', 'mill', 'market'],
  },
  {
    id: 'industry',
    label: 'Indústria',
    buildingIds: ['power_plant', 'steelworks'],
  },
  {
    id: 'defense',
    label: 'Defesa',
    buildingIds: ['wall', 'watchtower'],
  },
  {
    id: 'nation',
    label: 'Nação',
    buildingIds: ['research_lab', 'spaceport'],
  },
];

const BUILDING_SHORTCUTS: Partial<Record<BuildingId, string>> = {
  cabin: '2',
  lumber_mill: '3',
  quarry: '4',
  rural_house: '5',
  farm: '6',
  silo: '7',
  mill: '8',
  market: '9',
};

const RESOURCE_ABBR: Record<ResourceId, string> = {
  wood: 'Mad.',
  stone: 'Ped.',
  food: 'Alim.',
  copper: 'Cob.',
  iron: 'Fer.',
  steel: 'Aço',
  gold: 'Ouro',
  diamond: 'Diam.',
};

function BuildingIcon({ id, className }: { id: BuildingId; className?: string }) {
  switch (id) {
    case 'town_hall':
      return <Landmark className={className} />;
    case 'cabin':
      return <Home className={className} />;
    case 'wall':
      return <Shield className={className} />;
    case 'watchtower':
      return <Castle className={className} />;
    case 'lumber_mill':
      return <Axe className={className} />;
    case 'quarry':
      return <Pickaxe className={className} />;
    case 'rural_house':
      return <Building className={className} />;
    case 'farm':
      return <Wheat className={className} />;
    case 'silo':
      return <Warehouse className={className} />;
    case 'mill':
      return <Fan className={className} />;
    case 'market':
      return <Store className={className} />;
    case 'research_lab':
      return <FlaskConical className={className} />;
    case 'copper_mine':
      return <Cpu className={className} />;
    case 'iron_mine':
      return <Anvil className={className} />;
    case 'power_plant':
      return <Zap className={className} />;
    case 'steelworks':
      return <Factory className={className} />;
    case 'apartment':
      return <Building2 className={className} />;
    case 'skyscraper':
      return <Layers className={className} />;
    case 'gold_mine':
      return <Coins className={className} />;
    case 'diamond_mine':
      return <Gem className={className} />;
    case 'spaceport':
      return <Rocket className={className} />;
  }
}

function getKeyStatPills(
  b: BuildingDefinition
): { label: string; tone: 'emerald' | 'sky' | 'brass' | 'purple' | 'slate' }[] {
  const pills: {
    label: string;
    tone: 'emerald' | 'sky' | 'brass' | 'purple' | 'slate';
  }[] = [];

  if (b.housingBonus > 0) {
    pills.push({ label: `+${b.housingBonus} Hab.`, tone: 'sky' });
  }
  if (b.energyOutput && b.energyOutput > 0) {
    pills.push({ label: `+${b.energyOutput} MW`, tone: 'sky' });
  }
  if (b.scienceOutput && b.scienceOutput > 0) {
    pills.push({ label: `+${b.scienceOutput.toFixed(1)}/s Pesq.`, tone: 'purple' });
  }

  const prodEntries = Object.entries(b.baseProduction) as [
    ResourceId,
    number | undefined,
  ][];
  for (const [resId, rate] of prodEntries) {
    if (rate && rate > 0) {
      pills.push({
        label: `+${rate.toFixed(1)}/s ${RESOURCE_ABBR[resId]}`,
        tone: 'emerald',
      });
    }
  }

  if (b.id === 'wall') {
    pills.push({ label: 'DEF 7 • Nv.1→3', tone: 'brass' });
  } else if (b.id === 'watchtower') {
    pills.push({ label: `Raio ${GAME_CONSTANTS.WATCHTOWER_RANGE}`, tone: 'brass' });
  } else if (b.id === 'silo') {
    pills.push({ label: 'Bônus Fazendas', tone: 'emerald' });
  } else if (b.id === 'market') {
    pills.push({ label: 'Comércio Interno', tone: 'emerald' });
  }

  if (b.isExtractor) {
    pills.push({
      label: `≤${GAME_CONSTANTS.EXTRACTOR_PROXIMITY_RADIUS} tiles`,
      tone: 'brass',
    });
  }

  if (b.energyConsumption && b.energyConsumption > 0 && pills.length < 3) {
    pills.push({ label: `-${b.energyConsumption} MW`, tone: 'slate' });
  }

  return pills.slice(0, 3);
}

const STAT_TONE_CLASS: Record<
  'emerald' | 'sky' | 'brass' | 'purple' | 'slate',
  string
> = {
  emerald: 'border-emerald-500/35 bg-emerald-950/35 text-emerald-300',
  sky: 'border-sky-500/35 bg-sky-950/35 text-sky-300',
  brass: 'border-[#d4a359]/40 bg-[#d4a359]/12 text-[#e8c27d]',
  purple: 'border-purple-500/40 bg-purple-950/35 text-purple-300',
  slate: 'border-[#2b384c] bg-[#080c12] text-slate-400',
};

export function BuildMenu({ isOpen, onClose }: BuildMenuProps) {
  const currentEra = useGameStore((s) => s.currentEra);
  const activePlanetId = useGameStore((s) => s.activePlanetId);
  const planets = useGameStore((s) => s.planets);
  const activeTool = useGameStore((s) => s.activeTool);
  const setActiveTool = useGameStore((s) => s.setActiveTool);
  const selectTile = useGameStore((s) => s.selectTile);
  const selectUnits = useGameStore((s) => s.selectUnits);
  const selectEnemyStructure = useGameStore((s) => s.selectEnemyStructure);
  const focusCameraOn = useGameStore((s) => s.focusCameraOn);

  const [activeCategory, setActiveCategory] = useState<BuildCategoryId>('all');
  const [showLocked, setShowLocked] = useState(true);

  const allBuildable = useMemo(() => getAllBuildableBuildings(), []);
  const planet = planets[activePlanetId];

  const categoryCounts = useMemo(() => {
    const counts: Record<BuildCategoryId, number> = {
      all: 0,
      housing: 0,
      extraction: 0,
      rural: 0,
      industry: 0,
      defense: 0,
      nation: 0,
    };
    for (const cat of CATEGORIES) {
      const subset = cat.buildingIds
        ? allBuildable.filter((b) => cat.buildingIds?.includes(b.id))
        : allBuildable;
      counts[cat.id] = showLocked
        ? subset.length
        : subset.filter((b) => b.era <= currentEra).length;
    }
    return counts;
  }, [allBuildable, showLocked, currentEra]);

  const visibleBuildings = useMemo(() => {
    const selectedSpec = CATEGORIES.find((c) => c.id === activeCategory);
    const list = selectedSpec?.buildingIds
      ? allBuildable.filter((b) => selectedSpec.buildingIds?.includes(b.id))
      : allBuildable;

    const filtered = showLocked
      ? list
      : list.filter((b) => b.era <= currentEra);

    return [...filtered].sort((a, b) => {
      const aLocked = a.era > currentEra ? 1 : 0;
      const bLocked = b.era > currentEra ? 1 : 0;
      if (aLocked !== bLocked) return aLocked - bLocked;
      return a.era - b.era;
    });
  }, [allBuildable, activeCategory, showLocked, currentEra]);

  if (!isOpen || !planet) {
    return null;
  }

  const hasOrbitalPropulsion =
    planet.nation.unlockedTechs.includes('orbital_propulsion');

  const handleOpenTownHall = () => {
    selectUnits([]);
    selectEnemyStructure(null);
    selectTile(planet.townHallCoord);
    focusCameraOn(planet.townHallCoord.x, planet.townHallCoord.y);
    onClose();
  };

  const handleSelectBuilding = (buildingId: BuildingId) => {
    setActiveTool(buildingId);
    onClose();
  };

  return (
    <section
      className="absolute bottom-[72px] left-1/2 z-30 w-[min(780px,calc(100vw-24px))] max-h-[56vh] hud-panel animate-panel-up rounded-sm flex flex-col overflow-hidden select-none"
      role="dialog"
      aria-label="Menu de Construção"
    >
      {/* Top Header */}
      <div className="px-3.5 py-2.5 border-b border-[#222c3c] bg-[#0d131d]/90 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <div className="h-6 w-6 rounded-sm border border-[#d4a359]/50 bg-[#d4a359]/12 flex items-center justify-center text-[#e8c27d] shrink-0">
            <Hammer className="h-3.5 w-3.5" />
          </div>
          <div className="flex items-baseline gap-2 min-w-0">
            <h2 className="font-mono text-xs font-bold uppercase tracking-[0.16em] text-slate-100 truncate">
              Catálogo de Construção
            </h2>
            <span className="hidden sm:inline font-mono text-[10px] text-[#d4a359]/90 uppercase">
              Era {currentEra} Ativa
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowLocked((prev) => !prev)}
            className={`h-7 px-2.5 rounded-sm border font-mono text-[10px] font-semibold uppercase tracking-wider flex items-center gap-1.5 transition-colors ${
              showLocked
                ? 'border-[#d4a359]/55 bg-[#d4a359]/12 text-[#e8c27d]'
                : 'border-[#222c3c] bg-[#080c12] text-slate-400 hover:text-slate-200'
            }`}
            title="Alternar visibilidade de construções de Eras futuras"
          >
            {showLocked ? (
              <Eye className="h-3 w-3 shrink-0" />
            ) : (
              <EyeOff className="h-3 w-3 shrink-0" />
            )}
            <span>Mostrar bloqueadas</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="h-7 w-7 rounded-sm border border-[#222c3c] bg-[#080c12] hover:border-[#d4a359]/60 hover:text-[#e8c27d] text-slate-400 flex items-center justify-center transition-colors"
            title="Fechar menu [B / Esc]"
            aria-label="Fechar menu de construção"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Category Tabs */}
      <div className="px-3 py-1.5 border-b border-[#1c2535] bg-[#080c12]/85 flex items-center gap-1 overflow-x-auto shrink-0">
        {CATEGORIES.map((cat) => {
          const isActive = activeCategory === cat.id;
          const count = categoryCounts[cat.id];
          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => setActiveCategory(cat.id)}
              className={`h-7 px-2.5 rounded-sm font-mono text-[10px] font-bold uppercase tracking-wider flex items-center gap-1.5 whitespace-nowrap transition-colors border ${
                isActive
                  ? 'border-[#d4a359] bg-[#d4a359]/18 text-[#f2d399]'
                  : 'border-transparent text-slate-400 hover:text-slate-200 hover:bg-[#141d2b]/70'
              }`}
            >
              <span>{cat.label}</span>
              <span
                className={`text-[9px] tabular-nums px-1 rounded-sm ${
                  isActive
                    ? 'bg-[#d4a359]/25 text-[#f2d399]'
                    : 'bg-[#141d2b] text-slate-500'
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Building Cards Grid */}
      <div className="p-3 overflow-y-auto flex-1 min-h-0">
        {visibleBuildings.length === 0 ? (
          <div className="py-8 text-center font-mono text-xs text-slate-500">
            Nenhuma construção desbloqueada nesta categoria ainda. Ative &ldquo;Mostrar bloqueadas&rdquo; para ver Eras futuras.
          </div>
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
            {visibleBuildings.map((building) => {
              const isLockedByEra = currentEra < building.era;
              const isLockedByTech =
                building.id === 'spaceport' && !hasOrbitalPropulsion;
              const shortcut = BUILDING_SHORTCUTS[building.id];
              const statPills = getKeyStatPills(building);
              const costEntries = Object.entries(building.cost) as [
                ResourceId,
                number | undefined,
              ][];

              if (isLockedByEra) {
                return (
                  <div
                    key={building.id}
                    className="rounded-sm border border-[#1d2636] bg-[#080c12]/80 p-2.5 flex flex-col justify-between gap-2 opacity-75 hover:opacity-95 transition-opacity"
                    title={building.shortDesc}
                  >
                    <div className="flex items-start justify-between gap-1.5">
                      <div className="flex items-center gap-2 min-w-0">
                        <div className="h-7 w-7 rounded-sm border border-[#222c3c] bg-[#0d131d] text-slate-500 flex items-center justify-center shrink-0">
                          <Lock className="h-3.5 w-3.5" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-slate-300 truncate">
                            {building.name}
                          </div>
                          <div className="font-mono text-[9px] uppercase tracking-wider text-[#d4a359]/80">
                            Requer Era {building.era}
                          </div>
                        </div>
                      </div>
                      <span className="border border-[#222c3c] bg-[#0d131d] px-1 py-0.5 font-mono text-[9px] font-bold text-slate-500 shrink-0">
                        E{building.era}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[#18202e]">
                      <div className="flex flex-wrap gap-1 min-w-0">
                        {statPills.slice(0, 1).map((p) => (
                          <span
                            key={p.label}
                            className="font-mono text-[9px] text-slate-500 truncate"
                          >
                            {p.label}
                          </span>
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={handleOpenTownHall}
                        className="px-2 py-0.5 rounded-sm border border-[#d4a359]/45 bg-[#d4a359]/12 hover:bg-[#d4a359]/25 font-mono text-[9px] font-bold uppercase tracking-wider text-[#e8c27d] transition-colors shrink-0"
                        title="Abrir Prefeitura para evoluir de Era"
                      >
                        Prefeitura
                      </button>
                    </div>
                  </div>
                );
              }

              const isActive = activeTool === building.id;
              const affordable = hasEnoughResources(planet.resources, building.cost);
              const currentCount = building.maxPerPlanet
                ? countBuildingType(planet, building.id)
                : 0;
              const atLimit =
                building.maxPerPlanet !== undefined &&
                currentCount >= building.maxPerPlanet;

              return (
                <button
                  key={building.id}
                  type="button"
                  onClick={() => handleSelectBuilding(building.id)}
                  title={building.shortDesc}
                  className={`group text-left rounded-sm border p-2.5 flex flex-col justify-between gap-2 transition-all ${
                    isActive
                      ? 'border-[#d4a359] bg-[#d4a359]/14 shadow-[inset_0_0_0_1px_rgba(212,163,89,0.3)]'
                      : isLockedByTech
                        ? 'border-purple-500/40 bg-purple-950/15 hover:border-purple-400/70'
                        : affordable && !atLimit
                          ? 'border-[#222c3c] bg-[#0d131d]/90 hover:border-[#d4a359]/75 hover:bg-[#141d2b]'
                          : 'border-[#1d2636] bg-[#0a0f17]/90 hover:border-[#2f3d52] opacity-85'
                  }`}
                >
                  {/* Card Top Row */}
                  <div className="flex items-start justify-between gap-1.5 w-full">
                    <div className="flex items-center gap-2 min-w-0">
                      <div
                        className={`h-7 w-7 rounded-sm border flex items-center justify-center shrink-0 transition-colors ${
                          isActive
                            ? 'border-[#d4a359]/80 bg-[#090d14]'
                            : 'border-[#2b384c] bg-[#080c12] group-hover:border-[#d4a359]/50'
                        }`}
                        style={{ color: building.accentHex }}
                      >
                        <BuildingIcon id={building.id} className="h-3.5 w-3.5" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-100 truncate leading-tight">
                          {building.name}
                        </div>
                        <div className="flex items-center gap-1 mt-0.5">
                          <span className="font-mono text-[9px] font-semibold uppercase text-slate-500">
                            E{building.era}
                          </span>
                          {building.maxPerPlanet !== undefined && (
                            <span
                              className={`font-mono text-[9px] tabular-nums ${
                                atLimit ? 'text-red-400 font-bold' : 'text-slate-400'
                              }`}
                            >
                              • {currentCount}/{building.maxPerPlanet}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {shortcut && (
                      <kbd className="hud-kbd shrink-0">{shortcut}</kbd>
                    )}
                  </div>

                  {/* Key Stat Pills or Tech Gate */}
                  {isLockedByTech ? (
                    <div className="border border-purple-500/40 bg-purple-950/35 px-1.5 py-0.5 rounded-sm font-mono text-[9px] font-bold uppercase text-purple-300 flex items-center gap-1">
                      <Lock className="h-2.5 w-2.5 shrink-0" />
                      <span className="truncate">Propulsão Espacial [T]</span>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-1">
                      {statPills.map((pill) => (
                        <span
                          key={pill.label}
                          className={`border px-1.5 py-[1px] rounded-sm font-mono text-[9.5px] font-semibold tabular-nums leading-tight ${STAT_TONE_CLASS[pill.tone]}`}
                        >
                          {pill.label}
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Compact Cost Row */}
                  <div className="flex flex-wrap items-center gap-1 pt-1.5 border-t border-[#1c2535] w-full">
                    {costEntries.map(([resId, amount]) => {
                      if (!amount) return null;
                      const enough = planet.resources[resId] >= amount;
                      return (
                        <span
                          key={resId}
                          className={`px-1.5 py-[1px] rounded-sm border font-mono text-[9.5px] font-semibold tabular-nums ${
                            enough
                              ? 'border-[#253145] bg-[#080c12] text-slate-200'
                              : 'border-red-500/50 bg-red-950/40 text-red-300'
                          }`}
                          title={`${amount} ${RESOURCES[resId].name}`}
                        >
                          {amount} {RESOURCE_ABBR[resId]}
                        </span>
                      );
                    })}
                    {!affordable && (
                      <span className="ml-auto font-mono text-[9px] uppercase font-bold text-red-400">
                        Falta
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Compact Footer Hint */}
      <div className="px-3.5 py-2 border-t border-[#1c2535] bg-[#080c12]/90 flex items-center justify-between gap-2 font-mono text-[10px] text-slate-400 shrink-0">
        <span className="truncate">
          Extratores exigem construção aliada a até {GAME_CONSTANTS.EXTRACTOR_PROXIMITY_RADIUS} tiles • Clique direito no mapa cancela
        </span>
        <span className="hidden sm:inline text-slate-500 shrink-0">
          Clique para posicionar
        </span>
      </div>
    </section>
  );
}
