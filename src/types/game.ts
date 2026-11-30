export type EraId = 1 | 2 | 3 | 4 | 5;

export type ResourceId =
  | 'wood'
  | 'stone'
  | 'food'
  | 'copper'
  | 'iron'
  | 'steel'
  | 'gold'
  | 'diamond';

export type ResourceCategory =
  | 'basic'
  | 'subsistence'
  | 'industrial'
  | 'refined'
  | 'economy'
  | 'hightech';

export type ResourceRarity =
  | 'common'
  | 'uncommon'
  | 'rare'
  | 'very_rare'
  | 'legendary';

export interface ResourceDefinition {
  id: ResourceId;
  name: string;
  category: ResourceCategory;
  categoryLabel: string;
  rarity: ResourceRarity;
  rarityLabel: string;
  origin: string;
  unlockEra: EraId;
  accentHex: string;
  badgeClass: string;
}

export type TerrainType =
  | 'plains'
  | 'forest'
  | 'rock'
  | 'water'
  | 'fertile'
  | 'desert'
  | 'tundra'
  | 'swamp'
  | 'copper_ore'
  | 'iron_ore'
  | 'gold_ore'
  | 'diamond_ore';

export type BuildingId =
  | 'town_hall'
  | 'cabin'
  | 'lumber_mill'
  | 'quarry'
  | 'wall'
  | 'watchtower'
  | 'rural_house'
  | 'farm'
  | 'silo'
  | 'mill'
  | 'market'
  | 'copper_mine'
  | 'iron_mine'
  | 'power_plant'
  | 'steelworks'
  | 'apartment'
  | 'skyscraper'
  | 'gold_mine'
  | 'diamond_mine'
  | 'research_lab'
  | 'spaceport';

export interface BuildingDefinition {
  id: BuildingId;
  name: string;
  shortDesc: string;
  era: EraId;
  buildable: boolean;
  isExtractor?: boolean; // Must be placed within EXTRACTOR_PROXIMITY_RADIUS of an existing player building
  maxPerPlanet?: number;
  cost: Partial<Record<ResourceId, number>>;
  allowedTerrains: TerrainType[];
  maxHp: number;
  defense?: number;
  housingBonus: number;
  spawnVillagersOnBuild?: number;
  workersRequired: number;
  energyOutput?: number;
  energyConsumption?: number;
  scienceOutput?: number; // Research points / tick
  isDropOffFor?: ResourceId[];
  baseProduction: Partial<Record<ResourceId, number>>;
  inputConsumption?: Partial<Record<ResourceId, number>>;
  sameTerrainBonus?: {
    terrain: TerrainType;
    resource: ResourceId;
    bonusPerTick: number;
  };
  adjacencyBonus?: {
    terrain?: TerrainType;
    building?: BuildingId;
    resource: ResourceId;
    bonusPerNeighbor: number;
  };
  accentHex: string;
}

export interface BuildingInstance {
  id: string;
  type: BuildingId;
  builtAtTick: number;
  level: number;
  hp: number;
  maxHp: number;
  attackCooldownTimer?: number; // used by watchtower
}

export interface TileState {
  x: number;
  y: number;
  terrain: TerrainType;
  variant: number;
  resourceAmount: number;
  maxResourceAmount: number;
  building: BuildingInstance | null;
}

export type UnitRole =
  | 'villager'
  | 'militia'
  | 'soldier'
  | 'cavalry'
  | 'heavy_infantry'
  | 'heavy_cavalry';

export type UnitCategory = 'civilian' | 'military';
export type Gender = 'M' | 'F';
export type LifeStage = 'child' | 'adult' | 'elder';
export type UnitTask =
  | 'idle'
  | 'moving'
  | 'gathering'
  | 'returning'
  | 'farming'
  | 'attacking'
  | 'fleeing';

export type MaleHairStyle = 'short' | 'spiky' | 'beard' | 'balding';
export type FemaleHairStyle = 'long' | 'bun' | 'ponytail' | 'bob';
export type HairStyle = MaleHairStyle | FemaleHairStyle;

export interface CitizenAppearance {
  skinTone: string;
  hairColor: string;
  hairStyle: HairStyle;
  tunicColor: string;
  accentColor: string;
}

export interface UnitDefinition {
  role: UnitRole;
  name: string;
  category: UnitCategory;
  era: EraId;
  shortDesc: string;
  cost: Partial<Record<ResourceId, number>>;
  maxHp: number;
  speed: number;
  carryCapacity: number;
  gatherRate: number;
  attack: number;
  defense: number;
  attackRange: number;
  attackCooldown: number;
  accentHex: string;
}

