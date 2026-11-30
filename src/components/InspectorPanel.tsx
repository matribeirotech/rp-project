import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Anvil,
  ArrowRightLeft,
  ArrowUpCircle,
  Axe,
  Building,
  Building2,
  Castle,
  Check,
  CheckSquare,
  Coins,
  Cpu,
  Crosshair,
  Crown,
  Factory,
  Fan,
  Flag,
  Flame,
  FlaskConical,
  Gauge,
  Gem,
  Hammer,
  Heart,
  Home,
  Keyboard,
  Landmark,
  Layers,
  Lock,
  MapPin,
  Package,
  Pencil,
  Pickaxe,
  Rocket,
  ScrollText,
  Shield,
  Skull,
  Square,
  Star,
  Store,
  Sword,
  Swords,
  Trash2,
  User,
  UserPlus,
  Users,
  Warehouse,
  Wheat,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import {
  BUILDINGS,
  GAME_CONSTANTS,
  getBuildableBuildingsForEra,
  TERRAIN_METADATA,
  TOWN_HALL_UPGRADES,
  WALL_LEVELS,
} from '../data/buildings';
import { ERA_METADATA, RESOURCES } from '../data/resources';
import { UNIT_LIST, UNITS } from '../data/units';
import {
  canPlaceBuilding,
  countBuildingType,
  getBuildingRefund,
  getBuildingRepairCost,
  getMarketTradeOutput,
  getProjectedBuildingProduction,
  hasEnoughResources,
} from '../engine/simulation';
import { getEffectiveUnitStats } from '../engine/unitsSimulation';
import { useGameStore } from '../store/useGameStore';
import type {
  BuildingId,
  ChronicleEvent,
  CitizenUnit,
  EnemyStructure,
  LifeStage,
  ResourceId,
  UnitRole,
} from '../types/game';

interface InspectorPanelProps {
  onOpenTechModal: () => void;
  intelDrawerOpen: boolean;
  onCloseIntelDrawer: () => void;
}

type TradeResourceId =
  | 'wood'
  | 'stone'
  | 'food'
  | 'copper'
  | 'iron'
  | 'steel'
  | 'gold'
  | 'diamond';

const DRAWER_CLASS =
  'absolute top-3 right-3 bottom-16 w-[336px] max-w-[calc(100vw-24px)] z-20 hud-panel animate-panel-right rounded-sm flex flex-col overflow-hidden select-none';

const BASIC_TRADE_RESOURCES: readonly TradeResourceId[] = ['wood', 'stone', 'food'];
const ERA3_TRADE_RESOURCES: readonly TradeResourceId[] = [
  'wood',
  'stone',
  'food',
  'copper',
  'iron',
  'steel',
];
const ALL_TRADE_RESOURCES: readonly TradeResourceId[] = [
  'wood',
  'stone',
  'food',
  'copper',
  'iron',
  'steel',
  'gold',
  'diamond',
];

const LIFE_STAGE_META: Record<LifeStage, { label: string; badgeClass: string }> = {
  child: {
    label: 'Criança',
    badgeClass: 'border-sky-500/40 bg-sky-950/40 text-sky-300',
  },
  adult: {
    label: 'Adulto',
    badgeClass: 'border-emerald-500/40 bg-emerald-950/40 text-emerald-300',
  },
  elder: {
    label: 'Idoso',
    badgeClass: 'border-slate-500/40 bg-slate-800/60 text-slate-300',
  },
};

const ROLE_PLURAL: Record<UnitRole, { singular: string; plural: string }> = {
  villager: { singular: 'Aldeão', plural: 'Aldeões' },
  militia: { singular: 'Milícia', plural: 'Milícias' },
  soldier: { singular: 'Soldado', plural: 'Soldados' },
  cavalry: { singular: 'Cavalaria', plural: 'Cavalarias' },
  heavy_infantry: { singular: 'Infantaria de Aço', plural: 'Infantarias de Aço' },
  heavy_cavalry: { singular: 'Cavalaria Blindada', plural: 'Cavalarias Blindadas' },
};

const ENEMY_STRUCTURE_KIND_LABEL: Record<EnemyStructure['kind'], string> = {
  raider_camp: 'Acampamento Saqueador',
  outpost: 'Posto Avançado',
  citadel: 'Cidadela Rival',
};

const CHRONICLE_BADGE_META: Record<
  ChronicleEvent['kind'],
  { symbol: string; label: string; badgeClass: string }
