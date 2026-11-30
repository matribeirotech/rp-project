import { create } from 'zustand';
import { persist, type PersistStorage, type StorageValue } from 'zustand/middleware';
import {
  BUILDINGS,
  GAME_CONSTANTS,
  TERRAIN_METADATA,
  TOWN_HALL_UPGRADES,
  WALL_LEVELS,
} from '../data/buildings';
import { DEFAULT_SETTINGS, DIFFICULTIES } from '../data/difficulty';
import { RESOURCES } from '../data/resources';
import { TAX_RATE_CONFIG, TECHS } from '../data/tech';
import { UNITS } from '../data/units';
import { createInitialPlanet } from '../engine/mapGenerator';
import { createSaveSnapshot, parseAndValidateSave, serializeSave } from '../engine/saveSystem';
import {
  canPlaceBuilding,
  countBuildingType,
  getBuildingRefund,
  getBuildingRepairCost,
  getMarketTradeOutput,
  getWallMaxHp,
  hasEnoughResources,
  recalculatePlanetMetrics,
  simulateEconomicTick,
} from '../engine/simulation';
import {
  assignUnitsCommand,
  spawnUnitsNearTile,
  stepPlanetUnitsSubTick,
} from '../engine/unitsSimulation';
import type {
  BuildingId,
  ChronicleEvent,
  CombatEffect,
  CommandPing,
  DifficultyId,
  EraId,
  FloatingFeedback,
  GameSettings,
  GameSpeed,
  GameStatus,
  GameStoreState,
  PlanetState,
  ResourceId,
  TaxRateId,
  TechId,
  TileCoord,
  TileState,
  ToolMode,
  UnitRole,
} from '../types/game';

let effectSeq = 1;
let chronicleSeq = 1;

function nextEffectId(prefix: string): string {
  effectSeq += 1;
  return `${prefix}-${Date.now()}-${effectSeq}`;
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function prependChronicle(
  chronicle: ChronicleEvent[],
  tick: number,
  kind: ChronicleEvent['kind'],
  message: string
): ChronicleEvent[] {
  chronicleSeq += 1;
  const ev: ChronicleEvent = {
    id: `chr-store-${tick}-${chronicleSeq}`,
    tick,
    kind,
    message,
  };
  return [ev, ...chronicle].slice(0, GAME_CONSTANTS.MAX_CHRONICLE_EVENTS);
}

function deductResources(
  resources: Record<ResourceId, number>,
  cost: Partial<Record<ResourceId, number>>
): Record<ResourceId, number> {
  const next = { ...resources };
  for (const [k, v] of Object.entries(cost) as [ResourceId, number | undefined][]) {
    if (v !== undefined && v > 0) {
      next[k] = Math.max(0, round3(next[k] - v));
    }
  }
  return next;
}

function addResources(
  resources: Record<ResourceId, number>,
  gain: Partial<Record<ResourceId, number>>
): Record<ResourceId, number> {
  const next = { ...resources };
  for (const [k, v] of Object.entries(gain) as [ResourceId, number | undefined][]) {
    if (v !== undefined && v > 0) {
      next[k] = round3(next[k] + v);
    }
  }
  return next;
}

function cloneTileWithUpdate(
  tiles: TileState[][],
  x: number,
  y: number,
  updater: (tile: TileState) => TileState
): TileState[][] {
  const row = tiles[y];
  const existing = row?.[x];
  if (!row || !existing) return tiles;
  const nextRow = row.slice();
  nextRow[x] = updater(existing);
  const nextTiles = tiles.slice();
  nextTiles[y] = nextRow;
  return nextTiles;
}

function buildFreshWorldState(difficulty: DifficultyId, seed?: number) {
  const planet = createInitialPlanet(seed, difficulty);
  return {
    version: 4 as const,
    tick: 0,
    subTick: 0,
    currentEra: 1 as EraId,
    gameStatus: 'playing' as GameStatus,
    victoryAcknowledged: false,
    activePlanetId: planet.id,
    planets: {
      [planet.id]: planet,
    } as Record<string, PlanetState>,
  };
}

const initialWorld = buildFreshWorldState(DEFAULT_SETTINGS.difficulty);

/**
 * Throttled PersistStorage for localStorage: avoids serializing the 96x66 world
 * on every 5Hz/25Hz sub-tick while guaranteeing auto-save every 2.5s and on page unload.
 */
function createThrottledLocalStorage<T>(intervalMs = 2500): PersistStorage<T> {
  let lastWriteAt = 0;
  let pendingKey: string | null = null;
  let pendingValue: StorageValue<T> | null = null;
  let timerId: ReturnType<typeof setTimeout> | null = null;

  const flushNow = () => {
    if (timerId !== null) {
      clearTimeout(timerId);
      timerId = null;
    }
    if (pendingKey === null || pendingValue === null) return;
    if (typeof localStorage === 'undefined') {
      pendingKey = null;
      pendingValue = null;
      return;
    }
    try {
      localStorage.setItem(pendingKey, JSON.stringify(pendingValue));
      lastWriteAt = Date.now();
    } catch {
      // Ignore quota / private-mode storage errors silently
    } finally {
      pendingKey = null;
      pendingValue = null;
    }
  };

  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('beforeunload', flushNow);
    window.addEventListener('pagehide', flushNow);
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') {
          flushNow();
        }
      });
    }
  }

  return {
    getItem: (name) => {
      if (typeof localStorage === 'undefined') return null;
      try {
        const raw = localStorage.getItem(name);
        return raw ? (JSON.parse(raw) as StorageValue<T>) : null;
      } catch {
        return null;
      }
    },
    setItem: (name, value) => {
      pendingKey = name;
      pendingValue = value;
      const now = Date.now();
      const elapsed = now - lastWriteAt;
      if (lastWriteAt === 0 || elapsed >= intervalMs) {
        flushNow();
        return;
      }
      if (timerId === null) {
        timerId = setTimeout(flushNow, Math.max(50, intervalMs - elapsed));
        if (typeof timerId === 'object' && timerId !== null && 'unref' in timerId) {
          (timerId as { unref?: () => void }).unref?.();
        }
      }
    },
    removeItem: (name) => {
      if (pendingKey === name) {
        pendingKey = null;
        pendingValue = null;
      }
      if (typeof localStorage !== 'undefined') {
        try {
          localStorage.removeItem(name);
        } catch {
          // ignore
        }
      }
    },
  };
}