export interface CitizenUnit {
  id: string;
  name: string;
  gender: Gender;
  role: UnitRole;
  appearance: CitizenAppearance;
  isCaptain: boolean;
  kills: number;
  hp: number;
  maxHp: number;
  attackCooldownTimer: number;
  idleTimer: number; // seconds spent idle before autonomous villager acts
  // Continuous map position in tile coordinates
  x: number;
  y: number;
  targetX: number | null;
  targetY: number | null;
  task: UnitTask;
  targetResourceTile: TileCoord | null;
  preferredResourceType: 'wood' | 'stone' | 'food' | 'copper' | 'iron' | 'gold' | 'diamond' | null;
  targetEnemyId: string | null;
  targetStructureId: string | null;
  carryingResource: ResourceId | null;
  carryingAmount: number;
  gatherProgress: number;
  // Lifecycle & Family
  age: number;
  maxAge: number;
  lifeStage: LifeStage;
  spouseId: string | null;
  childrenIds: string[];
  parentIds: [string, string] | null;
  birthCooldown: number;
}

export type EnemyRole = 'raider' | 'enemy_soldier' | 'enemy_cavalry' | 'warlord';

export interface RivalFaction {
  id: string;
  name: string;
  colorHex: string;
  biomeHint: string;
  description: string;
  defeated: boolean;
  expansionTimer: number; // ticks until next outpost expansion attempt
  outpostsBuilt: number;
  raidTimer: number; // ticks until next coordinated squad raid
  techTier: 1 | 2 | 3; // escalates over time
}

export interface EnemyStructure {
  id: string;
  factionId: string;
  kind: 'raider_camp' | 'outpost' | 'citadel';
  name: string;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  loot: Partial<Record<ResourceId, number>>;
  spawnTimer: number;
  maxGarrison: number;
}

export interface EnemyUnit {
  id: string;
  factionId: string;
  homeStructureId: string | null;
  role: EnemyRole;
  name: string;
  x: number;
  y: number;
  homeX: number;
  homeY: number;
  hp: number;
  maxHp: number;
  attack: number;
  defense: number;
  speed: number;
  attackRange: number;
  attackCooldownTimer: number;
  aggroRadius: number;
  isRaiding: boolean;
  raidTargetTile: TileCoord | null;
}

export type DifficultyId = 'easy' | 'normal' | 'hard' | 'brutal';

export interface DifficultyConfig {
  id: DifficultyId;
  name: string;
  tagline: string;
  enemyHpMult: number;
  enemyAtkMult: number;
  raidIntervalMult: number; // lower = more frequent raids
  raidSquadBonus: number;
  expansionIntervalMult: number; // lower = rivals expand faster
  playerGatherMult: number;
  startingResourceMult: number;
  colorClass: string;
}

export interface GameSettings {
  difficulty: DifficultyId;
  autonomousVillagers: boolean;
  autoFleeVillagers: boolean;
  showCombatEffects: boolean;
}

export type TaxRateId = 'low' | 'balanced' | 'high';

export type TechId =
  | 'reinforced_walls'
  | 'advanced_metallurgy'
  | 'modern_agronomy'
  | 'war_doctrine'
  | 'deep_excavation'
  | 'orbital_propulsion';

export interface TechDefinition {
  id: TechId;
  name: string;
  era: EraId;
  shortDesc: string;
  effectSummary: string;
  scienceCost: number;
  goldCost: number;
  prerequisites: TechId[];
}

export interface NationalEconomyState {
  taxRate: TaxRateId;
  gdp: number; // Produto Interno Bruto
  taxGoldPerTick: number;
  sciencePoints: number;
  sciencePerTick: number;
  unlockedTechs: TechId[];
  hasSpaceport: boolean;
}

export interface EnergyState {
  produced: number;
  consumed: number;
  net: number;
  efficiency: number;
  hasDeficit: boolean;
}

export interface PopulationState {
  current: number;
  housingCap: number;
  childrenCount: number;
  adultsCount: number;
  eldersCount: number;
  militaryCount: number;
  idleVillagersCount: number;
  workersRequired: number;
  workersAllocated: number;
  efficiency: number;
  foodConsumptionPerTick: number;
  isStarving: boolean;
}

export interface ChronicleEvent {
  id: string;
  tick: number;
  kind:
    | 'birth'
    | 'marriage'
    | 'death'
    | 'era'
    | 'depleted'
    | 'recruit'
    | 'trade'
    | 'combat'
    | 'captain'
    | 'tech'
    | 'expansion'
    | 'info';
  message: string;
}