> = {
  combat: {
    symbol: '⚔',
    label: 'Combate',
    badgeClass: 'border-red-500/55 bg-red-950/50 text-red-300',
  },
  captain: {
    symbol: '★',
    label: 'Capitão',
    badgeClass: 'border-yellow-500/55 bg-yellow-950/50 text-yellow-300',
  },
  era: {
    symbol: '▲',
    label: 'Era',
    badgeClass: 'border-[#d4a359]/60 bg-[#d4a359]/18 text-[#f2d399]',
  },
  marriage: {
    symbol: '♥',
    label: 'Casamento',
    badgeClass: 'border-pink-500/40 bg-pink-950/40 text-pink-300',
  },
  birth: {
    symbol: '+',
    label: 'Nascimento',
    badgeClass: 'border-sky-500/40 bg-sky-950/40 text-sky-300',
  },
  death: {
    symbol: '†',
    label: 'Falecimento',
    badgeClass: 'border-slate-600/60 bg-slate-900 text-slate-400',
  },
  recruit: {
    symbol: '◈',
    label: 'Recruta',
    badgeClass: 'border-rose-500/40 bg-rose-950/40 text-rose-300',
  },
  depleted: {
    symbol: '!',
    label: 'Esgotado',
    badgeClass: 'border-orange-500/50 bg-orange-950/40 text-orange-300',
  },
  trade: {
    symbol: '⇄',
    label: 'Comércio',
    badgeClass: 'border-emerald-500/40 bg-emerald-950/40 text-emerald-300',
  },
  tech: {
    symbol: '⚗',
    label: 'Tecnologia',
    badgeClass: 'border-purple-500/55 bg-purple-950/50 text-purple-300',
  },
  expansion: {
    symbol: '⚑',
    label: 'Expansão Rival',
    badgeClass: 'border-rose-500/55 bg-rose-950/50 text-rose-300',
  },
  info: {
    symbol: '•',
    label: 'Nação',
    badgeClass: 'border-[#2b384c] bg-[#0d131d] text-slate-300',
  },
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

function UnitRoleIcon({ role, className }: { role: UnitRole; className?: string }) {
  switch (role) {
    case 'villager':
      return <User className={className} />;
    case 'militia':
      return <Shield className={className} />;
    case 'soldier':
      return <Sword className={className} />;
    case 'cavalry':
      return <Swords className={className} />;
    case 'heavy_infantry':
      return <Anvil className={className} />;
    case 'heavy_cavalry':
      return <Crown className={className} />;
  }
}

/** Minimalist procedural SVG portrait built purely from CitizenAppearance & role. */
function MinimalAvatar({ unit, size = 44 }: { unit: CitizenUnit; size?: number }) {
  const { skinTone, hairColor, hairStyle, tunicColor, accentColor } = unit.appearance;
  const isMilitary = UNITS[unit.role].category === 'military';
  const isHeavy = unit.role === 'heavy_infantry' || unit.role === 'heavy_cavalry';

  return (
    <div
      className={`relative flex items-center justify-center shrink-0 rounded-sm border bg-[#070b11] overflow-hidden ${
        unit.isCaptain
          ? 'border-[#e8c27d] shadow-[0_0_10px_rgba(212,163,89,0.4)]'
          : 'border-[#2b384c]'
      }`}
      style={{ width: size, height: size }}
    >
      <svg
        viewBox="0 0 40 40"
        width={size}
        height={size}
        aria-hidden="true"
        className="block"
      >
        <rect width="40" height="40" fill={unit.isCaptain ? '#1a150b' : '#0a0f18'} />

        {hairStyle === 'long' && (
          <path
            d="M11 16 C11 9, 29 9, 29 16 L30 30 L10 30 Z"
            fill={hairColor}
          />
        )}
        {hairStyle === 'bob' && (
          <path
            d="M11.5 16 C11.5 9.5, 28.5 9.5, 28.5 16 L29 24.5 L11 24.5 Z"
            fill={hairColor}
          />
        )}
        {hairStyle === 'ponytail' && (
          <path
            d="M26 14 C31 14, 34 19, 32.5 26 C30 24, 28.5 21, 27 18 Z"
            fill={hairColor}
          />
        )}
        {hairStyle === 'bun' && <circle cx="20" cy="7.5" r="3.6" fill={hairColor} />}

        <path d="M8 40 L11 28 L29 28 L32 40 Z" fill={tunicColor} />
        <path d="M16 28 L20 34 L24 28 Z" fill={accentColor} />

        {isMilitary && (
          <>
            <rect
              x="9"
              y="27"
              width="6"
              height="4"
              fill={isHeavy ? '#38bdf8' : '#71717a'}
            />
            <rect
              x="25"
              y="27"
              width="6"
              height="4"
              fill={isHeavy ? '#38bdf8' : '#71717a'}
            />
          </>
        )}

        <rect x="17.5" y="23.5" width="5" height="4.5" fill={skinTone} />
        <circle cx="20" cy="17.5" r="7.2" fill={skinTone} />

        {hairStyle === 'short' && (
          <path
            d="M12.6 16.5 C12.6 10.5, 27.4 10.5, 27.4 16.5 C25 13.5, 15 13.5, 12.6 16.5 Z"
            fill={hairColor}
          />
        )}
        {hairStyle === 'spiky' && (
          <path
            d="M12.5 16 L14 10.5 L17.5 13 L20 9 L22.5 13 L26 10.5 L27.5 16 C24.5 13.8, 15.5 13.8, 12.5 16 Z"
            fill={hairColor}
          />
        )}
        {hairStyle === 'beard' && (
          <>
            <path
              d="M12.8 16 C12.8 10.6, 27.2 10.6, 27.2 16 C24.5 13.5, 15.5 13.5, 12.8 16 Z"
              fill={hairColor}
            />
            <path
              d="M13.5 19.5 C14 25, 26 25, 26.5 19.5 C24 22.5, 16 22.5, 13.5 19.5 Z"
              fill={hairColor}
            />
          </>
        )}
        {hairStyle === 'balding' && (
          <>
            <path d="M12.5 16 C12.5 13.5, 14.2 12.5, 15 14 L14 17 Z" fill={hairColor} />
            <path d="M27.5 16 C27.5 13.5, 25.8 12.5, 25 14 L26 17 Z" fill={hairColor} />
          </>
        )}
        {(hairStyle === 'long' ||
          hairStyle === 'bun' ||
          hairStyle === 'ponytail' ||
          hairStyle === 'bob') && (
          <path
            d="M12.6 16.5 C12.6 10.2, 27.4 10.2, 27.4 16.5 C24.5 13.5, 19.5 13, 12.6 16.5 Z"
            fill={hairColor}
          />
        )}

        <rect x="16.4" y="16.8" width="1.7" height="1.7" fill="#090d14" />
        <rect x="21.9" y="16.8" width="1.7" height="1.7" fill="#090d14" />

        {unit.isCaptain && (
          <path
            d="M14 10 L15.5 5.5 L18.5 8 L20 4.5 L21.5 8 L24.5 5.5 L26 10 Z"
            fill="#e8c27d"
            stroke="#78501c"
            strokeWidth="0.6"
          />
        )}
      </svg>

      {unit.isCaptain && (
        <span
          className="absolute bottom-0 right-0 bg-[#d4a359] text-[#090d14] font-mono text-[8px] font-black leading-none px-0.5 py-[1px]"
          title="Capitão"
        >
          ★
        </span>
      )}
    </div>
  );
}

function getUnitTaskLabel(unit: CitizenUnit): string {
  switch (unit.task) {
    case 'idle':
      return 'Ocioso';
    case 'moving':
      return 'Caminhando';
    case 'gathering':
      if (unit.preferredResourceType === 'wood') return 'Coletando Madeira';
      if (unit.preferredResourceType === 'stone') return 'Coletando Pedra';
      if (unit.preferredResourceType === 'food') return 'Colhendo Alimento';
      if (unit.preferredResourceType === 'copper') return 'Minerando Cobre';
      if (unit.preferredResourceType === 'iron') return 'Minerando Ferro';
      if (unit.preferredResourceType === 'gold') return 'Minerando Ouro';
      if (unit.preferredResourceType === 'diamond') return 'Escavando Diamante';
      return 'Coletando Recurso';
    case 'farming':
      return 'Colhendo Fazenda';
    case 'returning':
      return 'Entregando carga';
    case 'attacking':
      return 'Em Combate';
    case 'fleeing':
      return 'Recuando de Inimigo!';
  }
}

function getHpBarClass(pct: number): string {
  if (pct > 60) return 'bg-emerald-500';
  if (pct > 30) return 'bg-amber-500';
  return 'bg-red-500';
}

export function InspectorPanel({
  onOpenTechModal,
  intelDrawerOpen,
  onCloseIntelDrawer,
}: InspectorPanelProps) {
  const currentEra = useGameStore((s) => s.currentEra);
  const activePlanetId = useGameStore((s) => s.activePlanetId);
  const planets = useGameStore((s) => s.planets);
  const selectedTile = useGameStore((s) => s.selectedTile);
  const selectedUnitIds = useGameStore((s) => s.selectedUnitIds);
  const selectedEnemyStructureId = useGameStore((s) => s.selectedEnemyStructureId);
  const selectTile = useGameStore((s) => s.selectTile);
  const selectUnits = useGameStore((s) => s.selectUnits);
  const selectEnemyStructure = useGameStore((s) => s.selectEnemyStructure);
  const focusCameraOn = useGameStore((s) => s.focusCameraOn);
  const attackStructureWithArmy = useGameStore((s) => s.attackStructureWithArmy);
  const manualGatherAt = useGameStore((s) => s.manualGatherAt);
  const placeBuilding = useGameStore((s) => s.placeBuilding);
  const demolishAt = useGameStore((s) => s.demolishAt);
  const upgradeWallAt = useGameStore((s) => s.upgradeWallAt);
  const upgradeAllWalls = useGameStore((s) => s.upgradeAllWalls);
  const repairBuildingAt = useGameStore((s) => s.repairBuildingAt);
  const upgradeTownHall = useGameStore((s) => s.upgradeTownHall);
  const recruitUnit = useGameStore((s) => s.recruitUnit);
  const promoteCaptain = useGameStore((s) => s.promoteCaptain);
  const renameUnit = useGameStore((s) => s.renameUnit);
  const tradeResources = useGameStore((s) => s.tradeResources);

  const [tradeAmount, setTradeAmount] = useState<10 | 25>(10);
  const [tradeFrom, setTradeFrom] = useState<TradeResourceId>('wood');
  const [tradeTo, setTradeTo] = useState<TradeResourceId>('stone');
  const [editingUnitId, setEditingUnitId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');

  const planet = planets[activePlanetId];

  const unitsById = useMemo(() => {
    const map = new Map<string, CitizenUnit>();
    if (!planet) return map;
    for (const u of planet.units) {
      map.set(u.id, u);
    }
    return map;
  }, [planet]);

  const selectedUnits = useMemo(() => {
    const list: CitizenUnit[] = [];
    for (const id of selectedUnitIds) {
      const unit = unitsById.get(id);
      if (unit) {
        list.push(unit);
      }
    }
    return list;
  }, [selectedUnitIds, unitsById]);

  const buildingCounts = useMemo(() => {
    const counts: Record<BuildingId, number> = {
      town_hall: 0,
      cabin: 0,
      wall: 0,
      watchtower: 0,
      lumber_mill: 0,
      quarry: 0,
      rural_house: 0,
      farm: 0,
      silo: 0,
      mill: 0,
      market: 0,
      research_lab: 0,
      copper_mine: 0,
      iron_mine: 0,
      power_plant: 0,
      steelworks: 0,
      apartment: 0,
      skyscraper: 0,
      gold_mine: 0,
      diamond_mine: 0,
      spaceport: 0,
    };
    if (!planet) return counts;
    for (const row of planet.tiles) {
      for (const tile of row) {
        if (tile.building) {
          counts[tile.building.type] += 1;
        }
      }
    }
    return counts;
  }, [planet]);

  const milestones = useMemo(() => {
    if (!planet) return [];
    let hasDefense = false;
    let hasUpgradedWall = false;
    for (const row of planet.tiles) {
      for (const t of row) {
        if (!t.building) continue;
        if (t.building.type === 'wall' || t.building.type === 'watchtower') {
          hasDefense = true;
        }
        if (t.building.type === 'wall' && t.building.level >= 2) {
          hasUpgradedWall = true;
        }
      }
    }

    const hasResearchedTech = planet.nation.unlockedTechs.length >= 1;
    const reachedEra4 = currentEra >= 4 || planet.townHallLevel >= 4;
    const hasPreciousExtraction =
      reachedEra4 &&
      (countBuildingType(planet, 'gold_mine') > 0 ||
        countBuildingType(planet, 'diamond_mine') > 0 ||
        planet.resources.diamond > 0 ||
        planet.productionRates.gold > planet.nation.taxGoldPerTick + 0.05);

    const allRivalsDefeated =
      planet.factions.length > 0 && planet.factions.every((f) => f.defeated);
    const hasSpaceportOrVictory =
      planet.nation.hasSpaceport ||
      countBuildingType(planet, 'spaceport') >= 1 ||
      allRivalsDefeated;

    return [
      {
        id: 'm1',
        label: 'Construir Muros ou Torre e evoluir um Muro (Nv. 2+)',
        done: hasDefense && hasUpgradedWall,
      },
      {
        id: 'm2',
        label: 'Pesquisar tecnologia na Árvore Tecnológica [T]',
        done: hasResearchedTech,
      },
      {
        id: 'm3',
        label: 'Alcançar Era 4 — Nação e extrair Ouro ou Diamante',
        done: hasPreciousExtraction,
      },
      {
        id: 'm4',
        label: 'Construir Porto Espacial ou derrotar todos os rivais',
        done: hasSpaceportOrVictory,
      },
    ];
  }, [planet, currentEra]);

  if (!planet) {
    return null;
  }

  const selectedEnemyStruct = selectedEnemyStructureId
    ? (planet.enemyStructures.find((s) => s.id === selectedEnemyStructureId) ?? null)
    : null;

  const tile = selectedTile
    ? (planet.tiles[selectedTile.y]?.[selectedTile.x] ?? null)
    : null;

  // CRITICAL UX WIN: Zero screen space wasted when nothing is selected and Intel drawer is closed!
  if (
    selectedUnits.length === 0 &&
    selectedEnemyStruct === null &&
    tile === null &&
    !intelDrawerOpen
  ) {
    return null;
  }

  // =========================================================================
  // VIEW A — Unidade(s) Selecionada(s)
  // =========================================================================
  if (selectedUnits.length > 0) {
    if (selectedUnits.length === 1) {
      const unit = selectedUnits[0];
      if (!unit) return null;

      const unitDef = UNITS[unit.role];
      const isMilitary = unitDef.category === 'military';
      const effectiveStats = getEffectiveUnitStats(
        unit,
        planet.units,
        planet.nation.unlockedTechs
      );
      const stageMeta = LIFE_STAGE_META[unit.lifeStage];
      const hpPct = Math.max(
        0,
        Math.min(100, Math.round((unit.hp / Math.max(1, unit.maxHp)) * 100))
      );
      const agePct = Math.max(
        0,
        Math.min(100, Math.round((unit.age / Math.max(1, unit.maxAge)) * 100))
      );
      const spouse = unit.spouseId ? (unitsById.get(unit.spouseId) ?? null) : null;
      const livingChildren = unit.childrenIds
        .map((cid) => unitsById.get(cid))
        .filter((c): c is CitizenUnit => c !== undefined);
      const livingParents = unit.parentIds
        ? unit.parentIds
            .map((pid) => unitsById.get(pid))
            .filter((p): p is CitizenUnit => p !== undefined)
        : [];
      const carryPct =
        unitDef.carryCapacity > 0
          ? Math.max(
              0,
              Math.min(100, Math.round((unit.carryingAmount / unitDef.carryCapacity) * 100))
            )
          : 0;

      const isEditingThisUnit = editingUnitId === unit.id;

      const handleStartEdit = () => {
        setEditingUnitId(unit.id);
        setDraftName(unit.name);
      };

      const handleSaveName = () => {
        const cleaned = draftName.trim();
        if (cleaned.length > 0) {
          renameUnit(unit.id, cleaned);
        }
        setEditingUnitId(null);
      };

      return (
        <aside className={DRAWER_CLASS}>
          {/* Header */}
          <div
            className={`p-3.5 border-b border-[#222c3c] space-y-2.5 shrink-0 ${
              unit.isCaptain ? 'bg-[#d4a359]/10' : 'bg-[#0d131d]/75'
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-2.5 min-w-0 flex-1">
                <MinimalAvatar unit={unit} size={46} />
                <div className="min-w-0 flex-1">
                  {isEditingThisUnit ? (
                    <div className="flex items-center gap-1 mb-1">
                      <input
                        type="text"
                        value={draftName}
                        onChange={(e) => setDraftName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleSaveName();
                          if (e.key === 'Escape') setEditingUnitId(null);
                        }}
                        maxLength={24}
                        autoFocus
                        className="w-full min-w-0 rounded-sm border border-[#d4a359]/80 bg-[#070b11] px-1.5 py-0.5 text-xs font-bold text-slate-100 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={handleSaveName}
                        className="h-6 w-6 rounded-sm border border-emerald-500/60 bg-emerald-950/50 hover:bg-emerald-900/60 text-emerald-300 flex items-center justify-center shrink-0"
                        title="Salvar nome"
                      >
                        <Check className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingUnitId(null)}
                        className="h-6 w-6 rounded-sm border border-[#2b384c] bg-[#0d131d] hover:bg-[#141d2b] text-slate-400 flex items-center justify-center shrink-0"
                        title="Cancelar"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1.5">
                      <span className="text-sm font-bold text-slate-100 truncate">
                        {unit.name}
                      </span>
                      <button
                        type="button"
                        onClick={handleStartEdit}
                        className="h-5 w-5 rounded-sm border border-[#222c3c] bg-[#080c12] hover:border-[#d4a359]/60 hover:text-[#e8c27d] text-slate-400 flex items-center justify-center shrink-0 transition-colors"
                        title="Renomear unidade"
                      >
                        <Pencil className="h-2.5 w-2.5" />
                      </button>
                      <span className="rounded-sm border border-[#2b384c] bg-[#080c12] px-1 py-0.5 font-mono text-[9px] font-bold text-slate-300 shrink-0">
                        {unit.gender}
                      </span>
                    </div>
                  )}

                  <div className="flex items-center flex-wrap gap-1.5 mt-0.5">
                    <span
                      className="font-mono text-[10px] font-bold uppercase tracking-wider"
                      style={{ color: unitDef.accentHex }}
                    >
                      {unitDef.name}
                    </span>
                    {unit.isCaptain && (
                      <span className="rounded-sm border border-[#e8c27d]/80 bg-[#d4a359]/20 px-1.5 py-[1px] font-mono text-[9px] font-black uppercase tracking-wider text-[#f2d399] inline-flex items-center gap-0.5">
                        <Star className="h-2.5 w-2.5 fill-[#e8c27d] text-[#e8c27d]" />
                        CAPITÃO
                      </span>
                    )}
                    {unit.task === 'fleeing' && (
                      <span className="rounded-sm border border-red-500/70 bg-red-950/60 px-1.5 py-[1px] font-mono text-[9px] font-black uppercase tracking-wider text-amber-300 inline-flex items-center gap-0.5 animate-pulse">
                        <AlertTriangle className="h-2.5 w-2.5 text-red-400" />
                        Recuando!
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => selectUnits([])}
                className="h-6 w-6 rounded-sm border border-[#222c3c] bg-[#080c12] hover:border-[#d4a359]/60 hover:text-[#e8c27d] text-slate-400 flex items-center justify-center transition-colors shrink-0"
                title="Fechar [Esc]"
                aria-label="Limpar seleção"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* HP Bar + Kills */}
            <div className="rounded-sm border border-[#222c3c] bg-[#080c12]/80 p-2 space-y-1.5">
              <div className="flex items-center justify-between gap-2 font-mono text-[11px] tabular-nums">
                <span className="text-slate-400 flex items-center gap-1">
                  <span>HP</span>
                  <strong className="text-slate-100">
                    {Math.ceil(unit.hp)} / {unit.maxHp}
                  </strong>
                </span>
                <span className="inline-flex items-center gap-1 rounded-sm border border-[#2b384c] bg-[#0d131d] px-1.5 py-0.5 text-[10px] text-slate-300">
                  <Skull className="h-3 w-3 text-rose-400" />
                  <span>
                    {unit.kills} {unit.kills === 1 ? 'Abate' : 'Abates'}
                  </span>
                </span>
              </div>
              <div className="h-1.5 w-full rounded-sm bg-[#161f2e] overflow-hidden">
                <div
                  className={`h-full transition-all duration-150 ${getHpBarClass(hpPct)}`}
                  style={{ width: `${hpPct}%` }}
                />
              </div>
            </div>

            <button
              type="button"
              onClick={() => focusCameraOn(unit.x, unit.y)}
              className="w-full py-1.5 px-2.5 rounded-sm border border-[#2b384c] bg-[#0d131d] hover:bg-[#141d2b] hover:border-[#d4a359]/65 text-slate-200 font-mono text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors"
            >
              <Crosshair className="h-3.5 w-3.5 text-[#d4a359]" />
              <span>Focar Câmera</span>
            </button>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-[#1c2535]">
            {/* Military Command & Captain */}
            {isMilitary && (
              <section className="p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="font-mono text-[10px] font-bold uppercase tracking-widest text-slate-400 flex items-center gap-1.5">
                    <Crown className="h-3.5 w-3.5 text-[#e8c27d]" />
                    <span>Comando &amp; Capitão</span>
                  </h3>
                  <span
                    className={`font-mono text-[10px] font-bold ${
                      unit.task === 'attacking'
                        ? 'text-red-400'
                        : unit.task === 'idle'
                          ? 'text-amber-400'
                          : 'text-emerald-400'
                    }`}
                  >
                    {getUnitTaskLabel(unit)}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-1.5 font-mono text-center">
                  <div
                    className={`rounded-sm border p-1.5 ${
                      unit.isCaptain
                        ? 'border-[#d4a359]/60 bg-[#d4a359]/12'
                        : effectiveStats.hasCaptainAura
                          ? 'border-emerald-500/45 bg-emerald-950/25'
                          : 'border-[#222c3c] bg-[#080c12]'
                    }`}
                  >
                    <div className="text-[9px] text-slate-500">ATQ</div>
                    <div
                      className={`text-xs font-bold tabular-nums ${
                        unit.isCaptain
                          ? 'text-[#f2d399]'
                          : effectiveStats.hasCaptainAura
                            ? 'text-emerald-300'
                            : 'text-red-400'
                      }`}
                    >
                      {Math.round(effectiveStats.attack)}
                    </div>
                  </div>
                  <div
                    className={`rounded-sm border p-1.5 ${
                      unit.isCaptain
                        ? 'border-[#d4a359]/60 bg-[#d4a359]/12'
                        : effectiveStats.hasCaptainAura
                          ? 'border-emerald-500/45 bg-emerald-950/25'
                          : 'border-[#222c3c] bg-[#080c12]'
                    }`}
                  >
                    <div className="text-[9px] text-slate-500">DEF</div>
                    <div
                      className={`text-xs font-bold tabular-nums ${
                        unit.isCaptain
                          ? 'text-[#f2d399]'
                          : effectiveStats.hasCaptainAura
                            ? 'text-emerald-300'
                            : 'text-sky-400'
                      }`}
                    >
                      {Math.round(effectiveStats.defense)}
                    </div>
                  </div>
                  <div className="rounded-sm border border-[#222c3c] bg-[#080c12] p-1.5">
                    <div className="text-[9px] text-slate-500">VEL</div>
                    <div className="text-xs font-bold text-[#e8c27d] tabular-nums">
                      {unitDef.speed.toFixed(1)}
                    </div>
                  </div>
                </div>

                {unit.isCaptain ? (
                  <div className="rounded-sm border border-[#d4a359]/50 bg-[#d4a359]/12 p-2.5 space-y-1">
                    <div className="font-mono text-[10px] font-bold text-[#f2d399] flex items-center gap-1">
                      <Star className="h-3 w-3 fill-[#e8c27d] text-[#e8c27d] shrink-0" />
                      <span>Aura Ativa (raio {GAME_CONSTANTS.CAPTAIN_AURA_RADIUS})</span>
                    </div>
                    <div className="text-[10.5px] text-slate-300 leading-snug">
                      Aliados próximos recebem +25% ATQ e +20% DEF. Bônus pessoal: +40% HP, +35% ATQ e +30% DEF.
                    </div>
                  </div>
                ) : (
                  <>
                    {effectiveStats.hasCaptainAura && (
                      <div className="rounded-sm border border-emerald-500/45 bg-emerald-950/30 px-2.5 py-1.5 font-mono text-[10px] font-bold text-emerald-300 flex items-center gap-1.5">
                        <Star className="h-3 w-3 text-emerald-400 fill-emerald-400 shrink-0" />
                        <span>+25% ATQ / +20% DEF Aura do Capitão</span>
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => promoteCaptain(unit.id)}
                      className="w-full py-2 px-3 rounded-sm border border-[#e8c27d] bg-[#d4a359] hover:bg-[#e1b46b] text-[#090d14] font-mono text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <Crown className="h-4 w-4 shrink-0" />
                      <span>Nomear como Capitão</span>
                    </button>
                  </>
                )}
              </section>
            )}

            {/* Lifecycle & Family */}
            <section className="p-3.5 space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="font-mono text-[10px] font-bold uppercase tracking-widest text-slate-400">
                  Ciclo de Vida &amp; Família
                </h3>
                <span
                  className={`rounded-sm border px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase ${stageMeta.badgeClass}`}
                >
                  {stageMeta.label}
                </span>
              </div>

              <div className="rounded-sm border border-[#222c3c] bg-[#080c12]/80 p-2 space-y-1.5">
                <div className="flex items-center justify-between font-mono text-[11px] tabular-nums">
                  <span className="text-slate-400">Idade</span>
                  <span className="font-bold text-slate-100">
                    {Math.floor(unit.age)} / {Math.floor(unit.maxAge)} anos
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-sm bg-[#161f2e] overflow-hidden">
                  <div
                    className="h-full bg-[#d4a359] transition-all duration-200"
                    style={{ width: `${agePct}%` }}
                  />
                </div>
              </div>

              <div className="rounded-sm border border-[#222c3c] bg-[#080c12]/80 p-2.5 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[10px] uppercase text-slate-500">
                    Cônjuge
                  </span>
                  {spouse ? (
                    <button
                      type="button"
                      onClick={() => {
                        selectUnits([spouse.id]);
                        focusCameraOn(spouse.x, spouse.y);
                      }}
                      className="inline-flex items-center gap-1 rounded-sm border border-pink-500/40 bg-pink-950/30 hover:bg-pink-900/40 px-2 py-0.5 font-mono text-[11px] font-semibold text-pink-300 transition-colors"
                    >
                      <Heart className="h-3 w-3 text-pink-400" />
                      <span>{spouse.name}</span>
                    </button>
                  ) : (
                    <span className="font-mono text-[11px] text-slate-400">
                      {unit.spouseId ? 'Viúvo(a)' : 'Solteiro(a)'}
                    </span>
                  )}
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[10px] uppercase text-slate-500">
                      Filhos
                    </span>
                    <span className="font-mono text-[11px] tabular-nums text-slate-300">
                      {unit.childrenIds.length}
                    </span>
                  </div>
                  {livingChildren.length > 0 ? (
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {livingChildren.map((child) => (
                        <button
                          key={child.id}
                          type="button"
                          onClick={() => {
                            selectUnits([child.id]);
                            focusCameraOn(child.x, child.y);
                          }}
                          className="rounded-sm border border-sky-500/40 bg-sky-950/30 hover:bg-sky-900/50 px-1.5 py-0.5 font-mono text-[10px] text-sky-300 transition-colors"
                        >
                          {child.name} ({Math.floor(child.age)}a)
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div className="font-mono text-[10px] text-slate-500">
                      {unit.childrenIds.length > 0
                        ? 'Descendentes registrados na crônica'
                        : 'Sem filhos'}
                    </div>
                  )}
                </div>

                {unit.parentIds && (
                  <div className="pt-1.5 border-t border-[#1c2535] space-y-1">
                    <span className="font-mono text-[10px] uppercase text-slate-500 block">
                      Pais (Nascido na civilização)
                    </span>
                    {livingParents.length > 0 ? (
                      <div className="flex flex-wrap gap-1">
                        {livingParents.map((parent) => (
                          <button
                            key={parent.id}
                            type="button"
                            onClick={() => {
                              selectUnits([parent.id]);
                              focusCameraOn(parent.x, parent.y);
                            }}
                            className="rounded-sm border border-[#2b384c] bg-[#0d131d] hover:border-[#d4a359]/60 px-1.5 py-0.5 font-mono text-[10px] text-slate-300 transition-colors"
                          >
                            {parent.name}
                          </button>
                        ))}
                      </div>
                    ) : (
                      <span className="font-mono text-[10px] text-slate-500">
                        Pais já falecidos
                      </span>
                    )}
                  </div>
                )}
              </div>
            </section>

            {/* Current Task & Cargo (Civilians) */}
            {!isMilitary && (
              <section className="p-3.5 space-y-2.5">
                <h3 className="font-mono text-[10px] font-bold uppercase tracking-widest text-slate-400">
                  Tarefa Atual &amp; Carga
                </h3>

                <div className="rounded-sm border border-[#222c3c] bg-[#080c12]/80 p-2.5 space-y-2">
                  <div className="flex items-center justify-between gap-2 font-mono text-xs">
                    <span className="text-slate-400">Status</span>
                    {unit.task === 'fleeing' ? (
                      <span className="rounded-sm border border-red-500/70 bg-red-950/50 px-1.5 py-0.5 text-[10px] font-bold text-amber-300 inline-flex items-center gap-1">
                        <AlertTriangle className="h-3 w-3 text-red-400 shrink-0" />
                        Recuando de Inimigo!
                      </span>
                    ) : (
                      <span
                        className={`font-bold ${
                          unit.task === 'idle' ? 'text-amber-400' : 'text-emerald-400'
                        }`}
                      >
                        {getUnitTaskLabel(unit)}
                      </span>
                    )}
                  </div>

                  {unitDef.carryCapacity > 0 && (
                    <div className="space-y-1 pt-1.5 border-t border-[#1c2535]">
                      <div className="flex items-center justify-between font-mono text-[11px] tabular-nums">
                        <span className="text-slate-400">
                          Carga{' '}
                          {unit.carryingResource
                            ? `(${RESOURCES[unit.carryingResource].name})`
                            : ''}
                        </span>
                        <span className="font-bold text-slate-100">
                          {Math.floor(unit.carryingAmount)} / {unitDef.carryCapacity}
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded-sm bg-[#161f2e] overflow-hidden">
                        <div
                          className="h-full bg-emerald-500 transition-all duration-150"
                          style={{ width: `${carryPct}%` }}
                        />
                      </div>
                    </div>
                  )}
                </div>
              </section>
            )}

            {/* Command Tip */}
            <section className="p-3.5">
              <div className="rounded-sm border border-[#d4a359]/35 bg-[#d4a359]/10 p-2.5 text-[11px] leading-relaxed text-[#e8c27d]/90">
                Botão direito em Floresta, Rocha, Veios de Minério, Fazenda ou Inimigos para comandar.
              </div>
            </section>
          </div>
        </aside>
      );
    }

    // Multiple units selected (> 1)
    const roleCounts: Partial<Record<UnitRole, number>> = {};
    let sumX = 0;
    let sumY = 0;
    for (const u of selectedUnits) {
      roleCounts[u.role] = (roleCounts[u.role] ?? 0) + 1;
      sumX += u.x;
      sumY += u.y;
    }
    const avgX = sumX / selectedUnits.length;
    const avgY = sumY / selectedUnits.length;

    const roleSummary = (Object.entries(roleCounts) as [UnitRole, number | undefined][])
      .filter((entry): entry is [UnitRole, number] => (entry[1] ?? 0) > 0)
      .map(([role, count]) => {
        const labels = ROLE_PLURAL[role];
        return `${count} ${count === 1 ? labels.singular : labels.plural}`;
      })
      .join(', ');

    return (
      <aside className={DRAWER_CLASS}>
        <div className="p-3.5 border-b border-[#222c3c] bg-[#0d131d]/75 space-y-2 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Users className="h-4 w-4 text-[#d4a359] shrink-0" />
              <span className="font-mono text-xs font-bold uppercase tracking-wider text-slate-100 truncate">
                {selectedUnits.length} Unidades Selecionadas
              </span>
            </div>
            <button
              type="button"
              onClick={() => selectUnits([])}
              className="h-6 w-6 rounded-sm border border-[#222c3c] bg-[#080c12] hover:border-[#d4a359]/60 hover:text-[#e8c27d] text-slate-400 flex items-center justify-center transition-colors shrink-0"
              title="Limpar seleção [Esc]"
              aria-label="Limpar seleção"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="rounded-sm text-xs font-mono text-slate-300 border border-[#222c3c] bg-[#080c12]/80 px-2.5 py-1.5">
            {roleSummary}
          </div>

          <button
            type="button"
            onClick={() => focusCameraOn(avgX, avgY)}
            className="w-full py-1.5 px-2.5 rounded-sm border border-[#2b384c] bg-[#0d131d] hover:bg-[#141d2b] hover:border-[#d4a359]/65 text-slate-200 font-mono text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors"
          >
            <Crosshair className="h-3.5 w-3.5 text-[#d4a359]" />
            <span>Focar Grupo</span>
          </button>
        </div>

        <section className="p-3.5 flex-1 space-y-1.5 overflow-y-auto">
          <div className="flex items-center justify-between mb-1">
            <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-slate-400">
              Inspecionar Unidade
            </span>
            <span className="font-mono text-[10px] text-slate-500">1 clique</span>
          </div>

          {selectedUnits.map((u) => {
            const def = UNITS[u.role];
            const uHpPct = Math.max(
              0,
              Math.min(100, Math.round((u.hp / Math.max(1, u.maxHp)) * 100))
            );
            return (
              <button
                key={u.id}
                type="button"
                onClick={() => selectUnits([u.id])}
                className={`w-full text-left rounded-sm border px-2 py-1.5 transition-colors flex items-center gap-2 ${
                  u.isCaptain
                    ? 'border-[#d4a359]/55 bg-[#d4a359]/12 hover:bg-[#d4a359]/20'
                    : 'border-[#222c3c] bg-[#0d131d]/75 hover:bg-[#141d2b] hover:border-[#2f3d52]'
                }`}
              >
                <MinimalAvatar unit={u} size={32} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="text-xs font-bold text-slate-100 truncate flex items-center gap-1">
                      {u.isCaptain && (
                        <Star className="h-3 w-3 text-[#e8c27d] fill-[#e8c27d] shrink-0" />
                      )}
                      <span className="truncate">{u.name}</span>
                    </span>
                    <span
                      className="font-mono text-[9px] font-bold uppercase shrink-0"
                      style={{ color: def.accentHex }}
                    >
                      {def.name}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 mt-0.5 font-mono text-[10px] text-slate-400 tabular-nums">
                    <span className="flex items-center gap-1.5">
                      <span
                        className={
                          uHpPct > 60
                            ? 'text-emerald-400'
                            : uHpPct > 30
                              ? 'text-amber-400'
                              : 'text-red-400'
                        }
                      >
                        HP {uHpPct}%
                      </span>
                      {u.kills > 0 && <span className="text-rose-300">⚔{u.kills}</span>}
                    </span>
                    <span
                      className={
                        u.task === 'fleeing'
                          ? 'text-red-300 font-bold'
                          : u.task === 'attacking'
                            ? 'text-red-400'
                            : u.task === 'idle'
                              ? 'text-amber-400'
                              : 'text-emerald-400'
                      }
                    >
                      {getUnitTaskLabel(u)}
                    </span>
                  </div>
                </div>
              </button>
            );
          })}
        </section>

        <section className="p-3 border-t border-[#222c3c] bg-[#080c12]/80 shrink-0">
          <div className="rounded-sm border border-[#d4a359]/35 bg-[#d4a359]/10 p-2 text-[11px] leading-snug text-[#e8c27d]/90">
            Botão direito no mapa comanda todo o grupo simultaneamente.
          </div>
        </section>
      </aside>
    );
  }

  // =========================================================================
  // VIEW B — Estrutura Inimiga Selecionada
  // =========================================================================
  if (selectedEnemyStruct) {
    const faction =
      planet.factions.find((f) => f.id === selectedEnemyStruct.factionId) ?? null;
    const hpPct = Math.max(
      0,
      Math.min(
        100,
        Math.round((selectedEnemyStruct.hp / Math.max(1, selectedEnemyStruct.maxHp)) * 100)
      )
    );

    const nearbyDefenders = planet.enemyUnits.filter((eu) => {
      if (eu.homeStructureId === selectedEnemyStruct.id) return true;
      const dx = eu.x - (selectedEnemyStruct.x + 0.5);
      const dy = eu.y - (selectedEnemyStruct.y + 0.5);
      return Math.hypot(dx, dy) <= 9.5;
    });

    const lootEntries = Object.entries(selectedEnemyStruct.loot) as [
      ResourceId,
      number | undefined,
    ][];
    const hasArmy = planet.population.militaryCount > 0;

    return (
      <aside className={DRAWER_CLASS}>
        <div className="p-3.5 border-b border-[#222c3c] bg-rose-950/25 space-y-2 shrink-0">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-2.5 min-w-0">
              <div
                className="flex h-8 w-8 rounded-sm items-center justify-center border bg-[#080c12] shrink-0"
                style={{
                  borderColor: faction?.colorHex ?? '#f43f5e',
                  color: faction?.colorHex ?? '#f43f5e',
                }}
              >
                <Skull className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-bold text-slate-100 truncate">
                  {selectedEnemyStruct.name}
                </div>
                <div className="font-mono text-[10px] uppercase tracking-wider text-rose-300">
                  {ENEMY_STRUCTURE_KIND_LABEL[selectedEnemyStruct.kind]}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => selectEnemyStructure(null)}
              className="h-6 w-6 rounded-sm border border-[#222c3c] bg-[#080c12] hover:border-[#d4a359]/60 hover:text-[#e8c27d] text-slate-400 flex items-center justify-center transition-colors shrink-0"
              title="Limpar seleção [Esc]"
              aria-label="Limpar seleção"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          {faction && (
            <div className="flex items-center justify-between gap-2 rounded-sm border border-[#222c3c] bg-[#080c12]/80 px-2 py-1 font-mono text-[10px]">
              <span className="inline-flex items-center gap-1.5 text-slate-200 font-bold truncate">
                <span
                  className="h-2.5 w-2.5 rounded-sm inline-block shrink-0 border border-white/20"
                  style={{ backgroundColor: faction.colorHex }}
                />
                <span className="truncate">{faction.name}</span>
              </span>
              <span className="text-slate-500 shrink-0 tabular-nums">
                [{selectedEnemyStruct.x}, {selectedEnemyStruct.y}]
              </span>
            </div>
          )}
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-[#1c2535]">
          <section className="p-3.5 space-y-2.5">
            <div className="rounded-sm border border-[#222c3c] bg-[#080c12]/80 p-2.5 space-y-1.5">
              <div className="flex items-center justify-between font-mono text-[11px] tabular-nums">
                <span className="text-slate-400 uppercase text-[10px]">Integridade</span>
                <span className="font-bold text-rose-300">
                  {Math.ceil(selectedEnemyStruct.hp)} / {selectedEnemyStruct.maxHp} HP ({hpPct}%)
                </span>
              </div>
              <div className="h-2 w-full rounded-sm bg-[#161f2e] overflow-hidden">
                <div
                  className="h-full bg-rose-500 transition-all duration-150"
                  style={{ width: `${hpPct}%` }}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 font-mono">
              <div className="rounded-sm border border-[#222c3c] bg-[#080c12]/80 p-2">
                <div className="text-[9px] uppercase text-slate-500">Defensores Próximos</div>
                <div className="text-sm font-bold tabular-nums text-rose-400">
                  {nearbyDefenders.length}
                </div>
              </div>
              <div className="rounded-sm border border-[#222c3c] bg-[#080c12]/80 p-2">
                <div className="text-[9px] uppercase text-slate-500">Guarnição Máx.</div>
                <div className="text-sm font-bold tabular-nums text-slate-200">
                  {selectedEnemyStruct.maxGarrison}
                </div>
              </div>
            </div>

            {faction && (
              <p className="text-[11px] leading-relaxed text-slate-400">
                {faction.description}
              </p>
            )}
          </section>

          <section className="p-3.5 space-y-2">
            <h3 className="font-mono text-[10px] font-bold uppercase tracking-widest text-[#e8c27d] flex items-center gap-1.5">
              <Package className="h-3.5 w-3.5" />
              <span>Recompensa de Saque</span>
            </h3>
            <div className="flex flex-wrap gap-1.5">
              {lootEntries.map(([resId, amt]) => {
                if (!amt) return null;
                return (
                  <span
                    key={resId}
                    className="rounded-sm border border-[#d4a359]/45 bg-[#d4a359]/12 px-2 py-1 font-mono text-[11px] font-bold text-[#f2d399] tabular-nums"
                  >
                    +{amt} {RESOURCES[resId].name}
                  </span>
                );
              })}
            </div>
          </section>
        </div>

        <section className="p-3.5 border-t border-[#222c3c] bg-[#080c12]/85 space-y-2 shrink-0">
          <button
            type="button"
            disabled={!hasArmy}
            onClick={() => attackStructureWithArmy(selectedEnemyStruct.id)}
            className={`w-full py-2.5 px-3 rounded-sm border font-mono text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-2 transition-colors ${
              hasArmy
                ? 'border-rose-400 bg-rose-600 hover:bg-rose-500 text-slate-950 cursor-pointer'
                : 'border-[#222c3c] bg-[#0d131d] text-slate-500 cursor-not-allowed'
            }`}
          >
            <Swords className="h-4 w-4 shrink-0" />
            <span>
              {hasArmy
                ? `Enviar Exército (${planet.population.militaryCount})`
                : 'Sem Tropas — Recrute na Prefeitura'}
            </span>
          </button>

          <button
            type="button"
            onClick={() =>
              focusCameraOn(selectedEnemyStruct.x + 0.5, selectedEnemyStruct.y + 0.5)
            }
            className="w-full py-1.5 px-2.5 rounded-sm border border-[#2b384c] bg-[#0d131d] hover:bg-[#141d2b] hover:border-[#d4a359]/65 text-slate-200 font-mono text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors"
          >
            <Crosshair className="h-3.5 w-3.5 text-[#d4a359]" />
            <span>Focar Câmera</span>
          </button>
        </section>
      </aside>
    );
  }

  // =========================================================================
  // VIEW C — Prefeitura (town_hall) Selecionada
  // =========================================================================
  if (tile && tile.building?.type === 'town_hall') {
    const thBuilding = tile.building;
    const upgradeSpec = TOWN_HALL_UPGRADES[planet.townHallLevel];
    const canAffordUpgrade = upgradeSpec
      ? hasEnoughResources(planet.resources, upgradeSpec.cost)
      : false;
    const townHallHousing =
      planet.townHallLevel >= 4
        ? (TOWN_HALL_UPGRADES[3]?.housingBonus ?? 32)
        : planet.townHallLevel === 3
          ? (TOWN_HALL_UPGRADES[2]?.housingBonus ?? 20)
          : planet.townHallLevel === 2
            ? (TOWN_HALL_UPGRADES[1]?.housingBonus ?? 12)
            : BUILDINGS.town_hall.housingBonus;
    const townHallEnergy =
      planet.townHallLevel >= 4
        ? (TOWN_HALL_UPGRADES[3]?.energyOutput ?? 18)
        : planet.townHallLevel === 3
          ? (TOWN_HALL_UPGRADES[2]?.energyOutput ?? 12)
          : planet.townHallLevel === 2
            ? (TOWN_HALL_UPGRADES[1]?.energyOutput ?? 8)
            : (BUILDINGS.town_hall.energyOutput ?? 4);
    const hasFreeHousing = planet.population.current < planet.population.housingCap;
    const thHpPct = Math.max(
      0,
      Math.min(100, Math.round((thBuilding.hp / Math.max(1, thBuilding.maxHp)) * 100))
    );
    const thNeedsRepair = thBuilding.hp < thBuilding.maxHp;
    const thRepairCost = thNeedsRepair ? getBuildingRepairCost(thBuilding) : null;
    const canAffordThRepair = thRepairCost
      ? hasEnoughResources(planet.resources, thRepairCost)
      : false;

    return (
      <aside className={DRAWER_CLASS}>
        {/* Header */}
        <div className="p-3.5 border-b border-[#222c3c] bg-[#d4a359]/10 space-y-2.5 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-7 w-7 rounded-sm items-center justify-center border border-[#d4a359]/60 bg-[#090d14] text-[#e8c27d] shrink-0">
                <Landmark className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <div className="font-mono text-xs font-bold tracking-wider text-[#f2d399] truncate">
                  PREFEITURA // NÍVEL {planet.townHallLevel}
                </div>
                <div className="font-mono text-[10px] text-slate-400 truncate">
                  {ERA_METADATA[currentEra].name}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => selectTile(null)}
              className="h-6 w-6 rounded-sm border border-[#222c3c] bg-[#080c12] hover:border-[#d4a359]/60 hover:text-[#e8c27d] text-slate-400 flex items-center justify-center transition-colors shrink-0"
              title="Limpar seleção [Esc]"
              aria-label="Limpar seleção"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="rounded-sm border border-[#222c3c] bg-[#080c12]/85 p-2 space-y-1.5">
            <div className="flex items-center justify-between font-mono text-[10px] tabular-nums">
              <span className="text-slate-400 uppercase">Integridade</span>
              <span
                className={`font-bold ${
                  thHpPct > 60
                    ? 'text-emerald-400'
                    : thHpPct > 30
                      ? 'text-amber-400'
                      : 'text-red-400'
                }`}
              >
                {Math.ceil(thBuilding.hp)} / {thBuilding.maxHp} HP
              </span>
            </div>
            <div className="h-1.5 w-full rounded-sm bg-[#161f2e] overflow-hidden">
              <div
                className={`h-full transition-all duration-150 ${getHpBarClass(thHpPct)}`}
                style={{ width: `${thHpPct}%` }}
              />
            </div>

            {thNeedsRepair && thRepairCost && (
              <div className="pt-1 space-y-1.5">
                <div className="flex flex-wrap items-center gap-1 font-mono text-[9px] tabular-nums">
                  <span className="text-slate-500 uppercase mr-1">Reparo:</span>
                  {(Object.entries(thRepairCost) as [ResourceId, number | undefined][]).map(
                    ([resId, amt]) => {
                      if (!amt) return null;
                      const enough = planet.resources[resId] >= amt;
                      return (
                        <span
                          key={resId}
                          className={`rounded-sm border px-1 py-0.5 ${
                            enough
                              ? 'border-[#2b384c] bg-[#0d131d] text-slate-200'
                              : 'border-red-500/50 bg-red-950/40 text-red-300'
                          }`}
                        >
                          {amt} {RESOURCES[resId].name}
                        </span>
                      );
                    }
                  )}
                </div>
                <button
                  type="button"
                  disabled={!canAffordThRepair}
                  onClick={() => repairBuildingAt(tile.x, tile.y)}
                  className={`w-full py-1.5 px-2.5 rounded-sm border font-mono text-[11px] font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 transition-colors ${
                    canAffordThRepair
                      ? 'border-emerald-400 bg-emerald-500 hover:bg-emerald-400 text-[#090d14] cursor-pointer'
                      : 'border-[#222c3c] bg-[#0d131d] text-slate-500 cursor-not-allowed'
                  }`}
                >
                  <Wrench className="h-3.5 w-3.5" />
                  <span>Reparar Estrutura</span>
                </button>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
            <span className="rounded-sm border border-sky-500/35 bg-sky-950/35 px-1.5 py-0.5 text-sky-300">
              +{townHallHousing} Hab.
            </span>
            <span className="rounded-sm border border-sky-500/40 bg-sky-950/35 px-1.5 py-0.5 text-sky-300 inline-flex items-center gap-0.5">
              <Zap className="h-2.5 w-2.5" />+{townHallEnergy} MW
            </span>
            <span className="rounded-sm border border-[#d4a359]/40 bg-[#d4a359]/12 px-1.5 py-0.5 text-[#e8c27d] inline-flex items-center gap-1">
              <Package className="h-2.5 w-2.5" />
              Entrega Global
            </span>
          </div>

          <button
            type="button"
            onClick={onOpenTechModal}
            className="w-full py-1.5 px-2.5 rounded-sm border border-purple-500/55 bg-purple-950/35 hover:bg-purple-900/45 text-purple-200 font-mono text-[10.5px] font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 transition-colors"
          >
            <FlaskConical className="h-3.5 w-3.5 text-purple-400 shrink-0" />
            <span>Gestão Nacional &amp; Tech [T]</span>
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto divide-y divide-[#1c2535]">
          {/* Era Evolution */}
          <section className="p-3.5 space-y-2">
            <h3 className="font-mono text-[10px] font-bold uppercase tracking-widest text-slate-400 flex items-center gap-1.5">
              <ArrowUpCircle className="h-3.5 w-3.5 text-[#d4a359]" />
              <span>Evolução de Era</span>
            </h3>

            {upgradeSpec ? (
              <div className="rounded-sm border border-[#d4a359]/45 bg-[#0d131d]/90 p-2.5 space-y-2">
                <div className="text-xs font-bold text-[#f2d399]">{upgradeSpec.title}</div>
                <p className="text-[11px] leading-snug text-slate-400">
                  {upgradeSpec.description}
                </p>

                <div className="flex flex-wrap items-center gap-1.5">
                  {(Object.entries(upgradeSpec.cost) as [ResourceId, number | undefined][]).map(
                    ([resId, amt]) => {
                      if (!amt) return null;
                      const enough = planet.resources[resId] >= amt;
                      return (
                        <span
                          key={resId}
                          className={`rounded-sm border px-1.5 py-0.5 font-mono text-[10px] tabular-nums ${
                            enough
                              ? 'border-[#2b384c] bg-[#080c12] text-slate-200'
                              : 'border-red-500/50 bg-red-950/40 text-red-300'
                          }`}
                        >
                          {amt} {RESOURCES[resId].name}
                        </span>
                      );
                    }
                  )}
                </div>

                <button
                  type="button"
                  disabled={!canAffordUpgrade}
                  onClick={() => upgradeTownHall()}
                  className={`w-full py-2 px-3 rounded-sm border font-mono text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 transition-colors ${
                    canAffordUpgrade
                      ? 'border-[#e8c27d] bg-[#d4a359] hover:bg-[#e1b46b] text-[#090d14] cursor-pointer'
                      : 'border-[#222c3c] bg-[#080c12] text-slate-500 cursor-not-allowed'
                  }`}
                >
                  <ArrowUpCircle className="h-4 w-4" />
                  <span>Evoluir Prefeitura</span>
                </button>
              </div>
            ) : (
              <div className="rounded-sm border border-[#d4a359]/45 bg-[#d4a359]/12 p-2.5 font-mono text-[11px] font-semibold text-[#f2d399] leading-relaxed">
                Era 4 — Nação Ativa! Ouro, Diamante, Árvore Tecnológica completa e Porto Espacial disponíveis.
              </div>
            )}
          </section>

          {/* Unit Recruitment */}
          <section className="p-3.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="font-mono text-[10px] font-bold uppercase tracking-widest text-slate-400 flex items-center gap-1.5">
                <UserPlus className="h-3.5 w-3.5 text-sky-400" />
                <span>Recrutamento</span>
              </h3>
              <span className="font-mono text-[10px] tabular-nums text-slate-400">
                {planet.population.current}/{planet.population.housingCap} Hab.
              </span>
            </div>

            <div className="space-y-2">
              {UNIT_LIST.map((uDef) => {
                const lockedByEra = currentEra < uDef.era;
                const affordable = hasEnoughResources(planet.resources, uDef.cost);
                const canRecruit = !lockedByEra && affordable && hasFreeHousing;

                let disabledReason: string | null = null;
                if (lockedByEra) {
                  disabledReason = `Requer Era ${uDef.era}`;
                } else if (!hasFreeHousing) {
                  disabledReason = 'Sem moradia livre';
                } else if (!affordable) {
                  disabledReason = 'Recursos insuficientes';
                }

                return (
                  <div
                    key={uDef.role}
                    className={`rounded-sm border p-2.5 space-y-2 ${
                      lockedByEra
                        ? 'border-[#1c2535] bg-[#080c12]/70 opacity-75'
                        : 'border-[#222c3c] bg-[#0d131d]/75'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <div
                          className="h-7 w-7 rounded-sm border border-[#2b384c] bg-[#080c12] flex items-center justify-center shrink-0"
                          style={{ color: uDef.accentHex }}
                        >
                          <UnitRoleIcon role={uDef.role} className="h-3.5 w-3.5" />
                        </div>
                        <span className="text-xs font-bold text-slate-100 truncate">
                          {uDef.name}
                        </span>
                      </div>
                      <span
                        className={`rounded-sm border px-1.5 py-0.5 font-mono text-[9px] uppercase shrink-0 ${
                          lockedByEra
                            ? 'border-[#d4a359]/40 bg-[#d4a359]/10 text-[#e8c27d]'
                            : 'border-[#2b384c] bg-[#080c12] text-slate-400'
                        }`}
                      >
                        Era {uDef.era}
                      </span>
                    </div>

                    <p className="text-[11px] leading-snug text-slate-400">
                      {uDef.shortDesc}
                    </p>

                    <div className="grid grid-cols-4 gap-1 font-mono text-[9px] tabular-nums text-slate-300 text-center">
                      <span className="rounded-sm border border-[#1c2535] bg-[#080c12] px-1 py-0.5">
                        HP <strong className="text-emerald-400">{uDef.maxHp}</strong>
                      </span>
                      <span className="rounded-sm border border-[#1c2535] bg-[#080c12] px-1 py-0.5">
                        ATQ <strong className="text-red-400">{uDef.attack}</strong>
                      </span>
                      <span className="rounded-sm border border-[#1c2535] bg-[#080c12] px-1 py-0.5">
                        DEF <strong className="text-sky-400">{uDef.defense}</strong>
                      </span>
                      <span className="rounded-sm border border-[#1c2535] bg-[#080c12] px-1 py-0.5">
                        VEL <strong className="text-[#e8c27d]">{uDef.speed.toFixed(1)}</strong>
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1">
                      {(Object.entries(uDef.cost) as [ResourceId, number | undefined][]).map(
                        ([resId, amt]) => {
                          if (!amt) return null;
                          const enough = planet.resources[resId] >= amt;
                          return (
                            <span
                              key={resId}
                              className={`rounded-sm border px-1.5 py-0.5 font-mono text-[10px] tabular-nums ${
                                enough
                                  ? 'border-[#2b384c] bg-[#080c12] text-slate-200'
                                  : 'border-red-500/45 bg-red-950/35 text-red-300'
                              }`}
                            >
                              {amt} {RESOURCES[resId].name}
                            </span>
                          );
                        }
                      )}
                    </div>

                    <button
                      type="button"
                      disabled={!canRecruit}
                      onClick={() => recruitUnit(uDef.role)}
                      className={`w-full py-1.5 px-2.5 rounded-sm border font-mono text-[11px] font-bold flex items-center justify-center gap-1.5 transition-colors ${
                        canRecruit
                          ? 'border-emerald-500/60 bg-emerald-600/20 hover:bg-emerald-600/35 text-emerald-300 cursor-pointer'
                          : 'border-[#1c2535] bg-[#080c12] text-slate-500 cursor-not-allowed'
                      }`}
                    >
                      {lockedByEra ? (
                        <Lock className="h-3 w-3" />
                      ) : (
                        <UserPlus className="h-3 w-3" />
                      )}
                      <span>{disabledReason ?? `Recrutar ${uDef.name}`}</span>
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      </aside>
    );
  }

  // =========================================================================
  // VIEW D & VIEW E — Outro Tile Selecionado (Mercado, Edifício, Recurso ou Terreno Vazio)
  // =========================================================================
  if (tile) {
    const terrainMeta = TERRAIN_METADATA[tile.terrain];
    const eraBuildings = getBuildableBuildingsForEra(currentEra);
    const allowedBuildings = eraBuildings.filter((b) =>
      b.allowedTerrains.includes(tile.terrain)
    );

    const existingBuilding = tile.building;
    const buildingDef = existingBuilding ? BUILDINGS[existingBuilding.type] : null;
    const isMarket = existingBuilding?.type === 'market';
    const projected = existingBuilding
      ? getProjectedBuildingProduction(planet, tile.x, tile.y, existingBuilding.type)
      : null;
    const refund = existingBuilding ? getBuildingRefund(existingBuilding.type) : null;
    const laborEff = planet.population.efficiency;
    const energyEff =
      buildingDef?.energyConsumption && buildingDef.energyConsumption > 0
        ? planet.energy.efficiency
        : 1;
    const combinedEff = laborEff * energyEff;
    const efficiencyPct = Math.round(combinedEff * 100);

    const hasFiniteStock =
      (tile.terrain === 'forest' ||
        tile.terrain === 'rock' ||
        tile.terrain === 'copper_ore' ||
        tile.terrain === 'iron_ore' ||
        tile.terrain === 'gold_ore' ||
        tile.terrain === 'diamond_ore') &&
      tile.maxResourceAmount > 0;
    const stockPct = hasFiniteStock
      ? Math.max(
          0,
          Math.min(100, Math.round((tile.resourceAmount / tile.maxResourceAmount) * 100))
        )
      : 0;

    const showSpeedPenaltyNote =
      tile.terrain === 'desert' || tile.terrain === 'tundra' || tile.terrain === 'swamp';
    const speedPenaltyPct = Math.round((1 - terrainMeta.speedMultiplier) * 100);

    const availableTradeResources =
      currentEra >= 4
        ? ALL_TRADE_RESOURCES
        : currentEra >= 3
          ? ERA3_TRADE_RESOURCES
          : BASIC_TRADE_RESOURCES;
    const safeTradeFrom: TradeResourceId = availableTradeResources.includes(tradeFrom)
      ? tradeFrom
      : 'wood';
    const safeTradeTo: TradeResourceId =
      availableTradeResources.includes(tradeTo) && tradeTo !== safeTradeFrom
        ? tradeTo
        : (availableTradeResources.find((r) => r !== safeTradeFrom) ?? 'stone');
    const tradeOutput = getMarketTradeOutput(tradeAmount);
    const canExecuteSelectedTrade =
      safeTradeFrom !== safeTradeTo && planet.resources[safeTradeFrom] >= tradeAmount;

    const inputEntries = buildingDef?.inputConsumption
      ? (Object.entries(buildingDef.inputConsumption) as [ResourceId, number | undefined][])
      : [];

    const stockBarColor =
      tile.terrain === 'forest'
        ? 'bg-amber-500'
        : tile.terrain === 'copper_ore'
          ? 'bg-orange-500'
          : tile.terrain === 'iron_ore'
            ? 'bg-zinc-400'
            : tile.terrain === 'gold_ore'
              ? 'bg-yellow-400'
              : tile.terrain === 'diamond_ore'
                ? 'bg-cyan-400'
                : 'bg-slate-400';

    const buildingHpPct = existingBuilding
      ? Math.max(
          0,
          Math.min(
            100,
            Math.round((existingBuilding.hp / Math.max(1, existingBuilding.maxHp)) * 100)
          )
        )
      : 100;
    const buildingNeedsRepair =
      existingBuilding !== null && existingBuilding.hp < existingBuilding.maxHp;
    const buildingRepairCost =
      existingBuilding && buildingNeedsRepair
        ? getBuildingRepairCost(existingBuilding)
        : null;
    const canAffordRepair = buildingRepairCost
      ? hasEnoughResources(planet.resources, buildingRepairCost)
      : false;

    const isWall = existingBuilding?.type === 'wall';
    const currentWallSpec = isWall ? WALL_LEVELS[existingBuilding.level] : undefined;
    const nextWallLevel = isWall ? existingBuilding.level + 1 : 0;
    const nextWallSpec = isWall && nextWallLevel <= 3 ? WALL_LEVELS[nextWallLevel] : undefined;
    const wallUpgradeCost = currentWallSpec?.upgradeCost;
    const wallEraMet = nextWallSpec ? currentEra >= nextWallSpec.eraRequired : false;
    const wallCanAffordUpgrade = wallUpgradeCost
      ? hasEnoughResources(planet.resources, wallUpgradeCost)
      : false;
    const canUpgradeWall = Boolean(
      isWall && nextWallSpec && wallUpgradeCost && wallEraMet && wallCanAffordUpgrade
    );

    let sameLevelWallsCount = 0;
    if (isWall && existingBuilding && existingBuilding.level < 3) {
      for (const row of planet.tiles) {
        for (const t of row) {
          if (t.building?.type === 'wall' && t.building.level === existingBuilding.level) {
            sameLevelWallsCount += 1;
          }
        }
      }
    }

    return (
      <aside className={DRAWER_CLASS}>
        {/* Header */}
        <div className="px-3.5 py-2.5 border-b border-[#222c3c] bg-[#0d131d]/80 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <MapPin className="h-3.5 w-3.5 text-[#d4a359] shrink-0" />
            <span className="font-mono text-xs font-bold tracking-wider text-slate-100 tabular-nums">
              TILE [{tile.x}, {tile.y}]
            </span>
          </div>
          <button
            type="button"
            onClick={() => selectTile(null)}
            className="h-6 w-6 rounded-sm border border-[#222c3c] bg-[#080c12] hover:border-[#d4a359]/60 hover:text-[#e8c27d] text-slate-400 flex items-center justify-center transition-colors"
            title="Limpar seleção [Esc]"
            aria-label="Limpar seleção"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-[#1c2535]">
          {/* Terrain Info */}
          <section className="p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[10px] uppercase tracking-widest text-slate-500">
                Terreno
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-sm border border-[#2b384c] bg-[#0d131d] px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-200">
                <span
                  className="h-2 w-2 rounded-sm inline-block border border-white/20"
                  style={{ backgroundColor: terrainMeta.colorHex }}
                />
                {terrainMeta.name}
              </span>
            </div>
            <p className="text-xs leading-relaxed text-slate-400">{terrainMeta.description}</p>

            {showSpeedPenaltyNote && (
              <div className="rounded-sm border border-[#d4a359]/35 bg-[#d4a359]/10 px-2.5 py-1.5 font-mono text-[10px] text-[#e8c27d] flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1">
                  <Gauge className="h-3 w-3 shrink-0" />
                  <span>Mobilidade no Bioma</span>
                </span>
                <span className="font-bold">-{speedPenaltyPct}% velocidade</span>
              </div>
            )}

            {hasFiniteStock && (
              <div className="rounded-sm border border-[#222c3c] bg-[#080c12]/80 p-2 space-y-1.5">
                <div className="flex items-center justify-between font-mono text-[11px] tabular-nums">
                  <span className="text-slate-400 uppercase text-[10px]">
                    Depósito Finito
                  </span>
                  <span className="font-bold text-slate-100">
                    {Math.ceil(tile.resourceAmount)} / {tile.maxResourceAmount}
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-sm bg-[#161f2e] overflow-hidden">
                  <div
                    className={`h-full transition-all duration-200 ${stockBarColor}`}
                    style={{ width: `${stockPct}%` }}
                  />
                </div>
                <div className="text-[10px] text-slate-500">
                  Ao zerar, abre terreno livre para expansão urbana.
                </div>
              </div>
            )}

            {!existingBuilding && terrainMeta.manualGather && (
              <button
                type="button"
                onClick={() => manualGatherAt(tile.x, tile.y)}
                className="w-full mt-1 py-2 px-3 rounded-sm border border-[#d4a359]/70 bg-[#d4a359]/15 hover:bg-[#d4a359]/25 text-[#f2d399] font-mono text-xs font-bold flex items-center justify-center gap-2 transition-colors"
              >
                {terrainMeta.manualGather.resource === 'wood' ? (
                  <Axe className="h-4 w-4 shrink-0" />
                ) : (
                  <Pickaxe className="h-4 w-4 shrink-0" />
                )}
                <span>
                  {terrainMeta.manualGather.resource === 'wood'
                    ? `Coletar Manualmente (+${terrainMeta.manualGather.amount} Madeira)`
                    : `Minerar Manualmente (+${terrainMeta.manualGather.amount} ${
                        RESOURCES[terrainMeta.manualGather.resource].name
                      })`}
                </span>
              </button>
            )}
          </section>

          {/* Building Details OR Quick Build */}
          {existingBuilding && buildingDef ? (
            <section className="p-3.5 space-y-3">
              {/* Building Identity */}
              <div className="rounded-sm border border-[#222c3c] bg-[#0d131d]/85 p-2.5">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <div className="flex items-center gap-2 min-w-0">
                    <div
                      className="flex h-7 w-7 rounded-sm items-center justify-center border border-[#2b384c] bg-[#080c12] shrink-0"
                      style={{ color: buildingDef.accentHex }}
                    >
                      <BuildingIcon id={buildingDef.id} className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-100 truncate">
                        {isWall && currentWallSpec ? currentWallSpec.name : buildingDef.name}
                      </div>
                      <div className="font-mono text-[10px] text-slate-500">
                        Construído no tick #{existingBuilding.builtAtTick}
                      </div>
                    </div>
                  </div>
                  <span className="rounded-sm border border-[#d4a359]/45 bg-[#d4a359]/12 px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#e8c27d] shrink-0">
                    Nv. {existingBuilding.level}
                  </span>
                </div>
                <p className="text-[11px] leading-snug text-slate-400 mt-1.5">
                  {buildingDef.shortDesc}
                </p>
              </div>

              {/* Building HP & Repair */}
              <div className="rounded-sm border border-[#222c3c] bg-[#080c12]/80 p-2.5 space-y-2">
                <div className="flex items-center justify-between font-mono text-[11px] tabular-nums">
                  <span className="text-slate-400 uppercase text-[10px]">Integridade</span>
                  <span
                    className={`font-bold ${
                      buildingHpPct > 60
                        ? 'text-emerald-400'
                        : buildingHpPct > 30
                          ? 'text-amber-400'
                          : 'text-red-400'
                    }`}
                  >
                    {Math.ceil(existingBuilding.hp)} / {existingBuilding.maxHp} HP
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-sm bg-[#161f2e] overflow-hidden">
                  <div
                    className={`h-full transition-all duration-150 ${getHpBarClass(buildingHpPct)}`}
                    style={{ width: `${buildingHpPct}%` }}
                  />
                </div>

                {buildingNeedsRepair && buildingRepairCost && (
                  <div className="pt-1.5 border-t border-[#1c2535] space-y-1.5">
                    <div className="flex flex-wrap items-center gap-1 font-mono text-[10px] tabular-nums">
                      <span className="text-slate-500 uppercase text-[9px] mr-0.5">
                        Reparo:
                      </span>
                      {(
                        Object.entries(buildingRepairCost) as [
                          ResourceId,
                          number | undefined,
                        ][]
                      ).map(([resId, amt]) => {
                        if (!amt) return null;
                        const enough = planet.resources[resId] >= amt;
                        return (
                          <span
                            key={resId}
                            className={`rounded-sm border px-1.5 py-0.5 ${
                              enough
                                ? 'border-[#2b384c] bg-[#0d131d] text-slate-200'
                                : 'border-red-500/50 bg-red-950/40 text-red-300'
                            }`}
                          >
                            {amt} {RESOURCES[resId].name}
                          </span>
                        );
                      })}
                    </div>

                    <button
                      type="button"
                      disabled={!canAffordRepair}
                      onClick={() => repairBuildingAt(tile.x, tile.y)}
                      className={`w-full py-1.5 px-2.5 rounded-sm border font-mono text-[11px] font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 transition-colors ${
                        canAffordRepair
                          ? 'border-emerald-400 bg-emerald-500 hover:bg-emerald-400 text-[#090d14] cursor-pointer'
                          : 'border-[#222c3c] bg-[#0d131d] text-slate-500 cursor-not-allowed'
                      }`}
                    >
                      <Wrench className="h-3.5 w-3.5" />
                      <span>Reparar Estrutura</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Wall Upgrade Controls */}
              {isWall && currentWallSpec && (
                <div className="rounded-sm border border-[#d4a359]/45 bg-[#0d131d]/90 p-2.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-[#e8c27d] flex items-center gap-1.5">
                      <Shield className="h-3.5 w-3.5 text-[#d4a359]" />
                      <span>Fortificação</span>
                    </span>
                    <span className="rounded-sm border border-sky-500/40 bg-sky-950/40 px-1.5 py-0.5 font-mono text-[10px] font-bold text-sky-300 tabular-nums">
                      DEF {currentWallSpec.defense}
                    </span>
                  </div>

                  <div className="font-mono text-[11px] text-slate-200 rounded-sm border border-[#1c2535] bg-[#080c12] px-2 py-1.5 flex items-center justify-between">
                    <span className="font-bold">{currentWallSpec.name}</span>
                    <span className="text-[10px] text-slate-400">
                      Nv. {existingBuilding.level}/3
                    </span>
                  </div>

                  {existingBuilding.level < 3 && nextWallSpec && wallUpgradeCost ? (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between font-mono text-[10px] text-slate-400">
                        <span>Próximo: {nextWallSpec.name}</span>
                        <span className="text-sky-300 font-bold">
                          DEF {nextWallSpec.defense}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-1 font-mono text-[10px] tabular-nums">
                        {(
                          Object.entries(wallUpgradeCost) as [
                            ResourceId,
                            number | undefined,
                          ][]
                        ).map(([resId, amt]) => {
                          if (!amt) return null;
                          const enough = planet.resources[resId] >= amt;
                          return (
                            <span
                              key={resId}
                              className={`rounded-sm border px-1.5 py-0.5 ${
                                enough
                                  ? 'border-[#2b384c] bg-[#080c12] text-slate-200'
                                  : 'border-red-500/50 bg-red-950/40 text-red-300'
                              }`}
                            >
                              {amt} {RESOURCES[resId].name}
                            </span>
                          );
                        })}
                        {!wallEraMet && (
                          <span className="rounded-sm border border-[#d4a359]/50 bg-[#d4a359]/15 px-1.5 py-0.5 text-[#f2d399]">
                            Requer Era {nextWallSpec.eraRequired}
                          </span>
                        )}
                      </div>

                      <button
                        type="button"
                        disabled={!canUpgradeWall}
                        onClick={() => upgradeWallAt(tile.x, tile.y)}
                        className={`w-full py-2 px-3 rounded-sm border font-mono text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 transition-colors ${
                          canUpgradeWall
                            ? 'border-[#e8c27d] bg-[#d4a359] hover:bg-[#e1b46b] text-[#090d14] cursor-pointer'
                            : 'border-[#222c3c] bg-[#080c12] text-slate-500 cursor-not-allowed'
                        }`}
                      >
                        <ArrowUpCircle className="h-3.5 w-3.5" />
                        <span>Evoluir Muro → Nv. {existingBuilding.level + 1}</span>
                      </button>

                      {sameLevelWallsCount > 1 && (
                        <button
                          type="button"
                          disabled={!wallEraMet || !wallCanAffordUpgrade}
                          onClick={() => upgradeAllWalls(existingBuilding.level)}
                          className={`w-full py-1.5 px-2.5 rounded-sm border font-mono text-[10px] font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 transition-colors ${
                            wallEraMet && wallCanAffordUpgrade
                              ? 'border-[#d4a359]/60 bg-[#d4a359]/15 hover:bg-[#d4a359]/25 text-[#f2d399] cursor-pointer'
                              : 'border-[#222c3c] bg-[#080c12] text-slate-500 cursor-not-allowed'
                          }`}
                        >
                          <ArrowUpCircle className="h-3 w-3" />
                          <span>
                            Evoluir Todos Nv. {existingBuilding.level} ({sameLevelWallsCount})
                          </span>
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="rounded-sm border border-emerald-500/40 bg-emerald-950/25 px-2 py-1.5 font-mono text-[10px] font-bold text-emerald-300 text-center">
                      Nível Máximo — Muralha de Aço Fortificada!
                    </div>
                  )}
                </div>
              )}

              {/* Watchtower Info */}
              {existingBuilding.type === 'watchtower' && (
                <div className="rounded-sm border border-orange-500/40 bg-orange-950/20 p-2.5 font-mono text-[10px] space-y-1">
                  <div className="flex items-center justify-between text-orange-300 font-bold uppercase">
                    <span className="inline-flex items-center gap-1">
                      <Castle className="h-3.5 w-3.5" />
                      <span>Defesa Automática</span>
                    </span>
                    <span>Raio {GAME_CONSTANTS.WATCHTOWER_RANGE} tiles</span>
                  </div>
                  <div className="flex items-center justify-between text-slate-300">
                    <span>Dano por Disparo</span>
                    <span className="text-[#f2d399] font-bold tabular-nums">
                      {planet.nation.unlockedTechs.includes('reinforced_walls')
                        ? Math.round(GAME_CONSTANTS.WATCHTOWER_DAMAGE * 1.25)
                        : GAME_CONSTANTS.WATCHTOWER_DAMAGE}{' '}
                      ATQ
                    </span>
                  </div>
                </div>
              )}

              {/* Science Output */}
              {buildingDef.scienceOutput !== undefined && buildingDef.scienceOutput > 0 && (
                <div className="rounded-sm border border-purple-500/40 bg-purple-950/20 p-2.5 font-mono text-[11px] flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-purple-300 font-bold">
                    <FlaskConical className="h-3.5 w-3.5 text-purple-400" />
                    <span>Pesquisa Gerada</span>
                  </span>
                  <span className="text-purple-200 font-bold tabular-nums">
                    +{(buildingDef.scienceOutput * combinedEff).toFixed(2)}/s
                  </span>
                </div>
              )}

              {/* Housing / Workers / Energy */}
              <div className="grid grid-cols-3 gap-1.5 font-mono">
                <div className="rounded-sm border border-[#222c3c] bg-[#080c12]/80 p-2">
                  <div className="text-[9px] uppercase text-slate-500">Moradia</div>
                  <div className="text-xs font-bold tabular-nums text-sky-400">
                    {buildingDef.housingBonus > 0 ? `+${buildingDef.housingBonus}` : '—'}
                  </div>
                </div>
                <div className="rounded-sm border border-[#222c3c] bg-[#080c12]/80 p-2">
                  <div className="text-[9px] uppercase text-slate-500">Trabalh.</div>
                  <div className="text-xs font-bold tabular-nums text-slate-200">
                    {buildingDef.workersRequired > 0 ? buildingDef.workersRequired : '0'}
                  </div>
                </div>
                <div className="rounded-sm border border-[#222c3c] bg-[#080c12]/80 p-2">
                  <div className="text-[9px] uppercase text-slate-500">Energia</div>
                  <div
                    className={`text-xs font-bold tabular-nums ${
                      buildingDef.energyOutput
                        ? 'text-sky-300'
                        : buildingDef.energyConsumption
                          ? 'text-amber-300'
                          : 'text-slate-500'
                    }`}
                  >
                    {buildingDef.energyOutput
                      ? `+${buildingDef.energyOutput} MW`
                      : buildingDef.energyConsumption
                        ? `-${buildingDef.energyConsumption} MW`
                        : '—'}
                  </div>
                </div>
              </div>

              {/* Input Consumption */}
              {inputEntries.length > 0 && (
                <div className="rounded-sm border border-orange-500/35 bg-orange-950/20 px-2.5 py-2 space-y-1 font-mono text-[11px]">
                  <div className="flex items-center gap-1.5 text-orange-300 font-bold text-[10px] uppercase tracking-wider">
                    <Flame className="h-3.5 w-3.5 shrink-0" />
                    <span>Consumo de Insumos</span>
                  </div>
                  {inputEntries.map(([resId, rate]) => {
                    if (!rate) return null;
                    return (
                      <div
                        key={resId}
                        className="flex items-center justify-between text-slate-200 tabular-nums"
                      >
                        <span>{RESOURCES[resId].name}</span>
                        <span className="text-orange-300 font-bold">-{rate.toFixed(1)}/s</span>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Drop-off Info */}
              {buildingDef.isDropOffFor && buildingDef.isDropOffFor.length > 0 && (
                <div className="rounded-sm border border-[#d4a359]/35 bg-[#d4a359]/10 px-2.5 py-2 flex items-center justify-between gap-2 font-mono text-[11px]">
                  <span className="inline-flex items-center gap-1.5 text-[#e8c27d] font-semibold shrink-0">
                    <Package className="h-3.5 w-3.5 shrink-0" />
                    <span>Entrega</span>
                  </span>
                  <span className="text-slate-200 text-right truncate">
                    {buildingDef.isDropOffFor.map((r) => RESOURCES[r].name).join(', ')}
                  </span>
                </div>
              )}

              {/* Market Trading */}
              {isMarket && (
                <div className="rounded-sm border border-emerald-500/40 bg-[#0d131d]/90 p-2.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-emerald-400 flex items-center gap-1.5">
                      <ArrowRightLeft className="h-3.5 w-3.5" />
                      <span>Comércio Interno</span>
                    </span>

                    <div className="flex items-center rounded-sm border border-[#2b384c] bg-[#080c12] overflow-hidden">
                      {([10, 25] as const).map((amt) => (
                        <button
                          key={amt}
                          type="button"
                          onClick={() => setTradeAmount(amt)}
                          className={`px-2 py-0.5 font-mono text-[10px] font-bold transition-colors ${
                            tradeAmount === amt
                              ? 'bg-emerald-500 text-[#090d14]'
                              : 'text-slate-400 hover:text-slate-100'
                          }`}
                        >
                          {amt}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-sm font-mono text-[10px] text-slate-400 flex items-center justify-between border border-[#1c2535] bg-[#080c12] px-2 py-1">
                    <span>Taxa comercial (20%)</span>
                    <span className="text-emerald-400 font-bold tabular-nums">
                      {tradeAmount} → {tradeOutput}
                    </span>
                  </div>

                  <div className="space-y-2">
                    <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-1.5">
                      <div>
                        <label className="block font-mono text-[9px] uppercase text-slate-500 mb-1">
                          Vender (-{tradeAmount})
                        </label>
                        <select
                          value={safeTradeFrom}
                          onChange={(e) => {
                            const nextFrom = e.target.value as TradeResourceId;
                            setTradeFrom(nextFrom);
                            if (nextFrom === safeTradeTo) {
                              const alt =
                                availableTradeResources.find((r) => r !== nextFrom) ?? 'stone';
                              setTradeTo(alt);
                            }
                          }}
                          className="w-full rounded-sm border border-[#2b384c] bg-[#080c12] px-1.5 py-1.5 font-mono text-[11px] text-slate-100 focus:outline-none focus:border-emerald-500"
                        >
                          {availableTradeResources.map((r) => (
                            <option key={r} value={r}>
                              {RESOURCES[r].name} ({Math.floor(planet.resources[r])})
                            </option>
                          ))}
                        </select>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          setTradeFrom(safeTradeTo);
                          setTradeTo(safeTradeFrom);
                        }}
                        className="h-8 w-8 rounded-sm border border-[#2b384c] bg-[#080c12] hover:bg-[#141d2b] text-emerald-400 flex items-center justify-center transition-colors"
                        title="Inverter recursos"
                      >
                        <ArrowRightLeft className="h-3.5 w-3.5" />
                      </button>

                      <div>
                        <label className="block font-mono text-[9px] uppercase text-slate-500 mb-1">
                          Receber (+{tradeOutput})
                        </label>
                        <select
                          value={safeTradeTo}
                          onChange={(e) => setTradeTo(e.target.value as TradeResourceId)}
                          className="w-full rounded-sm border border-[#2b384c] bg-[#080c12] px-1.5 py-1.5 font-mono text-[11px] text-slate-100 focus:outline-none focus:border-emerald-500"
                        >
                          {availableTradeResources
                            .filter((r) => r !== safeTradeFrom)
                            .map((r) => (
                              <option key={r} value={r}>
                                {RESOURCES[r].name} ({Math.floor(planet.resources[r])})
                              </option>
                            ))}
                        </select>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={!canExecuteSelectedTrade}
                      onClick={() => tradeResources(safeTradeFrom, safeTradeTo, tradeAmount)}
                      className={`w-full py-2 px-3 rounded-sm border font-mono text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 transition-colors ${
                        canExecuteSelectedTrade
                          ? 'border-emerald-400 bg-emerald-500 hover:bg-emerald-400 text-[#090d14] cursor-pointer'
                          : 'border-[#222c3c] bg-[#080c12] text-slate-500 cursor-not-allowed'
                      }`}
                    >
                      <ArrowRightLeft className="h-3.5 w-3.5" />
                      <span>
                        -{tradeAmount} {RESOURCES[safeTradeFrom].name} → +{tradeOutput}{' '}
                        {RESOURCES[safeTradeTo].name}
                      </span>
                    </button>

                    {currentEra < 4 && (
                      <div className="font-mono text-[9px] text-slate-500 text-center">
                        {currentEra < 3
                          ? 'Era 3 libera Cobre, Ferro e Aço • Era 4 libera Ouro e Diamante.'
                          : 'Evolua para Era 4 para negociar Ouro e Diamante.'}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Production Breakdown */}
              {projected && Object.keys(buildingDef.baseProduction).length > 0 && (
                <div className="rounded-sm border border-[#222c3c] bg-[#080c12]/80 p-2.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-slate-400">
                      Produção
                    </span>
                    <span
                      className={`font-mono text-[10px] font-bold ${
                        efficiencyPct >= 100
                          ? 'text-emerald-400'
                          : planet.energy.hasDeficit && energyEff < 1
                            ? 'text-red-400'
                            : 'text-amber-400'
                      }`}
                    >
                      Eficiência {efficiencyPct}%
                    </span>
                  </div>

                  {(
                    Object.entries(buildingDef.baseProduction) as [
                      ResourceId,
                      number | undefined,
                    ][]
                  ).map(([resId, baseAmt]) => {
                    if (!baseAmt) return null;
                    const resDef = RESOURCES[resId];
                    const rawTotal = projected.production[resId] ?? baseAmt;
                    const effectiveRate = rawTotal * combinedEff;

                    return (
                      <div
                        key={resId}
                        className="space-y-1 border-t border-[#1c2535] pt-2 font-mono text-[11px] tabular-nums"
                      >
                        <div className="flex justify-between text-slate-300">
                          <span>Base ({resDef.name})</span>
                          <span>+{baseAmt.toFixed(2)}/s</span>
                        </div>

                        {projected.sameTerrainBonus > 0 && (
                          <div className="flex justify-between text-emerald-400/90">
                            <span>Bônus de terreno</span>
                            <span>+{projected.sameTerrainBonus.toFixed(2)}/s</span>
                          </div>
                        )}

                        {projected.adjacencyBonus > 0 && (
                          <div className="flex justify-between text-emerald-400/90">
                            <span>
                              Adjacência ({projected.adjacencyNeighbors}{' '}
                              {projected.adjacencyNeighbors === 1 ? 'vizinho' : 'vizinhos'})
                            </span>
                            <span>+{projected.adjacencyBonus.toFixed(2)}/s</span>
                          </div>
                        )}

                        <div className="flex justify-between text-slate-400">
                          <span>Mão de obra</span>
                          <span>×{laborEff.toFixed(2)}</span>
                        </div>

                        {buildingDef.energyConsumption && buildingDef.energyConsumption > 0 && (
                          <div
                            className={`flex justify-between ${
                              energyEff < 1 ? 'text-red-400 font-bold' : 'text-sky-400'
                            }`}
                          >
                            <span>Rede Elétrica</span>
                            <span>×{energyEff.toFixed(2)}</span>
                          </div>
                        )}

                        <div className="flex justify-between pt-1.5 border-t border-[#1c2535] text-xs font-bold text-emerald-400">
                          <span>Produção Efetiva</span>
                          <span>+{effectiveRate.toFixed(2)}/s</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Demolish Action */}
              {refund && (
                <div className="pt-3 border-t border-[#1c2535] space-y-2">
                  <div className="flex items-center justify-between gap-2 text-[10px] font-mono text-slate-400">
                    <span className="uppercase tracking-wider shrink-0">Reembolso (50%)</span>
                    <div className="flex flex-wrap justify-end items-center gap-1 tabular-nums text-slate-300">
                      {(Object.entries(refund) as [ResourceId, number | undefined][]).map(
                        ([resId, amount]) => {
                          if (!amount) return null;
                          return (
                            <span
                              key={resId}
                              className="rounded-sm border border-[#222c3c] bg-[#080c12] px-1.5 py-0.5"
                            >
                              +{amount} {RESOURCES[resId].name}
                            </span>
                          );
                        }
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => demolishAt(tile.x, tile.y)}
                    className="w-full py-2 px-3 rounded-sm border border-red-500/60 bg-red-950/30 hover:bg-red-950/60 hover:border-red-400 text-red-300 font-mono text-xs font-bold flex items-center justify-center gap-2 transition-colors"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Demolir Estrutura</span>
                  </button>
                </div>
              )}
            </section>
          ) : (
            <section className="p-3.5 space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="font-mono text-[10px] font-bold uppercase tracking-widest text-slate-400 flex items-center gap-1.5">
                  <Hammer className="h-3.5 w-3.5 text-[#d4a359]" />
                  <span>Construção Rápida</span>
                </h3>
                <span className="font-mono text-[10px] text-slate-500">
                  {allowedBuildings.length}{' '}
                  {allowedBuildings.length === 1 ? 'opção' : 'opções'}
                </span>
              </div>

              {allowedBuildings.length === 0 ? (
                <div className="rounded-sm border border-[#222c3c] bg-[#080c12]/70 p-3 text-xs text-slate-500 leading-relaxed">
                  Nenhuma estrutura desbloqueada na Era {currentEra} pode ser construída neste terreno.
                </div>
              ) : (
                <div className="space-y-2">
                  {allowedBuildings.map((b) => {
                    const placement = canPlaceBuilding(planet, tile.x, tile.y, b.id, currentEra);
                    const atLimit =
                      b.maxPerPlanet !== undefined &&
                      countBuildingType(planet, b.id) >= b.maxPerPlanet;
                    const canBuild = placement.valid;
                    const preview = getProjectedBuildingProduction(
                      planet,
                      tile.x,
                      tile.y,
                      b.id
                    );
                    const previewEntries = Object.entries(preview.production) as [
                      ResourceId,
                      number | undefined,
                    ][];
                    const costEntries = Object.entries(b.cost) as [
                      ResourceId,
                      number | undefined,
                    ][];

                    return (
                      <button
                        key={b.id}
                        type="button"
                        disabled={!canBuild}
                        title={placement.reason}
                        onClick={() => placeBuilding(tile.x, tile.y, b.id)}
                        className={`w-full text-left p-2.5 rounded-sm border transition-colors ${
                          canBuild
                            ? 'border-[#2b384c] bg-[#0d131d]/90 hover:bg-[#141d2b] hover:border-[#d4a359]/70 cursor-pointer'
                            : 'border-[#1c2535] bg-[#080c12]/60 opacity-55 cursor-not-allowed'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 mb-1.5">
                          <div className="flex items-center gap-2 min-w-0">
                            <span style={{ color: b.accentHex }}>
                              <BuildingIcon id={b.id} className="h-3.5 w-3.5" />
                            </span>
                            <span className="text-xs font-bold text-slate-100 truncate">
                              {b.name}
                            </span>
                          </div>

                          {!canBuild && placement.reason && !placement.reason.includes('Recursos') ? (
                            <span className="font-mono text-[9px] text-amber-400 truncate max-w-[140px] shrink-0">
                              {placement.reason}
                            </span>
                          ) : b.energyOutput ? (
                            <span className="font-mono text-[10px] text-sky-300 font-bold tabular-nums shrink-0">
                              +{b.energyOutput} MW
                            </span>
                          ) : b.housingBonus > 0 ? (
                            <span className="font-mono text-[10px] text-sky-400 tabular-nums shrink-0">
                              +{b.housingBonus} Hab.
                            </span>
                          ) : (
                            previewEntries.map(([resId, rate]) =>
                              rate ? (
                                <span
                                  key={resId}
                                  className="font-mono text-[10px] text-emerald-400 tabular-nums shrink-0"
                                >
                                  +{rate.toFixed(2)}/s {RESOURCES[resId].name}
                                </span>
                              ) : null
                            )
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-1 font-mono text-[10px] tabular-nums">
                          {costEntries.map(([resId, amount]) => {
                            if (!amount) return null;
                            const enough = planet.resources[resId] >= amount;
                            return (
                              <span
                                key={resId}
                                className={`rounded-sm border px-1.5 py-0.5 ${
                                  enough
                                    ? 'border-[#222c3c] bg-[#080c12] text-slate-300'
                                    : 'border-red-500/45 bg-red-950/35 text-red-300'
                                }`}
                              >
                                {amount} {RESOURCES[resId].name}
                              </span>
                            );
                          })}
                          {b.energyConsumption && (
                            <span className="rounded-sm border border-[#d4a359]/35 bg-[#d4a359]/10 px-1.5 py-0.5 text-[#e8c27d]">
                              -{b.energyConsumption} MW
                            </span>
                          )}
                          {atLimit && <span className="ml-auto text-red-400">Limite</span>}
                          {!atLimit &&
                            (preview.sameTerrainBonus > 0 || preview.adjacencyBonus > 0) && (
                              <span className="ml-auto text-[#e8c27d]">Bônus ativo!</span>
                            )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>
          )}
        </div>
      </aside>
    );
  }

  // =========================================================================
  // VIEW F — Painel de Inteligência (intelDrawerOpen === true)
  // =========================================================================
  const { population, energy } = planet;
  const efficiencyPct = Math.round(population.efficiency * 100);
  const foodRate = planet.productionRates.food;
  const showFoodWarning = population.isStarving || foodRate < -0.005;
  const captain = planet.units.find((u) => u.isCaptain) ?? null;
  const completedMilestones = milestones.filter((m) => m.done).length;

  const energyLoadPct =
    energy.produced > 0
      ? Math.min(100, Math.round((energy.consumed / energy.produced) * 100))
      : energy.consumed > 0
        ? 100
        : 0;

  const chronicleItems =
    planet.chronicle.length >= 2 &&
    (planet.chronicle[0]?.tick ?? 0) <
      (planet.chronicle[planet.chronicle.length - 1]?.tick ?? 0)
      ? [...planet.chronicle].reverse()
      : planet.chronicle;

  const summaryBuildings: { id: BuildingId; label: string; count: number; color: string }[] =
    currentEra >= 3
      ? [
          {
            id: 'power_plant',
            label: 'Usinas',
            count: buildingCounts.power_plant,
            color: 'text-sky-400',
          },
          {
            id: 'steelworks',
            label: 'Siderúrg.',
            count: buildingCounts.steelworks,
            color: 'text-cyan-400',
          },
          {
            id: 'skyscraper',
            label: 'Arranha-C.',
            count: buildingCounts.skyscraper,
            color: 'text-blue-400',
          },
          {
            id: 'copper_mine',
            label: 'M. Cobre',
            count: buildingCounts.copper_mine,
            color: 'text-orange-400',
          },
          {
            id: 'iron_mine',
            label: 'M. Ferro',
            count: buildingCounts.iron_mine,
            color: 'text-slate-300',
          },
          {
            id: 'apartment',
            label: 'Prédios',
            count: buildingCounts.apartment,
            color: 'text-sky-300',
          },
        ]
      : [
          {
            id: 'cabin',
            label: 'Cabanas',
            count: buildingCounts.cabin,
            color: 'text-yellow-400',
          },
          {
            id: 'lumber_mill',
            label: 'Serrarias',
            count: buildingCounts.lumber_mill,
            color: 'text-amber-400',
          },
          {
            id: 'quarry',
            label: 'Pedreiras',
            count: buildingCounts.quarry,
            color: 'text-slate-300',
          },
          {
            id: 'rural_house',
            label: 'C. Rurais',
            count: buildingCounts.rural_house,
            color: 'text-amber-300',
          },
          {
            id: 'farm',
            label: 'Fazendas',
            count: buildingCounts.farm,
            color: 'text-lime-400',
          },
          {
            id: 'market',
            label: 'Mercados',
            count: buildingCounts.market,
            color: 'text-emerald-400',
          },
        ];

  return (
    <aside className={DRAWER_CLASS}>
      {/* Header */}
      <div className="px-3.5 py-2.5 border-b border-[#222c3c] bg-[#0d131d]/85 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <ScrollText className="h-3.5 w-3.5 text-[#d4a359] shrink-0" />
          <h2 className="font-mono text-xs font-bold uppercase tracking-[0.15em] text-slate-100 truncate">
            Intel &amp; Crônica
          </h2>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="font-mono text-[10px] text-slate-500 tabular-nums">
            {planet.gridWidth}×{planet.gridHeight}
          </span>
          <button
            type="button"
            onClick={onCloseIntelDrawer}
            className="h-6 w-6 rounded-sm border border-[#222c3c] bg-[#080c12] hover:border-[#d4a359]/60 hover:text-[#e8c27d] text-slate-400 flex items-center justify-center transition-colors"
            title="Fechar Painel de Inteligência [L / Esc]"
            aria-label="Fechar painel de inteligência"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto divide-y divide-[#1c2535]">
        {/* Resumo da Nação */}
        <section className="p-3.5 space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="font-mono text-[10px] font-bold uppercase tracking-widest text-slate-400 flex items-center gap-1.5">
              <Building2 className="h-3.5 w-3.5 text-[#d4a359]" />
              <span>Resumo da Nação</span>
            </h3>
            <span className="font-mono text-[10px] text-emerald-400 font-bold tabular-nums">
              PIB {Math.floor(planet.nation.gdp).toLocaleString('pt-BR')}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-1.5 font-mono">
            {summaryBuildings.map((item) => (
              <div
                key={item.id}
                className="rounded-sm border border-[#222c3c] bg-[#080c12]/80 p-1.5 text-center"
              >
                <div className={`mx-auto mb-0.5 flex justify-center ${item.color}`}>
                  <BuildingIcon id={item.id} className="h-3.5 w-3.5" />
                </div>
                <div className="text-sm font-bold tabular-nums text-slate-100 leading-none">
                  {item.count}
                </div>
                <div className="text-[9px] uppercase text-slate-500 mt-0.5 truncate">
                  {item.label}
                </div>
              </div>
            ))}
          </div>

          {/* Energy Balance */}
          <div
            className={`rounded-sm border p-2 space-y-1.5 font-mono text-[11px] tabular-nums ${
              energy.hasDeficit
                ? 'border-red-500/70 bg-red-950/35'
                : 'border-sky-500/30 bg-sky-950/20'
            }`}
          >
            <div className="flex items-center justify-between">
              <span
                className={`inline-flex items-center gap-1 font-bold text-[10px] uppercase ${
                  energy.hasDeficit ? 'text-red-300' : 'text-sky-300'
                }`}
              >
                <Zap className="h-3 w-3" />
                <span>{energy.hasDeficit ? 'APAGÃO ELÉTRICO' : 'Rede Elétrica'}</span>
              </span>
              <span className={energy.hasDeficit ? 'text-red-200 font-bold' : 'text-sky-200 font-bold'}>
                {energy.produced} / {energy.consumed} MW
              </span>
            </div>
            <div className="h-1.5 w-full rounded-sm bg-[#161f2e] overflow-hidden">
              <div
                className={`h-full transition-all duration-200 ${
                  energy.hasDeficit ? 'bg-red-500' : 'bg-sky-400'
                }`}
                style={{ width: `${energyLoadPct}%` }}
              />
            </div>
            <div className="flex justify-between text-[9px] text-slate-400">
              <span>Saldo: {energy.net >= 0 ? `+${energy.net}` : energy.net} MW</span>
              <span>Eficiência: {Math.round(energy.efficiency * 100)}%</span>
            </div>
          </div>

          {/* Population & Army */}
          <div className="rounded-sm border border-[#222c3c] bg-[#080c12]/80 p-2.5 space-y-1.5 font-mono text-[11px] tabular-nums">
            <div className="flex justify-between">
              <span className="text-slate-400">População / Habitação</span>
              <span className="font-bold text-slate-100">
                {population.current} / {population.housingCap}
              </span>
            </div>
            <div className="flex justify-between text-[10px]">
              <span className="text-sky-300">Crianças: {population.childrenCount}</span>
              <span className="text-emerald-300">Adultos: {population.adultsCount}</span>
              <span className="text-slate-400">Idosos: {population.eldersCount}</span>
            </div>
            <div className="flex justify-between pt-1 border-t border-[#1c2535]">
              <span className="text-slate-400">Eficiência Trabalho</span>
              <span
                className={
                  efficiencyPct >= 100
                    ? 'text-emerald-400 font-bold'
                    : 'text-amber-400 font-bold'
                }
              >
                {population.workersAllocated}/{population.workersRequired} ({efficiencyPct}%)
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Exército / Capitão</span>
              <span className="text-slate-200">
                {population.militaryCount} Tropas •{' '}
                <span className={captain ? 'text-[#f2d399] font-bold' : 'text-slate-500'}>
                  {captain ? `★ ${captain.name}` : 'Sem Capitão'}
                </span>
              </span>
            </div>
          </div>

          {showFoodWarning && (
            <div className="flex items-start gap-2 rounded-sm border border-red-500/60 bg-red-950/40 p-2 text-[11px] text-red-200 leading-snug">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-red-400" />
              <span>
                {population.isStarving ? (
                  <>
                    <strong>Fome na civilização!</strong> Alimento zerado (consumo{' '}
                    {population.foodConsumptionPerTick.toFixed(1)}/s). Construa Fazendas ou
                    compre no Mercado.
                  </>
                ) : (
                  <>
                    <strong>Saldo alimentar negativo ({foodRate.toFixed(1)}/s).</strong>{' '}
                    Construa Fazendas em Solo Fértil para estabilizar o estoque.
                  </>
                )}
              </span>
            </div>
          )}
        </section>

        {/* Marcos da Etapa 4 */}
        <section className="p-3.5 space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="font-mono text-[10px] font-bold uppercase tracking-widest text-slate-400">
              Marcos da Etapa 4
            </h3>
            <span className="font-mono text-[10px] font-bold tabular-nums text-[#e8c27d]">
              {completedMilestones}/{milestones.length}
            </span>
          </div>

          <div className="rounded-sm border border-[#222c3c] bg-[#080c12]/80 p-2.5 space-y-2">
            {milestones.map((item) => (
              <div key={item.id} className="flex items-start gap-2 text-[11px] leading-snug">
                {item.done ? (
                  <CheckSquare className="h-3.5 w-3.5 text-emerald-400 shrink-0 mt-0.5" />
                ) : (
                  <Square className="h-3.5 w-3.5 text-slate-600 shrink-0 mt-0.5" />
                )}
                <span className={item.done ? 'text-slate-500 line-through' : 'text-slate-200'}>
                  {item.label}
                </span>
              </div>
            ))}
          </div>
        </section>

        {/* 5 Países Rivais */}
        <section className="p-3.5 space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="font-mono text-[10px] font-bold uppercase tracking-widest text-rose-300 flex items-center gap-1.5">
              <Flag className="h-3.5 w-3.5 text-rose-400" />
              <span>Países Rivais</span>
            </h3>
            <span className="font-mono text-[10px] text-slate-400 tabular-nums">
              {planet.enemyStructures.length} bases
            </span>
          </div>

          <div className="space-y-1">
            {planet.factions.map((fac) => {
              const facStructure = planet.enemyStructures.find(
                (st) => st.factionId === fac.id
              );
              return (
                <button
                  key={fac.id}
                  type="button"
                  disabled={!facStructure}
                  onClick={() => {
                    if (!facStructure) return;
                    selectUnits([]);
                    selectTile(null);
                    selectEnemyStructure(facStructure.id);
                    focusCameraOn(facStructure.x + 0.5, facStructure.y + 0.5);
                  }}
                  className={`w-full text-left rounded-sm border border-[#222c3c] bg-[#080c12]/80 px-2 py-1.5 flex items-center justify-between gap-2 transition-colors ${
                    facStructure
                      ? 'hover:border-rose-500/60 hover:bg-rose-950/20 cursor-pointer'
                      : 'opacity-75 cursor-default'
                  }`}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className="h-2.5 w-2.5 rounded-sm shrink-0 border border-white/20"
                      style={{ backgroundColor: fac.colorHex }}
                    />
                    <div className="min-w-0">
                      <div className="text-[11px] font-bold text-slate-200 truncate">
                        {fac.name}
                      </div>
                      <div className="font-mono text-[9px] text-slate-500 truncate">
                        {fac.biomeHint}
                      </div>
                    </div>
                  </div>
                  <span
                    className={`rounded-sm border px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase shrink-0 ${
                      fac.defeated
                        ? 'border-emerald-500/40 bg-emerald-950/40 text-emerald-300'
                        : 'border-rose-500/40 bg-rose-950/40 text-rose-300'
                    }`}
                  >
                    {fac.defeated ? 'Derrotada' : 'Ativa'}
                  </span>
                </button>
              );
            })}
          </div>

          {planet.enemyStructures.length > 0 ? (
            <div className="space-y-1 pt-1">
              {planet.enemyStructures.map((st) => {
                const fac = planet.factions.find((f) => f.id === st.factionId);
                const pct = Math.max(
                  0,
                  Math.min(100, Math.round((st.hp / Math.max(1, st.maxHp)) * 100))
                );
                return (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => {
                      selectUnits([]);
                      selectTile(null);
                      selectEnemyStructure(st.id);
                      focusCameraOn(st.x + 0.5, st.y + 0.5);
                    }}
                    className="w-full text-left rounded-sm border border-[#1c2535] bg-[#0d131d]/70 hover:border-rose-500/60 hover:bg-rose-950/25 px-2 py-1.5 transition-colors flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className="h-2 w-2 rounded-sm shrink-0"
                        style={{ backgroundColor: fac?.colorHex ?? '#f43f5e' }}
                      />
                      <span className="font-mono text-[10px] font-semibold text-slate-200 truncate">
                        {st.name}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0 font-mono text-[10px] tabular-nums">
                      <span className="text-rose-400 font-bold">{pct}% HP</span>
                      <Crosshair className="h-3 w-3 text-slate-400" />
                    </div>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="rounded-sm border border-emerald-500/40 bg-emerald-950/25 p-2 font-mono text-[10px] text-emerald-300 text-center">
              Todas as ameaças rivais foram eliminadas!
            </div>
          )}
        </section>

        {/* Crônica da Civilização */}
        <section className="p-3.5 space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="font-mono text-[10px] font-bold uppercase tracking-widest text-slate-300 flex items-center gap-1.5">
              <ScrollText className="h-3.5 w-3.5 text-[#d4a359]" />
              <span>Crônica da Civilização</span>
            </h3>
            <span className="font-mono text-[10px] text-slate-500 tabular-nums">
              {chronicleItems.length} eventos
            </span>
          </div>

          <div className="max-h-52 overflow-y-auto rounded-sm border border-[#222c3c] bg-[#080c12]/80 divide-y divide-[#18202e]">
            {chronicleItems.length === 0 ? (
              <div className="p-3 text-[11px] text-slate-500 leading-relaxed">
                A crônica registrará batalhas, promoções de Capitão, evoluções de Era,
                casamentos, nascimentos e depósitos esgotados.
              </div>
            ) : (
              chronicleItems.map((ev) => {
                const badge = CHRONICLE_BADGE_META[ev.kind];
                return (
                  <div key={ev.id} className="p-2 flex items-start gap-2 text-[11px]">
                    <span
                      className={`rounded-sm border px-1 py-0.5 font-mono text-[10px] leading-none shrink-0 mt-0.5 ${badge.badgeClass}`}
                      title={badge.label}
                    >
                      {badge.symbol}
                    </span>
                    <div className="min-w-0 flex-1 leading-snug">
                      <div className="text-slate-200">{ev.message}</div>
                      <div className="font-mono text-[9px] text-slate-500 mt-0.5 tabular-nums">
                        TICK #{ev.tick}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>

        {/* Controles RTS */}
        <section className="p-3.5">
          <div className="flex items-center gap-1.5 mb-2">
            <Keyboard className="h-3.5 w-3.5 text-slate-400" />
            <h3 className="font-mono text-[10px] font-bold uppercase tracking-widest text-slate-400">
              Atalhos Táticos
            </h3>
          </div>

          <div className="rounded-sm border border-[#222c3c] bg-[#080c12]/80 p-2.5 space-y-1 text-[11px]">
            <div className="flex justify-between gap-2">
              <span className="font-mono text-[#e8c27d]">B / 1–9 / X</span>
              <span className="text-slate-400 text-right">Construir / Demolir</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="font-mono text-[#e8c27d]">T / L / H</span>
              <span className="text-slate-400 text-right">Tech / Intel / Prefeitura</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="font-mono text-[#e8c27d]">I / E / C</span>
              <span className="text-slate-400 text-right">Ociosos / Exérc. / Capitão</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="font-mono text-[#e8c27d]">Arrastar Esq.</span>
              <span className="text-slate-400 text-right">Caixa de seleção</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="font-mono text-[#e8c27d]">Botão Direito</span>
              <span className="text-slate-400 text-right">Coletar / Atacar / Mover</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="font-mono text-[#e8c27d]">WASD / Espaço</span>
              <span className="text-slate-400 text-right">Câmera / Pausar</span>
            </div>
          </div>
        </section>
      </div>
    </aside>
  );
}