export const useGameStore = create<GameStoreState>()(
  persist(
    (set, get) => ({
      ...initialWorld,
      speed: 1 as GameSpeed,
      settings: { ...DEFAULT_SETTINGS },
      activeTool: 'select' as ToolMode,
      selectedTile: null,
      selectedUnitIds: [],
      selectedEnemyStructureId: null,
      cameraFocusTarget: null,
      floatingFeedback: [],
      commandPings: [],
      combatEffects: [],
      lastActionMessage: null,

      stepSubTick: () => {
        const state = get();
        if (state.gameStatus === 'defeat') {
          if (state.speed !== 0) set({ speed: 0 });
          return;
        }
        if (state.gameStatus === 'victory') {
          return;
        }

        const nextSubTick = state.subTick + 1;
        const isEconomicTick = nextSubTick % GAME_CONSTANTS.SUBTICKS_PER_TICK === 0;
        const nextTick = isEconomicTick ? state.tick + 1 : state.tick;
        const dtSeconds = 1 / GAME_CONSTANTS.SUBTICKS_PER_TICK;
        const now = Date.now();

        const nextPlanets: Record<string, PlanetState> = {};
        const addedFeedback: FloatingFeedback[] = [];
        const addedCombat: CombatEffect[] = [];
        let defeatedNow = false;

        for (const [planetId, planet] of Object.entries(state.planets)) {
          const subRes = stepPlanetUnitsSubTick(
            planet,
            dtSeconds,
            nextTick,
            state.settings,
            state.currentEra
          );
          let updatedPlanet = subRes.planet;

          if (planetId === state.activePlanetId) {
            for (const fb of subRes.feedback) {
              addedFeedback.push({
                id: nextEffectId('fb'),
                x: fb.x,
                y: fb.y,
                text: fb.text,
                color: fb.color,
                createdAt: now,
              });
            }
            if (state.settings.showCombatEffects) {
              for (const fx of subRes.combatEffects) {
                addedCombat.push({
                  id: nextEffectId('fx'),
                  x: fx.x,
                  y: fx.y,
                  color: fx.color,
                  createdAt: now,
                });
              }
            }
            if (subRes.townHallDestroyed) {
              defeatedNow = true;
            }
          }

          if (isEconomicTick && !defeatedNow) {
            const econRes = simulateEconomicTick(
              updatedPlanet,
              nextTick,
              state.settings,
              state.currentEra
            );
            updatedPlanet = econRes.planet;
            if (planetId === state.activePlanetId) {
              for (const fb of econRes.feedback) {
                addedFeedback.push({
                  id: nextEffectId('fb'),
                  x: fb.x,
                  y: fb.y,
                  text: fb.text,
                  color: fb.color,
                  createdAt: now,
                });
              }
            }
          } else {
            updatedPlanet = recalculatePlanetMetrics(updatedPlanet, state.settings.difficulty);
          }

          nextPlanets[planetId] = updatedPlanet;
        }

        const activePlanet = nextPlanets[state.activePlanetId];
        const aliveUnitIds = new Set(activePlanet ? activePlanet.units.map((u) => u.id) : []);
        const nextSelectedUnitIds = state.selectedUnitIds.filter((id) => aliveUnitIds.has(id));

        const activeStructIds = new Set(
          activePlanet ? activePlanet.enemyStructures.map((s) => s.id) : []
        );
        const nextSelectedEnemyStructureId =
          state.selectedEnemyStructureId && activeStructIds.has(state.selectedEnemyStructureId)
            ? state.selectedEnemyStructureId
            : null;

        let nextGameStatus: GameStatus = state.gameStatus;
        let nextSpeed: GameSpeed = state.speed;
        let nextMessage = state.lastActionMessage;

        if (defeatedNow) {
          nextGameStatus = 'defeat';
          nextSpeed = 0;
          nextMessage = 'A Prefeitura foi destruída! Sua civilização foi eliminada.';
        } else if (
          !state.victoryAcknowledged &&
          activePlanet &&
          activePlanet.factions.length > 0 &&
          activePlanet.factions.every((f) => f.defeated) &&
          activePlanet.enemyStructures.length === 0
        ) {
          nextGameStatus = 'victory';
          nextMessage = 'VITÓRIA! Todas as nações rivais foram derrotadas!';
        }

        set({
          subTick: nextSubTick,
          tick: nextTick,
          speed: nextSpeed,
          gameStatus: nextGameStatus,
          planets: nextPlanets,
          selectedUnitIds: nextSelectedUnitIds,
          selectedEnemyStructureId: nextSelectedEnemyStructureId,
          floatingFeedback:
            addedFeedback.length > 0
              ? [...state.floatingFeedback, ...addedFeedback].slice(-45)
              : state.floatingFeedback,
          combatEffects:
            addedCombat.length > 0
              ? [...state.combatEffects, ...addedCombat].slice(-55)
              : state.combatEffects,
          lastActionMessage: nextMessage,
        });
      },

      setSpeed: (speed: GameSpeed) => {
        const state = get();
        if (state.gameStatus === 'defeat') return;
        set({ speed });
      },

      updateSettings: (partial: Partial<GameSettings>) => {
        const state = get();
        const nextSettings: GameSettings = {
          ...state.settings,
          ...partial,
        };
        const diffName = DIFFICULTIES[nextSettings.difficulty].name;
        const nextPlanets =
          partial.difficulty !== undefined && partial.difficulty !== state.settings.difficulty
            ? Object.fromEntries(
                Object.entries(state.planets).map(([id, pl]) => [
                  id,
                  recalculatePlanetMetrics(pl, nextSettings.difficulty),
                ])
              )
            : state.planets;
        set({
          settings: nextSettings,
          planets: nextPlanets,
          lastActionMessage:
            partial.difficulty !== undefined
              ? `Dificuldade ajustada para ${diffName}.`
              : 'Configurações atualizadas.',
        });
      },

      setActiveTool: (tool: ToolMode) => {
        set({ activeTool: tool });
      },

      selectTile: (coord: TileCoord | null) => {
        set({
          selectedTile: coord,
          selectedUnitIds: coord !== null ? [] : get().selectedUnitIds,
          selectedEnemyStructureId: coord !== null ? null : get().selectedEnemyStructureId,
        });
      },

      selectUnits: (unitIds: string[], additive = false) => {
        const state = get();
        const planet = state.planets[state.activePlanetId];
        if (!planet) return;
        const alive = new Set(planet.units.map((u) => u.id));
        const clean = unitIds.filter((id) => alive.has(id));

        let nextIds: string[];
        if (additive) {
          const merged = new Set(state.selectedUnitIds);
          for (const id of clean) {
            if (merged.has(id)) {
              merged.delete(id);
            } else {
              merged.add(id);
            }
          }
          nextIds = Array.from(merged);
        } else {
          nextIds = Array.from(new Set(clean));
        }

        set({
          selectedUnitIds: nextIds,
          selectedTile: nextIds.length > 0 ? null : state.selectedTile,
          selectedEnemyStructureId: nextIds.length > 0 ? null : state.selectedEnemyStructureId,
        });
      },

      selectEnemyStructure: (structureId: string | null) => {
        set({
          selectedEnemyStructureId: structureId,
          selectedTile: structureId !== null ? null : get().selectedTile,
          selectedUnitIds: structureId !== null ? [] : get().selectedUnitIds,
        });
      },

      selectIdleVillagers: () => {
        const state = get();
        const planet = state.planets[state.activePlanetId];
        if (!planet) return;
        const idle = planet.units.filter(
          (u) => u.role === 'villager' && u.lifeStage === 'adult' && u.task === 'idle'
        );
        if (idle.length === 0) {
          set({ lastActionMessage: 'Nenhum aldeão adulto ocioso no momento.' });
          return;
        }
        const first = idle[0];
        set({
          activeTool: 'select',
          selectedUnitIds: idle.map((u) => u.id),
          selectedTile: null,
          selectedEnemyStructureId: null,
          cameraFocusTarget: first
            ? { x: first.x, y: first.y, nonce: Date.now() + Math.random() }
            : state.cameraFocusTarget,
          lastActionMessage: `${idle.length} aldeão(ões) ocioso(s) selecionado(s).`,
        });
      },

      selectArmy: () => {
        const state = get();
        const planet = state.planets[state.activePlanetId];
        if (!planet) return;
        const army = planet.units.filter((u) => UNITS[u.role].category === 'military');
        if (army.length === 0) {
          set({
            lastActionMessage: 'Nenhuma unidade militar ativa. Recrute tropas na Prefeitura!',
          });
          return;
        }
        const captain = army.find((u) => u.isCaptain) ?? army[0];
        set({
          activeTool: 'select',
          selectedUnitIds: army.map((u) => u.id),
          selectedTile: null,
          selectedEnemyStructureId: null,
          cameraFocusTarget: captain
            ? { x: captain.x, y: captain.y, nonce: Date.now() + Math.random() }
            : state.cameraFocusTarget,
          lastActionMessage: `Exército selecionado (${army.length} tropa${army.length > 1 ? 's' : ''}).`,
        });
      },

      focusCaptain: () => {
        const state = get();
        const planet = state.planets[state.activePlanetId];
        if (!planet) return;
        const captain = planet.units.find((u) => u.isCaptain);
        if (!captain) {
          set({
            lastActionMessage:
              'Nenhum Capitão nomeado ainda. Selecione um soldado ou cavalaria para promovê-lo!',
          });
          return;
        }
        set({
          activeTool: 'select',
          selectedUnitIds: [captain.id],
          selectedTile: null,
          selectedEnemyStructureId: null,
          cameraFocusTarget: {
            x: captain.x,
            y: captain.y,
            nonce: Date.now() + Math.random(),
          },
          lastActionMessage: `Capitão ${captain.name} em foco.`,
        });
      },

      focusCameraOn: (x: number, y: number) => {
        set({
          cameraFocusTarget: { x, y, nonce: Date.now() + Math.random() },
        });
      },

      interactTile: (x: number, y: number) => {
        const state = get();
        const planet = state.planets[state.activePlanetId];
        if (!planet) return;
        const tile = planet.tiles[y]?.[x];
        if (!tile) return;

        if (state.activeTool === 'select') {
          set({
            selectedTile: { x, y },
            selectedUnitIds: [],
            selectedEnemyStructureId: null,
          });
          if (!tile.building && TERRAIN_METADATA[tile.terrain].manualGather && tile.resourceAmount > 0) {
            state.manualGatherAt(x, y);
          }
          return;
        }

        if (state.activeTool === 'demolish') {
          state.demolishAt(x, y);
          return;
        }

        state.placeBuilding(x, y, state.activeTool);
      },

      commandUnitsToTile: (x: number, y: number) => {
        const state = get();
        const planet = state.planets[state.activePlanetId];
        if (!planet || state.selectedUnitIds.length === 0) return false;

        const res = assignUnitsCommand(planet, state.selectedUnitIds, x, y);
        const ping: CommandPing = {
          id: nextEffectId('ping'),
          x,
          y,
          color: res.pingColor,
          createdAt: Date.now(),
        };

        set({
          planets: {
            ...state.planets,
            [planet.id]: recalculatePlanetMetrics(res.planet),
          },
          commandPings: [...state.commandPings, ping].slice(-20),
          lastActionMessage: res.actionText,
        });
        return true;
      },

      attackStructureWithArmy: (structureId: string) => {
        const state = get();
        const planet = state.planets[state.activePlanetId];
        if (!planet) return false;
        const struct = planet.enemyStructures.find((s) => s.id === structureId);
        if (!struct) return false;

        const army = planet.units.filter((u) => UNITS[u.role].category === 'military');
        if (army.length === 0) {
          set({
            lastActionMessage: 'Recrute soldados ou cavalaria na Prefeitura antes de atacar!',
          });
          return false;
        }

        const armyIds = army.map((u) => u.id);
        const res = assignUnitsCommand(planet, armyIds, struct.x, struct.y);
        const ping: CommandPing = {
          id: nextEffectId('ping'),
          x: struct.x,
          y: struct.y,
          color: '#ef4444',
          createdAt: Date.now(),
        };

        set({
          activeTool: 'select',
          selectedUnitIds: armyIds,
          selectedTile: null,
          selectedEnemyStructureId: null,
          planets: {
            ...state.planets,
            [planet.id]: recalculatePlanetMetrics(res.planet),
          },
          commandPings: [...state.commandPings, ping].slice(-20),
          lastActionMessage: res.actionText,
        });
        return true;
      },

      manualGatherAt: (x: number, y: number) => {
        const state = get();
        const planet = state.planets[state.activePlanetId];
        if (!planet) return false;
        const tile = planet.tiles[y]?.[x];
        if (!tile || tile.building) return false;

        const gather = TERRAIN_METADATA[tile.terrain].manualGather;
        if (!gather || tile.resourceAmount <= 0) return false;

        const diffMult = DIFFICULTIES[state.settings.difficulty].playerGatherMult;
        const extracted = Math.min(tile.resourceAmount, gather.amount);
        const gain = round3(extracted * (planet.modifiers[gather.resource] ?? 1) * diffMult);
        const remaining = round3(Math.max(0, tile.resourceAmount - extracted));
        const depleted = remaining <= 0;

        const nextTiles = cloneTileWithUpdate(planet.tiles, x, y, (t) =>
          depleted
            ? { ...t, terrain: 'plains', resourceAmount: 0, maxResourceAmount: 0 }
            : { ...t, resourceAmount: remaining }
        );

        const nextResources = {
          ...planet.resources,
          [gather.resource]: round3(planet.resources[gather.resource] + gain),
        };

        const nextChronicle = depleted
          ? prependChronicle(
              planet.chronicle,
              state.tick,
              'depleted',
              `Depósito esgotado em [${x}, ${y}] — terreno livre de Planície aberto.`
            )
          : planet.chronicle;

        const resMeta = RESOURCES[gather.resource];
        const fb: FloatingFeedback = {
          id: nextEffectId('fb'),
          x,
          y,
          text: depleted ? `+${Math.round(gain)} ${resMeta.name} (Livre!)` : `+${Math.round(gain)} ${resMeta.name}`,
          color: resMeta.accentHex,
          createdAt: Date.now(),
        };

        set({
          planets: {
            ...state.planets,
            [planet.id]: recalculatePlanetMetrics({
              ...planet,
              tiles: nextTiles,
              resources: nextResources,
              chronicle: nextChronicle,
            }),
          },
          floatingFeedback: [...state.floatingFeedback, fb].slice(-45),
          lastActionMessage: `Coletou +${Math.round(gain)} ${resMeta.name} em [${x}, ${y}].`,
        });
        return true;
      },

      placeBuilding: (x: number, y: number, buildingId: BuildingId) => {
        const state = get();
        const planet = state.planets[state.activePlanetId];
        if (!planet) return false;

        const validation = canPlaceBuilding(planet, x, y, buildingId, state.currentEra);
        if (!validation.valid) {
          const fb: FloatingFeedback = {
            id: nextEffectId('fb'),
            x,
            y,
            text: validation.reason ?? 'Local inválido',
            color: '#ef4444',
            createdAt: Date.now(),
          };
          set({
            floatingFeedback: [...state.floatingFeedback, fb].slice(-45),
            lastActionMessage: validation.reason ?? 'Não é possível construir aqui.',
          });
          return false;
        }

        const def = BUILDINGS[buildingId];
        const hasReinforced = planet.nation.unlockedTechs.includes('reinforced_walls');
        let maxHp = def.maxHp;
        if (buildingId === 'wall') {
          maxHp = getWallMaxHp(1, planet.nation.unlockedTechs);
        } else if (buildingId === 'watchtower' && hasReinforced) {
          maxHp = Math.round(def.maxHp * 1.45);
        }

        const nextResources = deductResources(planet.resources, def.cost);
        const nextTiles = cloneTileWithUpdate(planet.tiles, x, y, (t) => ({
          ...t,
          building: {
            id: `b-${buildingId}-${state.tick}-${x}-${y}-${effectSeq++}`,
            type: buildingId,
            builtAtTick: state.tick,
            level: 1,
            hp: maxHp,
            maxHp,
            attackCooldownTimer: buildingId === 'watchtower' ? 0 : undefined,
          },
        }));

        let nextPlanet: PlanetState = recalculatePlanetMetrics({
          ...planet,
          tiles: nextTiles,
          resources: nextResources,
        });

        const feedbacks: FloatingFeedback[] = [
          {
            id: nextEffectId('fb'),
            x,
            y,
            text: `${def.name} erguida`,
            color: '#10b981',
            createdAt: Date.now(),
          },
        ];

        // Spawn villagers if housing building has spawnVillagersOnBuild
        const spawnReq = def.spawnVillagersOnBuild ?? 0;
        if (spawnReq > 0) {
          const freeSlots = Math.max(0, nextPlanet.population.housingCap - nextPlanet.units.length);
          const toSpawn = Math.min(spawnReq, freeSlots);
          if (toSpawn > 0) {
            const spawned = spawnUnitsNearTile(nextPlanet, x, y, toSpawn, 'villager', state.tick);
            nextPlanet = recalculatePlanetMetrics({
              ...nextPlanet,
              units: [...nextPlanet.units, ...spawned],
            });
            feedbacks.push({
              id: nextEffectId('fb'),
              x,
              y: Math.max(0, y - 0.6),
              text: `+${spawned.length} Moradores`,
              color: '#38bdf8',
              createdAt: Date.now(),
            });
          }
        }

        if (buildingId === 'spaceport') {
          nextPlanet = {
            ...nextPlanet,
            chronicle: prependChronicle(
              nextPlanet.chronicle,
              state.tick,
              'era',
              'PORTO ESPACIAL CONCLUÍDO! Sua nação está pronta para a Etapa 5 — Domínio Planetário!'
            ),
          };
        }

        set({
          planets: {
            ...state.planets,
            [planet.id]: nextPlanet,
          },
          selectedTile: { x, y },
          selectedUnitIds: [],
          selectedEnemyStructureId: null,
          floatingFeedback: [...state.floatingFeedback, ...feedbacks].slice(-45),
          lastActionMessage: `${def.name} construída em [${x}, ${y}].`,
        });

        return true;
      },

      demolishAt: (x: number, y: number) => {
        const state = get();
        const planet = state.planets[state.activePlanetId];
        if (!planet) return false;
        const tile = planet.tiles[y]?.[x];
        if (!tile?.building) return false;

        if (tile.building.type === 'town_hall') {
          set({ lastActionMessage: 'A Prefeitura não pode ser demolida.' });
          return false;
        }

        const def = BUILDINGS[tile.building.type];
        const refund = getBuildingRefund(tile.building.type);
        const nextResources = addResources(planet.resources, refund);
        const nextTiles = cloneTileWithUpdate(planet.tiles, x, y, (t) => ({
          ...t,
          building: null,
        }));

        const fb: FloatingFeedback = {
          id: nextEffectId('fb'),
          x,
          y,
          text: `${def.name} demolida`,
          color: '#f87171',
          createdAt: Date.now(),
        };

        set({
          planets: {
            ...state.planets,
            [planet.id]: recalculatePlanetMetrics({
              ...planet,
              tiles: nextTiles,
              resources: nextResources,
            }),
          },
          floatingFeedback: [...state.floatingFeedback, fb].slice(-45),
          lastActionMessage: `${def.name} demolida (50% dos recursos reembolsados).`,
        });
        return true;
      },

      upgradeWallAt: (x: number, y: number) => {
        const state = get();
        const planet = state.planets[state.activePlanetId];
        if (!planet) return false;
        const tile = planet.tiles[y]?.[x];
        if (!tile?.building || tile.building.type !== 'wall') return false;

        const curLevel = tile.building.level;
        const curSpec = WALL_LEVELS[curLevel];
        const nextLevel = curLevel + 1;
        const nextSpec = WALL_LEVELS[nextLevel];
        if (!curSpec?.upgradeCost || !nextSpec) {
          set({ lastActionMessage: 'Este muro já está no nível máximo (Aço Fortificado).' });
          return false;
        }

        if (state.currentEra < nextSpec.eraRequired) {
          set({
            lastActionMessage: `Requer Era ${nextSpec.eraRequired} para evoluir para ${nextSpec.name}.`,
          });
          return false;
        }

        if (!hasEnoughResources(planet.resources, curSpec.upgradeCost)) {
          set({ lastActionMessage: `Recursos insuficientes para evoluir muro para ${nextSpec.name}.` });
          return false;
        }

        const newMaxHp = getWallMaxHp(nextLevel, planet.nation.unlockedTechs);
        const nextResources = deductResources(planet.resources, curSpec.upgradeCost);
        const nextTiles = cloneTileWithUpdate(planet.tiles, x, y, (t) => ({
          ...t,
          building: t.building
            ? {
                ...t.building,
                level: nextLevel,
                maxHp: newMaxHp,
                hp: newMaxHp,
              }
            : null,
        }));

        const fb: FloatingFeedback = {
          id: nextEffectId('fb'),
          x,
          y,
          text: `Muro Nv.${nextLevel}!`,
          color: '#38bdf8',
          createdAt: Date.now(),
        };

        set({
          planets: {
            ...state.planets,
            [planet.id]: recalculatePlanetMetrics({
              ...planet,
              tiles: nextTiles,
              resources: nextResources,
            }),
          },
          floatingFeedback: [...state.floatingFeedback, fb].slice(-45),
          lastActionMessage: `Muro em [${x}, ${y}] evoluído para ${nextSpec.name} (${newMaxHp} HP).`,
        });
        return true;
      },

      upgradeAllWalls: (fromLevel: number) => {
        const state = get();
        const planet = state.planets[state.activePlanetId];
        if (!planet) return 0;

        const curSpec = WALL_LEVELS[fromLevel];
        const nextLevel = fromLevel + 1;
        const nextSpec = WALL_LEVELS[nextLevel];
        if (!curSpec?.upgradeCost || !nextSpec) return 0;

        if (state.currentEra < nextSpec.eraRequired) {
          set({
            lastActionMessage: `Requer Era ${nextSpec.eraRequired} para evoluir muros para ${nextSpec.name}.`,
          });
          return 0;
        }

        let resources = { ...planet.resources };
        const nextTiles = planet.tiles.map((row) => row.slice());
        const newMaxHp = getWallMaxHp(nextLevel, planet.nation.unlockedTechs);
        let upgraded = 0;
        let foundCandidate = false;
        let outOfResources = false;

        for (let y = 0; y < planet.gridHeight && !outOfResources; y += 1) {
          const row = nextTiles[y];
          if (!row) continue;
          for (let x = 0; x < planet.gridWidth; x += 1) {
            const tile = row[x];
            if (!tile?.building || tile.building.type !== 'wall' || tile.building.level !== fromLevel) {
              continue;
            }
            foundCandidate = true;
            if (!hasEnoughResources(resources, curSpec.upgradeCost)) {
              outOfResources = true;
              break;
            }
            resources = deductResources(resources, curSpec.upgradeCost);
            row[x] = {
              ...tile,
              building: {
                ...tile.building,
                level: nextLevel,
                maxHp: newMaxHp,
                hp: newMaxHp,
              },
            };
            upgraded += 1;
          }
        }

        if (upgraded === 0) {
          set({
            lastActionMessage: foundCandidate
              ? 'Recursos insuficientes para evoluir muros.'
              : `Nenhum muro Nv.${fromLevel} encontrado para evoluir.`,
          });
          return 0;
        }

        set({
          planets: {
            ...state.planets,
            [planet.id]: recalculatePlanetMetrics(
              {
                ...planet,
                tiles: nextTiles,
                resources,
              },
              state.settings.difficulty
            ),
          },
          lastActionMessage: `${upgraded} muro(s) evoluído(s) para ${nextSpec.name}!`,
        });
        return upgraded;
      },

      repairBuildingAt: (x: number, y: number) => {
        const state = get();
        const planet = state.planets[state.activePlanetId];
        if (!planet) return false;
        const tile = planet.tiles[y]?.[x];
        if (!tile?.building || tile.building.hp >= tile.building.maxHp) return false;

        const repairCost = getBuildingRepairCost(tile.building);
        if (!hasEnoughResources(planet.resources, repairCost)) {
          set({ lastActionMessage: 'Recursos insuficientes para reparar esta estrutura.' });
          return false;
        }

        const def = BUILDINGS[tile.building.type];
        const nextResources = deductResources(planet.resources, repairCost);
        const nextTiles = cloneTileWithUpdate(planet.tiles, x, y, (t) => ({
          ...t,
          building: t.building ? { ...t.building, hp: t.building.maxHp } : null,
        }));

        const fb: FloatingFeedback = {
          id: nextEffectId('fb'),
          x,
          y,
          text: 'Reparado!',
          color: '#10b981',
          createdAt: Date.now(),
        };

        set({
          planets: {
            ...state.planets,
            [planet.id]: recalculatePlanetMetrics({
              ...planet,
              tiles: nextTiles,
              resources: nextResources,
            }),
          },
          floatingFeedback: [...state.floatingFeedback, fb].slice(-45),
          lastActionMessage: `${def.name} reparada para 100% de integridade.`,
        });
        return true;
      },

      upgradeTownHall: () => {
        const state = get();
        const planet = state.planets[state.activePlanetId];
        if (!planet) return false;

        const spec = TOWN_HALL_UPGRADES[planet.townHallLevel];
        if (!spec) {
          set({ lastActionMessage: 'Prefeitura já está no nível máximo desta etapa.' });
          return false;
        }

        if (!hasEnoughResources(planet.resources, spec.cost)) {
          const missing = Object.entries(spec.cost)
            .filter(
              ([k, v]) => v !== undefined && (planet.resources[k as ResourceId] ?? 0) + 1e-6 < v
            )
            .map(([k]) => RESOURCES[k as ResourceId].name)
            .join(', ');
          set({ lastActionMessage: `Recursos insuficientes para evoluir (${missing}).` });
          return false;
        }

        const nextResources = deductResources(planet.resources, spec.cost);
        const { x: thX, y: thY } = planet.townHallCoord;
        const nextTiles = cloneTileWithUpdate(planet.tiles, thX, thY, (t) => {
          const hpBonus = Math.max(0, spec.maxHp - (t.building?.maxHp ?? BUILDINGS.town_hall.maxHp));
          const nextHp = Math.min(spec.maxHp, (t.building?.hp ?? spec.maxHp) + hpBonus);
          return {
            ...t,
            building: t.building
              ? {
                  ...t.building,
                  level: spec.targetLevel,
                  maxHp: spec.maxHp,
                  hp: nextHp,
                }
              : {
                  id: 'b-town-hall-restored',
                  type: 'town_hall',
                  builtAtTick: state.tick,
                  level: spec.targetLevel,
                  hp: spec.maxHp,
                  maxHp: spec.maxHp,
                },
          };
        });

        const nextChronicle = prependChronicle(
          planet.chronicle,
          state.tick,
          'era',
          `${spec.title}! ${spec.description}`
        );

        const updatedPlanet = recalculatePlanetMetrics({
          ...planet,
          townHallLevel: spec.targetLevel,
          tiles: nextTiles,
          resources: nextResources,
          chronicle: nextChronicle,
        });

        const nextEra = Math.max(state.currentEra, spec.targetEra) as EraId;
        const fb: FloatingFeedback = {
          id: nextEffectId('fb'),
          x: thX,
          y: thY,
          text: `ERA ${spec.targetEra} DESBLOQUEADA!`,
          color: '#f59e0b',
          createdAt: Date.now(),
        };

        set({
          currentEra: nextEra,
          planets: {
            ...state.planets,
            [planet.id]: updatedPlanet,
          },
          floatingFeedback: [...state.floatingFeedback, fb].slice(-45),
          lastActionMessage: `${spec.title} concluída!`,
        });
        return true;
      },

      recruitUnit: (role: UnitRole) => {
        const state = get();
        const planet = state.planets[state.activePlanetId];
        if (!planet) return false;

        const unitDef = UNITS[role];
        if (unitDef.era > state.currentEra) {
          set({
            lastActionMessage: `Requer Era ${unitDef.era} para recrutar ${unitDef.name}.`,
          });
          return false;
        }

        if (planet.units.length >= planet.population.housingCap) {
          set({
            lastActionMessage: 'Sem espaço de moradia! Construa Cabanas, Casas ou Prédios.',
          });
          return false;
        }

        if (!hasEnoughResources(planet.resources, unitDef.cost)) {
          const missing = Object.entries(unitDef.cost)
            .filter(
              ([k, v]) => v !== undefined && (planet.resources[k as ResourceId] ?? 0) + 1e-6 < v
            )
            .map(([k]) => RESOURCES[k as ResourceId].name)
            .join(', ');
          set({
            lastActionMessage: `Recursos insuficientes para recrutar ${unitDef.name} (${missing}).`,
          });
          return false;
        }

        const nextResources = deductResources(planet.resources, unitDef.cost);
        const spawned = spawnUnitsNearTile(
          planet,
          planet.townHallCoord.x,
          planet.townHallCoord.y,
          1,
          role,
          state.tick
        );
        const recruit = spawned[0];
        if (!recruit) return false;

        const nextChronicle = prependChronicle(
          planet.chronicle,
          state.tick,
          'recruit',
          `${recruit.name} foi recrutado como ${unitDef.name}.`
        );

        const fb: FloatingFeedback = {
          id: nextEffectId('fb'),
          x: planet.townHallCoord.x,
          y: planet.townHallCoord.y,
          text: `+1 ${unitDef.name}`,
          color: unitDef.accentHex,
          createdAt: Date.now(),
        };

        set({
          planets: {
            ...state.planets,
            [planet.id]: recalculatePlanetMetrics({
              ...planet,
              resources: nextResources,
              units: [...planet.units, recruit],
              chronicle: nextChronicle,
            }),
          },
          floatingFeedback: [...state.floatingFeedback, fb].slice(-45),
          lastActionMessage: `${recruit.name} (${unitDef.name}) recrutado junto à Prefeitura.`,
        });
        return true;
      },

      promoteCaptain: (unitId: string) => {
        const state = get();
        const planet = state.planets[state.activePlanetId];
        if (!planet) return false;
        const target = planet.units.find((u) => u.id === unitId);
        if (!target || UNITS[target.role].category !== 'military') {
          set({ lastActionMessage: 'Apenas unidades militares podem ser nomeadas Capitão.' });
          return false;
        }
        if (target.isCaptain) return true;

        const nextUnits = planet.units.map((u) => {
          const baseMaxHp = UNITS[u.role].maxHp;
          if (u.id === unitId) {
            const boostedMaxHp = Math.round(baseMaxHp * (1 + GAME_CONSTANTS.CAPTAIN_SELF_HP_BONUS));
            return {
              ...u,
              isCaptain: true,
              maxHp: boostedMaxHp,
              hp: boostedMaxHp,
            };
          }
          if (u.isCaptain) {
            return {
              ...u,
              isCaptain: false,
              maxHp: baseMaxHp,
              hp: Math.min(u.hp, baseMaxHp),
            };
          }
          return u;
        });

        const nextChronicle = prependChronicle(
          planet.chronicle,
          state.tick,
          'captain',
          `${target.name} (${UNITS[target.role].name}) foi nomeado Capitão do Exército!`
        );

        const fb: FloatingFeedback = {
          id: nextEffectId('fb'),
          x: Math.floor(target.x),
          y: Math.floor(target.y),
          text: '★ CAPITÃO',
          color: '#facc15',
          createdAt: Date.now(),
        };

        set({
          planets: {
            ...state.planets,
            [planet.id]: {
              ...planet,
              units: nextUnits,
              chronicle: nextChronicle,
            },
          },
          floatingFeedback: [...state.floatingFeedback, fb].slice(-45),
          lastActionMessage: `${target.name} agora lidera o exército como Capitão!`,
        });
        return true;
      },

      renameUnit: (unitId: string, newName: string) => {
        const clean = newName.trim().slice(0, 24);
        if (clean.length === 0) return false;

        const state = get();
        const planet = state.planets[state.activePlanetId];
        if (!planet) return false;

        let found = false;
        const nextUnits = planet.units.map((u) => {
          if (u.id !== unitId) return u;
          found = true;
          return { ...u, name: clean };
        });

        if (!found) return false;

        set({
          planets: {
            ...state.planets,
            [planet.id]: {
              ...planet,
              units: nextUnits,
            },
          },
          lastActionMessage: `Unidade renomeada para "${clean}".`,
        });
        return true;
      },

      setTaxRate: (rate: TaxRateId) => {
        const state = get();
        const planet = state.planets[state.activePlanetId];
        if (!planet) return;

        const updatedPlanet = recalculatePlanetMetrics({
          ...planet,
          nation: {
            ...planet.nation,
            taxRate: rate,
          },
        });

        set({
          planets: {
            ...state.planets,
            [planet.id]: updatedPlanet,
          },
          lastActionMessage: `Política fiscal alterada para Imposto ${TAX_RATE_CONFIG[rate].label}.`,
        });
      },

      researchTech: (techId: TechId) => {
        const state = get();
        const planet = state.planets[state.activePlanetId];
        if (!planet) return false;
        const tech = TECHS[techId];
        if (!tech) return false;

        if (planet.nation.unlockedTechs.includes(techId)) {
          set({ lastActionMessage: `${tech.name} já foi pesquisada.` });
          return false;
        }
        if (state.currentEra < tech.era) {
          set({ lastActionMessage: `Requer Era ${tech.era} para pesquisar ${tech.name}.` });
          return false;
        }
        for (const pre of tech.prerequisites) {
          if (!planet.nation.unlockedTechs.includes(pre)) {
            set({ lastActionMessage: `Pré-requisito pendente: ${TECHS[pre].name}.` });
            return false;
          }
        }
        if (planet.nation.sciencePoints + 1e-6 < tech.scienceCost) {
          set({
            lastActionMessage: `Pontos de Pesquisa insuficientes (${Math.floor(planet.nation.sciencePoints)}/${tech.scienceCost}).`,
          });
          return false;
        }
        if (planet.resources.gold + 1e-6 < tech.goldCost) {
          set({
            lastActionMessage: `Ouro insuficiente (${Math.floor(planet.resources.gold)}/${tech.goldCost}).`,
          });
          return false;
        }

        const nextUnlocked = [...planet.nation.unlockedTechs, techId];
        const nextResources = {
          ...planet.resources,
          gold: Math.max(0, round3(planet.resources.gold - tech.goldCost)),
        };

        // If reinforced_walls is unlocked, immediately upgrade maxHp & hp of existing walls and watchtowers
        let nextTiles = planet.tiles;
        if (techId === 'reinforced_walls') {
          nextTiles = planet.tiles.map((row) =>
            row.map((tile) => {
              if (!tile.building) return tile;
              if (tile.building.type === 'wall') {
                const boosted = getWallMaxHp(tile.building.level, nextUnlocked);
                const gain = Math.max(0, boosted - tile.building.maxHp);
                return {
                  ...tile,
                  building: {
                    ...tile.building,
                    maxHp: boosted,
                    hp: Math.min(boosted, tile.building.hp + gain),
                  },
                };
              }
              if (tile.building.type === 'watchtower') {
                const boosted = Math.round(BUILDINGS.watchtower.maxHp * 1.45);
                const gain = Math.max(0, boosted - tile.building.maxHp);
                return {
                  ...tile,
                  building: {
                    ...tile.building,
                    maxHp: boosted,
                    hp: Math.min(boosted, tile.building.hp + gain),
                  },
                };
              }
              return tile;
            })
          );
        }

        const nextChronicle = prependChronicle(
          planet.chronicle,
          state.tick,
          'tech',
          `Tecnologia pesquisada: ${tech.name} — ${tech.effectSummary}`
        );

        const updatedPlanet = recalculatePlanetMetrics({
          ...planet,
          tiles: nextTiles,
          resources: nextResources,
          nation: {
            ...planet.nation,
            sciencePoints: Math.max(0, round3(planet.nation.sciencePoints - tech.scienceCost)),
            unlockedTechs: nextUnlocked,
          },
          chronicle: nextChronicle,
        });

        const fb: FloatingFeedback = {
          id: nextEffectId('fb'),
          x: planet.townHallCoord.x,
          y: planet.townHallCoord.y,
          text: `TECH: ${tech.name}`,
          color: '#c084fc',
          createdAt: Date.now(),
        };

        set({
          planets: {
            ...state.planets,
            [planet.id]: updatedPlanet,
          },
          floatingFeedback: [...state.floatingFeedback, fb].slice(-45),
          lastActionMessage: `Tecnologia "${tech.name}" desbloqueada!`,
        });
        return true;
      },

      tradeResources: (from, to, amount) => {
        const state = get();
        const planet = state.planets[state.activePlanetId];
        if (!planet) return false;

        if (countBuildingType(planet, 'market') < 1) {
          set({ lastActionMessage: 'Construa um Mercado para realizar trocas.' });
          return false;
        }
        if (from === to) {
          set({ lastActionMessage: 'Selecione recursos diferentes para a troca.' });
          return false;
        }

        const era3Set = new Set(['copper', 'iron', 'steel']);
        const era4Set = new Set(['gold', 'diamond']);
        if (
          (era3Set.has(from) || era3Set.has(to)) &&
          state.currentEra < 3
        ) {
          set({ lastActionMessage: 'Comércio de Cobre, Ferro e Aço exige Era 3.' });
          return false;
        }
        if (
          (era4Set.has(from) || era4Set.has(to)) &&
          state.currentEra < 4
        ) {
          set({ lastActionMessage: 'Comércio de Ouro e Diamante exige Era 4.' });
          return false;
        }

        const cleanAmount = Math.floor(amount);
        if (!Number.isFinite(cleanAmount) || cleanAmount <= 0) {
          set({ lastActionMessage: 'Informe uma quantidade válida para troca.' });
          return false;
        }

        if (planet.resources[from] + 1e-6 < cleanAmount) {
          set({
            lastActionMessage: `Saldo insuficiente de ${RESOURCES[from].name} para trocar ${cleanAmount}.`,
          });
          return false;
        }

        const output = getMarketTradeOutput(cleanAmount);
        const nextResources = {
          ...planet.resources,
          [from]: Math.max(0, round3(planet.resources[from] - cleanAmount)),
          [to]: round3(planet.resources[to] + output),
        };

        const tradeMsg = `Mercado: trocou ${cleanAmount} ${RESOURCES[from].name} por ${output} ${RESOURCES[to].name}.`;
        const nextChronicle = prependChronicle(planet.chronicle, state.tick, 'trade', tradeMsg);

        set({
          planets: {
            ...state.planets,
            [planet.id]: recalculatePlanetMetrics({
              ...planet,
              resources: nextResources,
              chronicle: nextChronicle,
            }),
          },
          lastActionMessage: tradeMsg,
        });
        return true;
      },

      continueAfterVictory: () => {
        set({
          gameStatus: 'playing',
          victoryAcknowledged: true,
          lastActionMessage: 'Modo livre ativado! Continue expandindo até o Porto Espacial.',
        });
      },

      pruneVisualEffects: (now: number) => {
        const state = get();
        const nextFeedback = state.floatingFeedback.filter((f) => now - f.createdAt <= 1300);
        const nextPings = state.commandPings.filter((p) => now - p.createdAt <= 750);
        const nextCombat = state.combatEffects.filter((c) => now - c.createdAt <= 420);

        if (
          nextFeedback.length !== state.floatingFeedback.length ||
          nextPings.length !== state.commandPings.length ||
          nextCombat.length !== state.combatEffects.length
        ) {
          set({
            floatingFeedback: nextFeedback,
            commandPings: nextPings,
            combatEffects: nextCombat,
          });
        }
      },

      exportSaveJson: () => {
        const state = get();
        return serializeSave(createSaveSnapshot(state));
      },

      importSaveJson: (json: string) => {
        const parsed = parseAndValidateSave(json);
        if (!parsed.ok) {
          set({ lastActionMessage: parsed.error });
          return { ok: false, error: parsed.error };
        }

        const snap = parsed.data;
        const activePlanet = snap.planets[snap.activePlanetId];

        set({
          version: 4,
          tick: snap.tick,
          subTick: snap.subTick,
          currentEra: snap.currentEra,
          gameStatus: snap.gameStatus,
          victoryAcknowledged: snap.victoryAcknowledged,
          settings: snap.settings,
          activePlanetId: snap.activePlanetId,
          planets: snap.planets,
          activeTool: 'select',
          selectedTile: null,
          selectedUnitIds: [],
          selectedEnemyStructureId: null,
          floatingFeedback: [],
          commandPings: [],
          combatEffects: [],
          cameraFocusTarget: activePlanet
            ? {
                x: activePlanet.townHallCoord.x,
                y: activePlanet.townHallCoord.y,
                nonce: Date.now() + Math.random(),
              }
            : null,
          lastActionMessage: 'Save v4 importado com sucesso!',
        });
        return { ok: true };
      },

      resetGame: (difficultyOverride?: DifficultyId) => {
        const state = get();
        const difficulty = difficultyOverride ?? state.settings.difficulty;
        const nextSettings: GameSettings = {
          ...state.settings,
          difficulty,
        };
        const randomSeed = Math.floor(Date.now() % 1_000_000);
        const fresh = buildFreshWorldState(difficulty, randomSeed);
        const activePlanet = fresh.planets[fresh.activePlanetId];

        set({
          ...fresh,
          speed: 1,
          settings: nextSettings,
          activeTool: 'select',
          selectedTile: null,
          selectedUnitIds: [],
          selectedEnemyStructureId: null,
          floatingFeedback: [],
          commandPings: [],
          combatEffects: [],
          cameraFocusTarget: activePlanet
            ? {
                x: activePlanet.townHallCoord.x,
                y: activePlanet.townHallCoord.y,
                nonce: Date.now() + Math.random(),
              }
            : null,
          lastActionMessage: `Novo mapa gerado na dificuldade ${DIFFICULTIES[difficulty].name}!`,
        });
      },
    }),
    {
      name: GAME_CONSTANTS.LOCAL_STORAGE_KEY,
      version: 4,
      storage: createThrottledLocalStorage(2500),
      partialize: (state) => ({
        version: state.version,
        tick: state.tick,
        subTick: state.subTick,
        currentEra: state.currentEra,
        gameStatus: state.gameStatus,
        victoryAcknowledged: state.victoryAcknowledged,
        settings: state.settings,
        activePlanetId: state.activePlanetId,
        planets: state.planets,
      }),
      merge: (persistedState, currentState) => {
        if (!persistedState || typeof persistedState !== 'object') {
          return currentState;
        }
        const ps = persistedState as Partial<GameStoreState>;
        if (ps.version !== 4 || !ps.planets || !ps.activePlanetId || !ps.planets[ps.activePlanetId]) {
          return currentState;
        }
        const mergedSettings: GameSettings = {
          ...DEFAULT_SETTINGS,
          ...(ps.settings ?? {}),
        };
        const recalculated: Record<string, PlanetState> = {};
        for (const [id, pl] of Object.entries(ps.planets)) {
          recalculated[id] = recalculatePlanetMetrics(pl, mergedSettings.difficulty);
        }
        return {
          ...currentState,
          version: 4,
          tick: typeof ps.tick === 'number' ? ps.tick : 0,
          subTick: typeof ps.subTick === 'number' ? ps.subTick : 0,
          currentEra: ps.currentEra ?? 1,
          gameStatus: ps.gameStatus ?? 'playing',
          victoryAcknowledged: Boolean(ps.victoryAcknowledged),
          settings: mergedSettings,
          activePlanetId: ps.activePlanetId,
          planets: recalculated,
        };
      },
    }
  )
);
