import { BUILDINGS, GAME_CONSTANTS, WALL_LEVELS } from '../data/buildings';
import { DEFAULT_SETTINGS, DIFFICULTIES } from '../data/difficulty';
import { createEmptyResourceRecord, RESOURCE_LIST } from '../data/resources';
import { TECHS } from '../data/tech';
import { generateAppearance, UNITS } from '../data/units';
import type {
  BuildingId,
  BuildingInstance,
  ChronicleEvent,
  CitizenAppearance,
  CitizenUnit,
  DifficultyId,
  EnemyRole,
  EnemyStructure,
  EnemyUnit,
  EraId,
  GameSettings,
  GameStatus,
  GameStoreState,
  Gender,
  HairStyle,
  LifeStage,
  NationalEconomyState,
  PlanetState,
  ResourceId,
  RivalFaction,
  SaveSnapshotV4,
  TaxRateId,
  TechId,
  TerrainType,
  TileCoord,
  TileState,
  UnitRole,
  UnitTask,
} from '../types/game';
import { recalculatePlanetMetrics } from './simulation';

const VALID_TERRAINS = new Set<TerrainType>([
  'plains',
  'forest',
  'rock',
  'water',
  'fertile',
  'desert',
  'tundra',
  'swamp',
  'copper_ore',
  'iron_ore',
  'gold_ore',
  'diamond_ore',
]);