export type PlanetModifiers = Partial<Record<ResourceId, number>>;

export interface PlanetState {
  id: string;
  name: string;
  subtitle: string;
  seed: number;
  gridWidth: number;
  gridHeight: number;
  tiles: TileState[][];
  townHallCoord: TileCoord;
  townHallLevel: number;
  units: CitizenUnit[];
  factions: RivalFaction[];
  enemyStructures: EnemyStructure[];
  enemyUnits: EnemyUnit[];
  resources: Record<ResourceId, number>;
  productionRates: Record<ResourceId, number>;
  population: PopulationState;
  energy: EnergyState;
  nation: NationalEconomyState;
  modifiers: PlanetModifiers;
  chronicle: ChronicleEvent[];
}

export type ToolMode = 'select' | 'demolish' | BuildingId;

export type GameSpeed = 0 | 1 | 2 | 5;

export type GameStatus = 'playing' | 'victory' | 'defeat';

export interface TileCoord {
  x: number;
  y: number;
}

export interface FloatingFeedback {
  id: string;
  x: number;
  y: number;
  text: string;
  color: string;
  createdAt: number;
}

export interface CommandPing {
  id: string;
  x: number;
  y: number;
  color: string;
  createdAt: number;
}

export interface CombatEffect {
  id: string;
  x: number;
  y: number;
  color: string;
  createdAt: number;
}

export interface PlacementValidation {
  valid: boolean;
  reason?: string;
}

export interface SaveSnapshotV4 {
  version: 4;
  savedAt: string;
  tick: number;
  subTick: number;
  currentEra: EraId;
  gameStatus: GameStatus;
  victoryAcknowledged: boolean;
  settings: GameSettings;
  activePlanetId: string;
  planets: Record<string, PlanetState>;
}

export interface GameStoreState {
  version: 4;
  tick: number;
  subTick: number;
  currentEra: EraId;
  speed: GameSpeed;
  gameStatus: GameStatus;
  victoryAcknowledged: boolean;
  settings: GameSettings;
  activePlanetId: string;
  planets: Record<string, PlanetState>;
  activeTool: ToolMode;
  selectedTile: TileCoord | null;
  selectedUnitIds: string[];
  selectedEnemyStructureId: string | null;
  cameraFocusTarget: { x: number; y: number; nonce: number } | null;
  floatingFeedback: FloatingFeedback[];
  commandPings: CommandPing[];
  combatEffects: CombatEffect[];
  lastActionMessage: string | null;

  // Actions
  stepSubTick: () => void;
  setSpeed: (speed: GameSpeed) => void;
  updateSettings: (partial: Partial<GameSettings>) => void;
  setActiveTool: (tool: ToolMode) => void;
  selectTile: (coord: TileCoord | null) => void;
  selectUnits: (unitIds: string[], additive?: boolean) => void;
  selectEnemyStructure: (structureId: string | null) => void;
  selectIdleVillagers: () => void;
  selectArmy: () => void;
  focusCaptain: () => void;
  focusCameraOn: (x: number, y: number) => void;
  interactTile: (x: number, y: number) => void;
  commandUnitsToTile: (x: number, y: number) => boolean;
  attackStructureWithArmy: (structureId: string) => boolean;
  manualGatherAt: (x: number, y: number) => boolean;
  placeBuilding: (x: number, y: number, buildingId: BuildingId) => boolean;
  demolishAt: (x: number, y: number) => boolean;
  upgradeWallAt: (x: number, y: number) => boolean;
  upgradeAllWalls: (fromLevel: number) => number;
  repairBuildingAt: (x: number, y: number) => boolean;
  upgradeTownHall: () => boolean;
  recruitUnit: (role: UnitRole) => boolean;
  promoteCaptain: (unitId: string) => boolean;
  renameUnit: (unitId: string, newName: string) => boolean;
  setTaxRate: (rate: TaxRateId) => void;
  researchTech: (techId: TechId) => boolean;
  tradeResources: (
    from: 'wood' | 'stone' | 'food' | 'copper' | 'iron' | 'steel' | 'gold' | 'diamond',
    to: 'wood' | 'stone' | 'food' | 'copper' | 'iron' | 'steel' | 'gold' | 'diamond',
    amount: number
  ) => boolean;
  continueAfterVictory: () => void;
  pruneVisualEffects: (now: number) => void;
  exportSaveJson: () => string;
  importSaveJson: (json: string) => { ok: boolean; error?: string };
  resetGame: (difficultyOverride?: DifficultyId) => void;
}