const VALID_BUILDINGS = new Set<BuildingId>(Object.keys(BUILDINGS) as BuildingId[]);
const VALID_ROLES = new Set<UnitRole>(Object.keys(UNITS) as UnitRole[]);
const VALID_ENEMY_ROLES = new Set<EnemyRole>([
  'raider',
  'enemy_soldier',
  'enemy_cavalry',
  'warlord',
]);
const VALID_TASKS = new Set<UnitTask>([
  'idle',
  'moving',
  'gathering',
  'returning',
  'farming',
  'attacking',
  'fleeing',
]);
const VALID_STAGES = new Set<LifeStage>(['child', 'adult', 'elder']);
const VALID_HAIR_STYLES = new Set<HairStyle>([
  'short',
  'spiky',
  'beard',
  'balding',
  'long',
  'bun',
  'ponytail',
  'bob',
]);
const VALID_RESOURCES = new Set<ResourceId>(RESOURCE_LIST.map((r) => r.id));
const VALID_TAX_RATES = new Set<TaxRateId>(['low', 'balanced', 'high']);
const VALID_TECHS = new Set<TechId>(Object.keys(TECHS) as TechId[]);
const VALID_DIFFICULTIES = new Set<DifficultyId>(Object.keys(DIFFICULTIES) as DifficultyId[]);
const VALID_STATUSES = new Set<GameStatus>(['playing', 'victory', 'defeat']);
const VALID_CHRONICLE_KINDS = new Set<ChronicleEvent['kind']>([
  'birth',
  'marriage',
  'death',
  'era',
  'depleted',
  'recruit',
  'trade',
  'combat',
  'captain',
  'tech',
  'expansion',
  'info',
]);

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function finiteNum(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

function validateCoord(v: unknown, maxW: number, maxH: number): TileCoord | null {
  if (!isRecord(v)) return null;
  const x = v.x;
  const y = v.y;
  if (
    typeof x !== 'number' ||
    typeof y !== 'number' ||
    !Number.isInteger(x) ||
    !Number.isInteger(y)
  ) {
    return null;
  }
  if (x < 0 || y < 0 || x >= maxW || y >= maxH) return null;
  return { x, y };
}

function validateBuilding(v: unknown): BuildingInstance | null {
  if (v === null || v === undefined) return null;
  if (!isRecord(v)) return null;
  if (typeof v.id !== 'string' || !VALID_BUILDINGS.has(v.type as BuildingId)) {
    return null;
  }
  const type = v.type as BuildingId;
  const def = BUILDINGS[type];
  const level = Math.max(1, Math.floor(finiteNum(v.level, 1)));
  const defaultMaxHp =
    type === 'wall' ? (WALL_LEVELS[level]?.maxHp ?? def.maxHp) : def.maxHp;
  const maxHp = Math.max(1, finiteNum(v.maxHp, defaultMaxHp));
  const hp = Math.max(0, Math.min(maxHp, finiteNum(v.hp, maxHp)));

  const inst: BuildingInstance = {
    id: v.id,
    type,
    builtAtTick: Math.max(0, Math.floor(finiteNum(v.builtAtTick, 0))),
    level,
    hp,
    maxHp,
  };
  if (typeof v.attackCooldownTimer === 'number' && Number.isFinite(v.attackCooldownTimer)) {
    inst.attackCooldownTimer = Math.max(0, v.attackCooldownTimer);
  }
  return inst;
}

function validateAppearance(
  v: unknown,
  gender: Gender,
  fallbackSeed: number
): CitizenAppearance {
  const fb = generateAppearance(gender, fallbackSeed);
  if (!isRecord(v)) return fb;
  return {
    skinTone: typeof v.skinTone === 'string' ? v.skinTone : fb.skinTone,
    hairColor: typeof v.hairColor === 'string' ? v.hairColor : fb.hairColor,
    hairStyle: VALID_HAIR_STYLES.has(v.hairStyle as HairStyle)
      ? (v.hairStyle as HairStyle)
      : fb.hairStyle,
    tunicColor: typeof v.tunicColor === 'string' ? v.tunicColor : fb.tunicColor,
    accentColor: typeof v.accentColor === 'string' ? v.accentColor : fb.accentColor,
  };
}

function validateUnit(
  v: unknown,
  gridWidth: number,
  gridHeight: number,
  idx: number
): CitizenUnit | null {
  if (!isRecord(v)) return null;
  if (typeof v.id !== 'string' || typeof v.name !== 'string') return null;
  const gender: Gender = v.gender === 'F' ? 'F' : 'M';
  const role: UnitRole = VALID_ROLES.has(v.role as UnitRole)
    ? (v.role as UnitRole)
    : 'villager';
  const def = UNITS[role];
  const age = Math.max(0, finiteNum(v.age, 20));
  const maxAge = Math.max(30, finiteNum(v.maxAge, 72));
  const lifeStage: LifeStage = VALID_STAGES.has(v.lifeStage as LifeStage)
    ? (v.lifeStage as LifeStage)
    : age < GAME_CONSTANTS.CHILD_TO_ADULT_AGE
      ? 'child'
      : age >= GAME_CONSTANTS.ADULT_TO_ELDER_AGE
        ? 'elder'
        : 'adult';

  const maxHp = Math.max(1, finiteNum(v.maxHp, def.maxHp));
  const hp = Math.max(1, Math.min(maxHp, finiteNum(v.hp, maxHp)));

  let parentIds: [string, string] | null = null;
  if (
    Array.isArray(v.parentIds) &&
    v.parentIds.length === 2 &&
    typeof v.parentIds[0] === 'string' &&
    typeof v.parentIds[1] === 'string'
  ) {
    parentIds = [v.parentIds[0], v.parentIds[1]];
  }

  const pref = v.preferredResourceType;
  const validPref =
    pref === 'wood' ||
    pref === 'stone' ||
    pref === 'food' ||
    pref === 'copper' ||
    pref === 'iron' ||
    pref === 'gold' ||
    pref === 'diamond'
      ? pref
      : null;

  const carryingResource = VALID_RESOURCES.has(v.carryingResource as ResourceId)
    ? (v.carryingResource as ResourceId)
    : null;

  return {
    id: v.id,
    name: v.name,
    gender,
    role,
    appearance: validateAppearance(v.appearance, gender, idx * 97 + 13),
    isCaptain: Boolean(v.isCaptain),
    kills: Math.max(0, Math.floor(finiteNum(v.kills, 0))),
    hp,
    maxHp,
    attackCooldownTimer: Math.max(0, finiteNum(v.attackCooldownTimer, 0)),
    idleTimer: Math.max(0, finiteNum(v.idleTimer, 0)),
    x: Math.max(0, Math.min(gridWidth - 0.05, finiteNum(v.x, gridWidth / 2))),
    y: Math.max(0, Math.min(gridHeight - 0.05, finiteNum(v.y, gridHeight / 2))),
    targetX: typeof v.targetX === 'number' && Number.isFinite(v.targetX) ? v.targetX : null,
    targetY: typeof v.targetY === 'number' && Number.isFinite(v.targetY) ? v.targetY : null,
    task: VALID_TASKS.has(v.task as UnitTask) ? (v.task as UnitTask) : 'idle',
    targetResourceTile: validateCoord(v.targetResourceTile, gridWidth, gridHeight),
    preferredResourceType: validPref,
    targetEnemyId: typeof v.targetEnemyId === 'string' ? v.targetEnemyId : null,
    targetStructureId: typeof v.targetStructureId === 'string' ? v.targetStructureId : null,
    carryingResource,
    carryingAmount: Math.max(0, finiteNum(v.carryingAmount, 0)),
    gatherProgress: Math.max(0, finiteNum(v.gatherProgress, 0)),
    age,
    maxAge,
    lifeStage,
    spouseId: typeof v.spouseId === 'string' ? v.spouseId : null,
    childrenIds: Array.isArray(v.childrenIds)
      ? v.childrenIds.filter((c): c is string => typeof c === 'string')
      : [],
    parentIds,
    birthCooldown: Math.max(0, Math.floor(finiteNum(v.birthCooldown, 0))),
  };
}

function validateSettings(v: unknown): GameSettings {
  if (!isRecord(v)) return { ...DEFAULT_SETTINGS };
  return {
    difficulty: VALID_DIFFICULTIES.has(v.difficulty as DifficultyId)
      ? (v.difficulty as DifficultyId)
      : DEFAULT_SETTINGS.difficulty,
    autonomousVillagers:
      typeof v.autonomousVillagers === 'boolean'
        ? v.autonomousVillagers
        : DEFAULT_SETTINGS.autonomousVillagers,
    autoFleeVillagers:
      typeof v.autoFleeVillagers === 'boolean'
        ? v.autoFleeVillagers
        : DEFAULT_SETTINGS.autoFleeVillagers,
    showCombatEffects:
      typeof v.showCombatEffects === 'boolean'
        ? v.showCombatEffects
        : DEFAULT_SETTINGS.showCombatEffects,
  };
}

function validateNation(v: unknown): NationalEconomyState {
  if (!isRecord(v)) {
    return {
      taxRate: 'balanced',
      gdp: 0,
      taxGoldPerTick: 0,
      sciencePoints: 0,
      sciencePerTick: 0,
      unlockedTechs: [],
      hasSpaceport: false,
    };
  }
  const unlockedTechs: TechId[] = Array.isArray(v.unlockedTechs)
    ? v.unlockedTechs.filter((t): t is TechId => VALID_TECHS.has(t as TechId))
    : [];
  return {
    taxRate: VALID_TAX_RATES.has(v.taxRate as TaxRateId)
      ? (v.taxRate as TaxRateId)
      : 'balanced',
    gdp: Math.max(0, Math.floor(finiteNum(v.gdp, 0))),
    taxGoldPerTick: Math.max(0, finiteNum(v.taxGoldPerTick, 0)),
    sciencePoints: Math.max(0, finiteNum(v.sciencePoints, 0)),
    sciencePerTick: Math.max(0, finiteNum(v.sciencePerTick, 0)),
    unlockedTechs: Array.from(new Set(unlockedTechs)),
    hasSpaceport: Boolean(v.hasSpaceport),
  };
}

function validatePlanet(raw: unknown): { ok: true; planet: PlanetState } | { ok: false; error: string } {
  if (!isRecord(raw)) {
    return { ok: false, error: 'Estrutura de planeta inválida.' };
  }
  if (typeof raw.id !== 'string' || typeof raw.name !== 'string') {
    return { ok: false, error: 'Planeta sem identificador ou nome válido.' };
  }

  const gridWidth = raw.gridWidth;
  const gridHeight = raw.gridHeight;
  if (
    typeof gridWidth !== 'number' ||
    typeof gridHeight !== 'number' ||
    !Number.isInteger(gridWidth) ||
    !Number.isInteger(gridHeight) ||
    gridWidth < 8 ||
    gridHeight < 8 ||
    gridWidth > 200 ||
    gridHeight > 200
  ) {
    return { ok: false, error: 'Dimensões do mapa inválidas.' };
  }

  if (!Array.isArray(raw.tiles) || raw.tiles.length !== gridHeight) {
    return { ok: false, error: 'Matriz de tiles incompatível com a altura do mapa.' };
  }

  const tiles: TileState[][] = [];
  for (let y = 0; y < gridHeight; y += 1) {
    const rawRow = raw.tiles[y];
    if (!Array.isArray(rawRow) || rawRow.length !== gridWidth) {
      return { ok: false, error: `Linha ${y} do mapa inválida.` };
    }
    const row: TileState[] = [];
    for (let x = 0; x < gridWidth; x += 1) {
      const cell = rawRow[x];
      if (!isRecord(cell) || !VALID_TERRAINS.has(cell.terrain as TerrainType)) {
        return { ok: false, error: `Tile inválido em (${x}, ${y}).` };
      }
      const building = cell.building === null ? null : validateBuilding(cell.building);
      if (cell.building !== null && building === null) {
        return { ok: false, error: `Construção corrompida em (${x}, ${y}).` };
      }
      row.push({
        x,
        y,
        terrain: cell.terrain as TerrainType,
        variant: Math.max(0, Math.floor(finiteNum(cell.variant, 0))),
        resourceAmount: Math.max(0, finiteNum(cell.resourceAmount, 0)),
        maxResourceAmount: Math.max(0, finiteNum(cell.maxResourceAmount, 0)),
        building,
      });
    }
    tiles.push(row);
  }

  const townHallCoord =
    validateCoord(raw.townHallCoord, gridWidth, gridHeight) ?? {
      x: Math.floor(gridWidth / 2),
      y: Math.floor(gridHeight / 2),
    };
  const townHallLevel = Math.max(1, Math.min(4, Math.floor(finiteNum(raw.townHallLevel, 1))));

  const resources = createEmptyResourceRecord();
  if (isRecord(raw.resources)) {
    for (const def of RESOURCE_LIST) {
      resources[def.id] = Math.max(0, finiteNum(raw.resources[def.id], 0));
    }
  }

  const modifiers = createEmptyResourceRecord();
  for (const def of RESOURCE_LIST) {
    const val = isRecord(raw.modifiers) ? raw.modifiers[def.id] : 1;
    modifiers[def.id] = Math.max(0.1, finiteNum(val, 1));
  }

  const units: CitizenUnit[] = [];
  if (Array.isArray(raw.units)) {
    for (let i = 0; i < raw.units.length; i += 1) {
      const u = validateUnit(raw.units[i], gridWidth, gridHeight, i);
      if (u) units.push(u);
    }
  }

  const factions: RivalFaction[] = [];
  if (Array.isArray(raw.factions)) {
    for (const f of raw.factions) {
      if (!isRecord(f) || typeof f.id !== 'string' || typeof f.name !== 'string') continue;
      const tierRaw = Math.floor(finiteNum(f.techTier, 1));
      const techTier: 1 | 2 | 3 = tierRaw >= 3 ? 3 : tierRaw === 2 ? 2 : 1;
      factions.push({
        id: f.id,
        name: f.name,
        colorHex: typeof f.colorHex === 'string' ? f.colorHex : '#ef4444',
        biomeHint: typeof f.biomeHint === 'string' ? f.biomeHint : 'Fronteira',
        description: typeof f.description === 'string' ? f.description : '',
        defeated: Boolean(f.defeated),
        expansionTimer: Math.max(0, Math.floor(finiteNum(f.expansionTimer, 90))),
        outpostsBuilt: Math.max(0, Math.floor(finiteNum(f.outpostsBuilt, 0))),
        raidTimer: Math.max(0, Math.floor(finiteNum(f.raidTimer, 70))),
        techTier,
      });
    }
  }

  const enemyStructures: EnemyStructure[] = [];
  if (Array.isArray(raw.enemyStructures)) {
    for (const s of raw.enemyStructures) {
      if (!isRecord(s) || typeof s.id !== 'string' || typeof s.factionId !== 'string') continue;
      const coord = validateCoord({ x: s.x, y: s.y }, gridWidth, gridHeight);
      if (!coord) continue;
      const kind =
        s.kind === 'citadel' || s.kind === 'outpost' || s.kind === 'raider_camp'
          ? s.kind
          : 'outpost';
      const maxHp = Math.max(10, finiteNum(s.maxHp, 200));
      const hp = Math.max(1, Math.min(maxHp, finiteNum(s.hp, maxHp)));
      const loot: Partial<Record<ResourceId, number>> = {};
      if (isRecord(s.loot)) {
        for (const def of RESOURCE_LIST) {
          const amt = s.loot[def.id];
          if (typeof amt === 'number' && Number.isFinite(amt) && amt > 0) {
            loot[def.id] = amt;
          }
        }
      }
      enemyStructures.push({
        id: s.id,
        factionId: s.factionId,
        kind,
        name: typeof s.name === 'string' ? s.name : 'Fortaleza Rival',
        x: coord.x,
        y: coord.y,
        hp,
        maxHp,
        loot,
        spawnTimer: Math.max(0, Math.floor(finiteNum(s.spawnTimer, 30))),
        maxGarrison: Math.max(1, Math.floor(finiteNum(s.maxGarrison, 3))),
      });
    }
  }

  const enemyUnits: EnemyUnit[] = [];
  if (Array.isArray(raw.enemyUnits)) {
    for (const e of raw.enemyUnits) {
      if (!isRecord(e) || typeof e.id !== 'string' || typeof e.factionId !== 'string') continue;
      const role: EnemyRole = VALID_ENEMY_ROLES.has(e.role as EnemyRole)
        ? (e.role as EnemyRole)
        : 'raider';
      const maxHp = Math.max(10, finiteNum(e.maxHp, 60));
      const hp = Math.max(1, Math.min(maxHp, finiteNum(e.hp, maxHp)));
      enemyUnits.push({
        id: e.id,
        factionId: e.factionId,
        homeStructureId: typeof e.homeStructureId === 'string' ? e.homeStructureId : null,
        role,
        name: typeof e.name === 'string' ? e.name : 'Inimigo',
        x: Math.max(0, Math.min(gridWidth - 0.05, finiteNum(e.x, 10))),
        y: Math.max(0, Math.min(gridHeight - 0.05, finiteNum(e.y, 10))),
        homeX: Math.max(0, Math.min(gridWidth - 0.05, finiteNum(e.homeX, 10))),
        homeY: Math.max(0, Math.min(gridHeight - 0.05, finiteNum(e.homeY, 10))),
        hp,
        maxHp,
        attack: Math.max(1, finiteNum(e.attack, 8)),
        defense: Math.max(0, finiteNum(e.defense, 3)),
        speed: Math.max(0.5, finiteNum(e.speed, 2.5)),
        attackRange: Math.max(0.8, finiteNum(e.attackRange, 1.15)),
        attackCooldownTimer: Math.max(0, finiteNum(e.attackCooldownTimer, 0)),
        aggroRadius: Math.max(2, finiteNum(e.aggroRadius, 6.5)),
        isRaiding: Boolean(e.isRaiding),
        raidTargetTile: validateCoord(e.raidTargetTile, gridWidth, gridHeight),
      });
    }
  }

  const chronicle: ChronicleEvent[] = [];
  if (Array.isArray(raw.chronicle)) {
    for (const ev of raw.chronicle) {
      if (!isRecord(ev) || typeof ev.id !== 'string' || typeof ev.message !== 'string') continue;
      const kind = VALID_CHRONICLE_KINDS.has(ev.kind as ChronicleEvent['kind'])
        ? (ev.kind as ChronicleEvent['kind'])
        : 'info';
      chronicle.push({
        id: ev.id,
        tick: Math.max(0, Math.floor(finiteNum(ev.tick, 0))),
        kind,
        message: ev.message,
      });
    }
  }

  const planet: PlanetState = {
    id: raw.id,
    name: raw.name,
    subtitle: typeof raw.subtitle === 'string' ? raw.subtitle : 'Mundo Natal',
    seed: Math.floor(finiteNum(raw.seed, 202604)),
    gridWidth,
    gridHeight,
    tiles,
    townHallCoord,
    townHallLevel,
    units,
    factions,
    enemyStructures,
    enemyUnits,
    resources,
    productionRates: createEmptyResourceRecord(),
    population: {
      current: units.length,
      housingCap: 6,
      childrenCount: 0,
      adultsCount: 0,
      eldersCount: 0,
      militaryCount: 0,
      idleVillagersCount: 0,
      workersRequired: 0,
      workersAllocated: 0,
      efficiency: 1,
      foodConsumptionPerTick: 0,
      isStarving: false,
    },
    energy: {
      produced: 4,
      consumed: 0,
      net: 4,
      efficiency: 1,
      hasDeficit: false,
    },
    nation: validateNation(raw.nation),
    modifiers,
    chronicle: chronicle.slice(0, GAME_CONSTANTS.MAX_CHRONICLE_EVENTS),
  };

  return { ok: true, planet: recalculatePlanetMetrics(planet) };
}

export function createSaveSnapshot(
  state: Pick<
    GameStoreState,
    | 'tick'
    | 'subTick'
    | 'currentEra'
    | 'gameStatus'
    | 'victoryAcknowledged'
    | 'settings'
    | 'activePlanetId'
    | 'planets'
  >
): SaveSnapshotV4 {
  return {
    version: 4,
    savedAt: new Date().toISOString(),
    tick: state.tick,
    subTick: state.subTick,
    currentEra: state.currentEra,
    gameStatus: state.gameStatus,
    victoryAcknowledged: state.victoryAcknowledged,
    settings: { ...state.settings },
    activePlanetId: state.activePlanetId,
    planets: state.planets,
  };
}

export function serializeSave(
  state: Pick<
    GameStoreState,
    | 'tick'
    | 'subTick'
    | 'currentEra'
    | 'gameStatus'
    | 'victoryAcknowledged'
    | 'settings'
    | 'activePlanetId'
    | 'planets'
  >
): string {
  return JSON.stringify(createSaveSnapshot(state), null, 2);
}

export function parseAndValidateSave(
  rawJson: string
): { ok: true; data: SaveSnapshotV4 } | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { ok: false, error: 'JSON inválido: erro de sintaxe ao ler o arquivo.' };
  }

  if (!isRecord(parsed)) {
    return { ok: false, error: 'Formato de save inválido.' };
  }

  if (parsed.version !== 4) {
    return {
      ok: false,
      error: `Versão de save incompatível (${String(parsed.version)}). Esta edição requer Save v4.`,
    };
  }

  const tick = parsed.tick;
  if (typeof tick !== 'number' || !Number.isFinite(tick) || tick < 0) {
    return { ok: false, error: 'Contador de ticks inválido no save.' };
  }

  const era = parsed.currentEra;
  if (era !== 1 && era !== 2 && era !== 3 && era !== 4 && era !== 5) {
    return { ok: false, error: 'Era inválida no save.' };
  }

  if (!isRecord(parsed.planets)) {
    return { ok: false, error: 'Lista de planetas ausente ou inválida.' };
  }

  const activePlanetId = parsed.activePlanetId;
  if (typeof activePlanetId !== 'string' || !(activePlanetId in parsed.planets)) {
    return { ok: false, error: 'Planeta ativo não encontrado no save.' };
  }

  const planets: Record<string, PlanetState> = {};
  for (const [key, rawPlanet] of Object.entries(parsed.planets)) {
    const res = validatePlanet(rawPlanet);
    if (!res.ok) {
      return { ok: false, error: `Planeta "${key}": ${res.error}` };
    }
    planets[key] = res.planet;
  }

  const gameStatus: GameStatus = VALID_STATUSES.has(parsed.gameStatus as GameStatus)
    ? (parsed.gameStatus as GameStatus)
    : 'playing';

  return {
    ok: true,
    data: {
      version: 4,
      savedAt:
        typeof parsed.savedAt === 'string' ? parsed.savedAt : new Date().toISOString(),
      tick: Math.floor(tick),
      subTick: Math.max(0, Math.floor(finiteNum(parsed.subTick, 0))),
      currentEra: era as EraId,
      gameStatus,
      victoryAcknowledged: Boolean(parsed.victoryAcknowledged),
      settings: validateSettings(parsed.settings),
      activePlanetId,
      planets,
    },
  };
}
