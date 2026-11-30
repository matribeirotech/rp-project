import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Crosshair, ZoomIn, ZoomOut } from 'lucide-react';
import { BUILDINGS, GAME_CONSTANTS, TERRAIN_METADATA } from '../data/buildings';
import { RESOURCES } from '../data/resources';
import {
  canPlaceBuilding,
  getProjectedBuildingProduction,
  getWallMaxHp,
} from '../engine/simulation';
import { useGameStore } from '../store/useGameStore';
import type {
  BuildingId,
  CitizenUnit,
  CombatEffect,
  CommandPing,
  EnemyStructure,
  EnemyUnit,
  EraId,
  FloatingFeedback,
  GameSettings,
  PlanetState,
  ResourceId,
  TileCoord,
  TileState,
  ToolMode,
} from '../types/game';

const TILE_SIZE = 48;
const INITIAL_ZOOM = 1.05;
const MIN_ZOOM = 0.28;
const MAX_ZOOM = 2.4;
const ZOOM_STEP = 0.22;
const KEY_PAN_SPEED = 680; // px/s
const LEFT_DRAG_THRESHOLD = 5; // px
const RIGHT_DRAG_THRESHOLD = 6; // px
const UNIT_HIT_RADIUS_TILES = 0.55;
const ENEMY_HIT_RADIUS_TILES = 0.62;
const FEEDBACK_DURATION_MS = 1000;
const COMMAND_PING_DURATION_MS = 700;
const COMBAT_EFFECT_DURATION_MS = 420;
const MINIMAP_WIDTH = 192; // 96 * 2 exact 2px per tile
const MINIMAP_HEIGHT = 132; // 66 * 2 exact 2px per tile
const MINIMAP_TERRAIN_REFRESH_MS = 250;

interface CameraState {
  x: number;
  y: number;
  zoom: number;
  targetX: number;
  targetY: number;
  targetZoom: number;
  initialized: boolean;
}

interface PointerDragState {
  active: boolean;
  isPanning: boolean;
  shiftOnDown: boolean;
  button: number;
  startClientX: number;
  startClientY: number;
  startScreenX: number;
  startScreenY: number;
  lastClientX: number;
  lastClientY: number;
  movedDistance: number;
  pointerId: number | null;
}

interface MarqueeState {
  active: boolean;
  startX: number;
  startY: number;
  curX: number;
  curY: number;
}

interface VisualPos {
  rx: number;
  ry: number;
}

interface HoveredEnemyInfo {
  kind: 'unit' | 'structure';
  id: string;
  name: string;
  x: number;
  y: number;
}

const ORTHO_DIRS: ReadonlyArray<readonly [number, number]> = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];

const EIGHT_DIRS: ReadonlyArray<readonly [number, number]> = [
  [0, -1],
  [1, -1],
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [-1, -1],
];

interface WallNeighbors {
  n: boolean;
  e: boolean;
  s: boolean;
  w: boolean;
}

interface BuildingDrawContext {
  level?: number;
  wallNeighbors?: WallNeighbors;
}

function isBuildingTool(tool: ToolMode): tool is BuildingId {
  return tool !== 'select' && tool !== 'demolish';
}

function isGatherableTerrain(terrain: TileState['terrain']): boolean {
  return (
    terrain === 'forest' ||
    terrain === 'rock' ||
    terrain === 'copper_ore' ||
    terrain === 'iron_ore' ||
    terrain === 'gold_ore' ||
    terrain === 'diamond_ore'
  );
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function getTileAt(planet: PlanetState, x: number, y: number): TileState | null {
  if (x < 0 || y < 0 || x >= planet.gridWidth || y >= planet.gridHeight) {
    return null;
  }
  const row = planet.tiles[y];
  if (!row) {
    return null;
  }
  return row[x] ?? null;
}

function getWallNeighbors(planet: PlanetState, gx: number, gy: number): WallNeighbors {
  return {
    n: getTileAt(planet, gx, gy - 1)?.building?.type === 'wall',
    e: getTileAt(planet, gx + 1, gy)?.building?.type === 'wall',
    s: getTileAt(planet, gx, gy + 1)?.building?.type === 'wall',
    w: getTileAt(planet, gx - 1, gy)?.building?.type === 'wall',
  };
}

function findNearestPlayerBuildingInRange(
  planet: PlanetState,
  gx: number,
  gy: number,
  radius: number
): TileCoord | null {
  const rCeil = Math.ceil(radius);
  const maxDistSq = radius * radius;
  const minY = Math.max(0, gy - rCeil);
  const maxY = Math.min(planet.gridHeight - 1, gy + rCeil);
  const minX = Math.max(0, gx - rCeil);
  const maxX = Math.min(planet.gridWidth - 1, gx + rCeil);

  let best: TileCoord | null = null;
  let bestDistSq = maxDistSq + 0.0001;

  for (let y = minY; y <= maxY; y += 1) {
    const row = planet.tiles[y];
    if (!row) continue;
    for (let x = minX; x <= maxX; x += 1) {
      const tile = row[x];
      if (!tile || !tile.building) continue;
      const dx = x - gx;
      const dy = y - gy;
      const dSq = dx * dx + dy * dy;
      if (dSq <= maxDistSq && dSq < bestDistSq) {
        bestDistSq = dSq;
        best = { x, y };
      }
    }
  }
  return best;
}

function getFactionColor(planet: PlanetState, factionId: string): string {
  for (const faction of planet.factions) {
    if (faction.id === factionId) {
      return faction.colorHex;
    }
  }
  return '#ef4444';
}

/** Deterministic pseudo-random float in [0, 1) from tile attributes */
function tileRand(x: number, y: number, variant: number, salt: number): number {
  let h = (x * 374761393 + y * 668265263 + variant * 2147483647 + salt * 1274126177) | 0;
  h = ((h ^ (h >> 13)) * 1274126177) | 0;
  return ((h ^ (h >> 16)) >>> 0) / 4294967296;
}

/** Deterministic phase in [0, 2*PI) from entity ID */
function entityPhase(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i += 1) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) / 4294967296) * Math.PI * 2;
}

function roundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function drawPolygon(
  ctx: CanvasRenderingContext2D,
  points: ReadonlyArray<readonly [number, number]>
): void {
  const first = points[0];
  if (!first) return;
  ctx.beginPath();
  ctx.moveTo(first[0], first[1]);
  for (let i = 1; i < points.length; i += 1) {
    const pt = points[i];
    if (pt) {
      ctx.lineTo(pt[0], pt[1]);
    }
  }
  ctx.closePath();
}

function drawStar5(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  innerR: number
): void {
  ctx.beginPath();
  for (let i = 0; i < 10; i += 1) {
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    const r = i % 2 === 0 ? outerR : innerR;
    const x = cx + Math.cos(angle) * r;
    const y = cy + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function drawHpBar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  y: number,
  width: number,
  height: number,
  ratio: number,
  fillColor: string
): void {
  const clamped = clamp(ratio, 0, 1);
  const x = cx - width / 2;
  ctx.fillStyle = '#020617';
  ctx.fillRect(x - 0.8, y - 0.8, width + 1.6, height + 1.6);
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(x, y, width, height);
  ctx.fillStyle = fillColor;
  ctx.fillRect(x, y, Math.max(1, width * clamped), height);
}

// ============================================================================
// TERRAIN RENDERER (ALL 12 BIOMES + DEPLETABLE ORE VEINS)
// ============================================================================

function drawPineCluster(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  angleOffset: number
): void {
  const sides = 6;
  const shadowPts: Array<[number, number]> = [];
  const basePts: Array<[number, number]> = [];
  const topPts: Array<[number, number]> = [];

  for (let i = 0; i < sides; i += 1) {
    const a = angleOffset + (i * Math.PI * 2) / sides;
    const wobble = i % 2 === 0 ? 1.04 : 0.86;
    const r = radius * wobble;
    shadowPts.push([cx + 1.8 + Math.cos(a) * r, cy + 2.2 + Math.sin(a) * r]);
    basePts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
    topPts.push([
      cx - radius * 0.14 + Math.cos(a) * (r * 0.62),
      cy - radius * 0.14 + Math.sin(a) * (r * 0.62),
    ]);
  }

  drawPolygon(ctx, shadowPts);
  ctx.fillStyle = 'rgba(4, 14, 10, 0.55)';
  ctx.fill();

  drawPolygon(ctx, basePts);
  ctx.fillStyle = '#1b4931';
  ctx.fill();
  ctx.strokeStyle = '#0d2318';
  ctx.lineWidth = 1;
  ctx.stroke();

  drawPolygon(ctx, topPts);
  ctx.fillStyle = '#2d6f49';
  ctx.fill();

  ctx.beginPath();
  ctx.arc(cx - radius * 0.18, cy - radius * 0.18, Math.max(1.4, radius * 0.22), 0, Math.PI * 2);
  ctx.fillStyle = '#479c6b';
  ctx.fill();
}

function drawTreeStump(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
  ctx.beginPath();
  ctx.arc(cx, cy, 2.5, 0, Math.PI * 2);
  ctx.fillStyle = '#5c3415';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx, cy, 1.5, 0, Math.PI * 2);
  ctx.fillStyle = '#d9a461';
  ctx.fill();
}

function drawRockOutcrop(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  rot: number,
  baseColor = '#4b5563',
  lightColor = '#6b7788',
  specColor = '#94a3b8'
): void {
  const cos = Math.cos(rot);
  const sin = Math.sin(rot);
  const toWorld = (lx: number, ly: number): [number, number] => [
    cx + lx * cos - ly * sin,
    cy + lx * sin + ly * cos,
  ];

  const outer: Array<[number, number]> = [
    toWorld(-rx, -ry * 0.2),
    toWorld(-rx * 0.35, -ry),
    toWorld(rx * 0.6, -ry * 0.75),
    toWorld(rx, ry * 0.15),
    toWorld(rx * 0.4, ry),
    toWorld(-rx * 0.7, ry * 0.75),
  ];

  const shadow: Array<[number, number]> = outer.map(([x, y]) => [x + 1.8, y + 2.2]);

  drawPolygon(ctx, shadow);
  ctx.fillStyle = 'rgba(7, 10, 15, 0.55)';
  ctx.fill();

  drawPolygon(ctx, outer);
  ctx.fillStyle = baseColor;
  ctx.fill();
  ctx.strokeStyle = '#141920';
  ctx.lineWidth = 1;
  ctx.stroke();

  const lightFacet: Array<[number, number]> = [
    toWorld(-rx * 0.9, -ry * 0.18),
    toWorld(-rx * 0.32, -ry * 0.92),
    toWorld(rx * 0.52, -ry * 0.68),
    toWorld(rx * 0.08, ry * 0.05),
    toWorld(-rx * 0.52, ry * 0.32),
  ];
  drawPolygon(ctx, lightFacet);
  ctx.fillStyle = lightColor;
  ctx.fill();

  const specFacet: Array<[number, number]> = [
    toWorld(-rx * 0.3, -ry * 0.85),
    toWorld(rx * 0.45, -ry * 0.62),
    toWorld(rx * 0.05, -ry * 0.08),
    toWorld(-rx * 0.45, -ry * 0.25),
  ];
  drawPolygon(ctx, specFacet);
  ctx.fillStyle = specColor;
  ctx.fill();
}

function drawDepletionBar(
  ctx: CanvasRenderingContext2D,
  px: number,
  py: number,
  size: number,
  ratio: number,
  fillColor: string
): void {
  const barX = px + 3;
  const barY = py + size - 4.5;
  const barW = size - 6;
  ctx.fillStyle = 'rgba(2, 6, 23, 0.84)';
  ctx.fillRect(barX, barY, barW, 3);
  ctx.fillStyle = fillColor;
  ctx.fillRect(barX + 0.5, barY + 0.5, Math.max(1, (barW - 1) * ratio), 2);
}

function drawTerrainTile(
  ctx: CanvasRenderingContext2D,
  planet: PlanetState,
  tile: TileState,
  px: number,
  py: number,
  size: number,
  now: number
): void {
  const { x, y, terrain, variant, building } = tile;

  if (terrain === 'plains') {
    const shade = variant % 3;
    ctx.fillStyle = shade === 0 ? '#293b2e' : shade === 1 ? '#2c3f31' : '#26372b';
    ctx.fillRect(px, py, size, size);

    ctx.fillStyle = 'rgba(255, 255, 255, 0.032)';
    ctx.fillRect(px, py, size, 1.5);
    ctx.fillRect(px, py, 1.5, size);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.14)';
    ctx.fillRect(px, py + size - 1.5, size, 1.5);
    ctx.fillRect(px + size - 1.5, py, 1.5, size);

    if (!building) {
      const fleckCount = 3 + (variant % 3);
      for (let i = 0; i < fleckCount; i += 1) {
        const fx = px + 6 + tileRand(x, y, variant, i * 3 + 1) * (size - 12);
        const fy = py + 6 + tileRand(x, y, variant, i * 3 + 2) * (size - 12);
        const len = 3 + tileRand(x, y, variant, i * 3 + 3) * 3;
        ctx.strokeStyle = i % 2 === 0 ? '#3d5843' : '#1f2e24';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(fx, fy);
        ctx.lineTo(fx + len * 0.6, fy - len);
        ctx.moveTo(fx + 2, fy + 0.5);
        ctx.lineTo(fx + 2 + len * 0.45, fy - len * 0.75);
        ctx.stroke();
      }
    }
    return;
  }

  if (terrain === 'forest') {
    const ratio =
      tile.maxResourceAmount > 0 ? clamp(tile.resourceAmount / tile.maxResourceAmount, 0, 1) : 1;

    ctx.fillStyle = variant % 2 === 0 ? '#152b1e' : '#173021';
    ctx.fillRect(px, py, size, size);

    ctx.fillStyle = `rgba(20, 56, 36, ${(0.22 + 0.25 * ratio).toFixed(2)})`;
    ctx.fillRect(px + 3, py + 3, size - 6, size - 6);

    if (building) {
      drawPineCluster(ctx, px + 8, py + 9, 5.2, variant);
      drawPineCluster(ctx, px + size - 8, py + 9, 4.8, variant + 1.1);
      drawPineCluster(ctx, px + 8, py + size - 8, 4.8, variant + 2.3);
      if (ratio < 0.99) {
        drawDepletionBar(ctx, px, py, size, ratio, '#f59e0b');
      }
      return;
    }

    const totalTrees = 3 + (variant % 2);
    const slots: ReadonlyArray<readonly [number, number, number]> =
      totalTrees === 3
        ? [
            [0.3, 0.34, 8.6],
            [0.7, 0.36, 7.8],
            [0.48, 0.68, 8.6],
          ]
        : [
            [0.28, 0.3, 7.6],
            [0.72, 0.29, 7.2],
            [0.32, 0.7, 7.4],
            [0.7, 0.68, 7.8],
          ];

    const visibleTrees = Math.max(1, Math.ceil(totalTrees * ratio));

    for (let i = 0; i < slots.length; i += 1) {
      const slot = slots[i];
      if (!slot) continue;
      const jitterX = (tileRand(x, y, variant, 10 + i * 2) - 0.5) * 6;
      const jitterY = (tileRand(x, y, variant, 11 + i * 2) - 0.5) * 6;
      const cx = px + slot[0] * size + jitterX;
      const cy = py + slot[1] * size + jitterY;
      if (i < visibleTrees) {
        const radius = slot[2] + (tileRand(x, y, variant, 20 + i) - 0.5) * 1.8;
        drawPineCluster(ctx, cx, cy, radius, tileRand(x, y, variant, 30 + i) * Math.PI);
      } else {
        drawTreeStump(ctx, cx, cy);
      }
    }

    if (ratio < 0.99) {
      drawDepletionBar(ctx, px, py, size, ratio, '#f59e0b');
    }
    return;
  }

  if (terrain === 'rock') {
    const ratio =
      tile.maxResourceAmount > 0 ? clamp(tile.resourceAmount / tile.maxResourceAmount, 0, 1) : 1;

    ctx.fillStyle = variant % 2 === 0 ? '#2b313a' : '#2e353f';
    ctx.fillRect(px, py, size, size);

    ctx.fillStyle = 'rgba(148, 163, 184, 0.14)';
    for (let i = 0; i < 4; i += 1) {
      const sx = px + 5 + tileRand(x, y, variant, 40 + i * 2) * (size - 10);
      const sy = py + 5 + tileRand(x, y, variant, 41 + i * 2) * (size - 10);
      ctx.fillRect(sx, sy, 2, 2);
    }

    if (building) {
      drawRockOutcrop(ctx, px + 8, py + 9, 4.5, 3.2, 0.4);
      drawRockOutcrop(ctx, px + size - 8, py + size - 8, 4.2, 3, 1.2);
      if (ratio < 0.99) {
        drawDepletionBar(ctx, px, py, size, ratio, '#94a3b8');
      }
      return;
    }

    const scale = 0.45 + 0.55 * ratio;
    const mainOx = px + size * (0.42 + (tileRand(x, y, variant, 50) - 0.5) * 0.16);
    const mainOy = py + size * (0.47 + (tileRand(x, y, variant, 51) - 0.5) * 0.16);
    drawRockOutcrop(
      ctx,
      mainOx,
      mainOy,
      11.5 * scale,
      8.2 * scale,
      (tileRand(x, y, variant, 52) - 0.5) * 0.9
    );

    const secOx = px + size * (0.72 + (tileRand(x, y, variant, 53) - 0.5) * 0.14);
    const secOy = py + size * (0.7 + (tileRand(x, y, variant, 54) - 0.5) * 0.14);
    drawRockOutcrop(
      ctx,
      secOx,
      secOy,
      6.8 * scale,
      5.2 * scale,
      (tileRand(x, y, variant, 55) - 0.5) * 1.4
    );

    if (variant % 2 === 0 && ratio > 0.35) {
      drawRockOutcrop(ctx, px + size * 0.26, py + size * 0.72, 5.2 * scale, 4.1 * scale, 0.6);
    }

    if (ratio < 0.99) {
      drawDepletionBar(ctx, px, py, size, ratio, '#94a3b8');
    }
    return;
  }

  if (terrain === 'water') {
    ctx.fillStyle = variant % 2 === 0 ? '#10293e' : '#122d44';
    ctx.fillRect(px, py, size, size);

    ctx.fillStyle = 'rgba(7, 22, 36, 0.35)';
    ctx.fillRect(px + 3, py + 3, size - 6, size - 6);

    const topTile = getTileAt(planet, x, y - 1);
    const bottomTile = getTileAt(planet, x, y + 1);
    const leftTile = getTileAt(planet, x - 1, y);
    const rightTile = getTileAt(planet, x + 1, y);

    ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
    if (topTile && topTile.terrain !== 'water') ctx.fillRect(px, py, size, 3);
    if (bottomTile && bottomTile.terrain !== 'water') ctx.fillRect(px, py + size - 3, size, 3);
    if (leftTile && leftTile.terrain !== 'water') ctx.fillRect(px, py, 3, size);
    if (rightTile && rightTile.terrain !== 'water') ctx.fillRect(px + size - 3, py, 3, size);

    const phase = tileRand(x, y, variant, 70) * Math.PI * 2;
    const t = now * 0.0018;
    for (let i = 0; i < 3; i += 1) {
      const linePhase = phase + i * 2.05;
      const shimmerAlpha = 0.08 + 0.14 * (0.5 + 0.5 * Math.sin(t + linePhase));
      const drift = Math.sin(t * 0.7 + linePhase) * 3.5;
      const ly = py + 11 + i * 13 + (tileRand(x, y, variant, 75 + i) - 0.5) * 4;
      const lw = 10 + tileRand(x, y, variant, 80 + i) * 10;
      const lx = px + 8 + tileRand(x, y, variant, 85 + i) * (size - lw - 16) + drift;
      ctx.fillStyle = `rgba(125, 211, 252, ${shimmerAlpha.toFixed(3)})`;
      ctx.fillRect(clamp(lx, px + 3, px + size - lw - 3), ly, lw, 1.5);
    }
    return;
  }

  if (terrain === 'fertile') {
    ctx.fillStyle = variant % 2 === 0 ? '#3e351e' : '#443a21';
    ctx.fillRect(px, py, size, size);

    ctx.fillStyle = 'rgba(101, 163, 13, 0.14)';
    ctx.fillRect(px + 1, py + 1, size - 2, size - 2);

    for (let rowOffset = 6; rowOffset < size - 4; rowOffset += 7) {
      ctx.fillStyle = 'rgba(26, 20, 10, 0.62)';
      ctx.fillRect(px + 3, py + rowOffset, size - 6, 2.2);
      ctx.fillStyle = 'rgba(126, 104, 52, 0.38)';
      ctx.fillRect(px + 3, py + rowOffset + 2.2, size - 6, 1.8);
    }

    if (!building) {
      for (let i = 0; i < 4; i += 1) {
        const sx = px + 7 + tileRand(x, y, variant, 90 + i * 2) * (size - 14);
        const sy = py + 7 + tileRand(x, y, variant, 91 + i * 2) * (size - 14);
        ctx.fillStyle = i % 2 === 0 ? '#65a30d' : '#84cc16';
        ctx.fillRect(sx, sy, 2, 2);
        ctx.fillStyle = '#a3e635';
        ctx.fillRect(sx + 1.5, sy - 1.2, 1.4, 1.4);
      }
    }
    return;
  }

  if (terrain === 'desert') {
    ctx.fillStyle = variant % 2 === 0 ? '#8b7242' : '#7d6538';
    ctx.fillRect(px, py, size, size);

    // Subtle warm diagonal wind-swept dune ridges
    ctx.save();
    ctx.beginPath();
    ctx.rect(px, py, size, size);
    ctx.clip();

    const offset = (variant % 3) * 5;
    for (let i = 0; i < 3; i += 1) {
      const y0 = py + 6 + i * 16 + offset * 0.4;
      // Sunlit dune crest
      ctx.strokeStyle = 'rgba(229, 201, 138, 0.34)';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(px - 2, y0 + 5);
      ctx.quadraticCurveTo(px + size * 0.5, y0 - 3, px + size + 2, y0 + 2);
      ctx.stroke();

      // Leeward shadow slope
      ctx.strokeStyle = 'rgba(66, 46, 18, 0.32)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(px - 2, y0 + 7.2);
      ctx.quadraticCurveTo(px + size * 0.5, y0 - 0.8, px + size + 2, y0 + 4.2);
      ctx.stroke();
    }

    if (!building) {
      ctx.fillStyle = 'rgba(71, 51, 22, 0.42)';
      for (let i = 0; i < 3; i += 1) {
        const dx = px + 6 + tileRand(x, y, variant, 100 + i * 2) * (size - 12);
        const dy = py + 6 + tileRand(x, y, variant, 101 + i * 2) * (size - 12);
        ctx.fillRect(dx, dy, 2, 1.5);
      }
    }
    ctx.restore();
    return;
  }

  if (terrain === 'tundra') {
    ctx.fillStyle = variant % 2 === 0 ? '#4a5d6e' : '#3e5060';
    ctx.fillRect(px, py, size, size);

    // Crisp pale snow-drift geometric facets
    const driftShift = (tileRand(x, y, variant, 120) - 0.5) * 6;
    const driftA: Array<[number, number]> = [
      [px + 4, py + 12 + driftShift * 0.4],
      [px + 20 + driftShift, py + 5],
      [px + 34, py + 14],
      [px + 18, py + 21],
    ];
    drawPolygon(ctx, driftA);
    ctx.fillStyle = 'rgba(226, 232, 240, 0.24)';
    ctx.fill();

    const driftB: Array<[number, number]> = [
      [px + 14, py + 34],
      [px + 32, py + 25 + driftShift * 0.3],
      [px + 44, py + 36],
      [px + 25, py + 43],
    ];
    drawPolygon(ctx, driftB);
    ctx.fillStyle = 'rgba(241, 245, 249, 0.19)';
    ctx.fill();

    // Frosty edge sparkle
    if (!building) {
      ctx.fillStyle = 'rgba(224, 242, 254, 0.42)';
      for (let i = 0; i < 3; i += 1) {
        const fx = px + 7 + tileRand(x, y, variant, 130 + i * 2) * (size - 14);
        const fy = py + 7 + tileRand(x, y, variant, 131 + i * 2) * (size - 14);
        ctx.fillRect(fx, fy, 1.8, 1.8);
      }
    }
    return;
  }

  if (terrain === 'swamp') {
    ctx.fillStyle = variant % 2 === 0 ? '#24382f' : '#1f322a';
    ctx.fillRect(px, py, size, size);

    // Subtle stagnant teal-moss puddles
    const p1x = px + 14 + tileRand(x, y, variant, 140) * 14;
    const p1y = py + 15 + tileRand(x, y, variant, 141) * 14;
    ctx.beginPath();
    ctx.ellipse(p1x, p1y, 10, 6.2, 0.35, 0, Math.PI * 2);
    ctx.fillStyle = '#132827';
    ctx.fill();
    ctx.strokeStyle = 'rgba(45, 212, 191, 0.2)';
    ctx.lineWidth = 1;
    ctx.stroke();

    const p2x = px + 32 + (tileRand(x, y, variant, 142) - 0.5) * 8;
    const p2y = py + 34 + (tileRand(x, y, variant, 143) - 0.5) * 6;
    ctx.beginPath();
    ctx.ellipse(p2x, p2y, 6.5, 4, -0.4, 0, Math.PI * 2);
    ctx.fillStyle = '#162d2b';
    ctx.fill();

    // Reed flecks
    if (!building) {
      ctx.strokeStyle = '#4d7c0f';
      ctx.lineWidth = 1.2;
      for (let i = 0; i < 4; i += 1) {
        const rx = px + 6 + tileRand(x, y, variant, 150 + i * 2) * (size - 12);
        const ry = py + 10 + tileRand(x, y, variant, 151 + i * 2) * (size - 16);
        ctx.beginPath();
        ctx.moveTo(rx, ry);
        ctx.lineTo(rx - 1.2, ry - 4.8);
        ctx.moveTo(rx + 1.8, ry + 0.5);
        ctx.lineTo(rx + 2.6, ry - 4.2);
        ctx.stroke();
      }
    }
    return;
  }

  if (terrain === 'copper_ore') {
    const ratio =
      tile.maxResourceAmount > 0 ? clamp(tile.resourceAmount / tile.maxResourceAmount, 0, 1) : 1;

    ctx.fillStyle = variant % 2 === 0 ? '#322723' : '#2d221e';
    ctx.fillRect(px, py, size, size);

    // Copper dust flecks
    ctx.fillStyle = 'rgba(234, 88, 12, 0.22)';
    for (let i = 0; i < 4; i += 1) {
      const sx = px + 5 + tileRand(x, y, variant, 160 + i * 2) * (size - 10);
      const sy = py + 5 + tileRand(x, y, variant, 161 + i * 2) * (size - 10);
      ctx.fillRect(sx, sy, 2, 2);
    }

    if (building) {
      drawRockOutcrop(ctx, px + 8, py + 9, 4.2, 3.2, 0.3, '#44342d', '#b45309', '#fb923c');
      drawRockOutcrop(ctx, px + size - 8, py + size - 8, 4, 3, 1.1, '#44342d', '#0f766e', '#2dd4bf');
      if (ratio < 0.99) {
        drawDepletionBar(ctx, px, py, size, ratio, '#ea580c');
      }
      return;
    }

    const scale = 0.42 + 0.58 * ratio;
    const cx = px + size * 0.48;
    const cy = py + size * 0.5;

    // Dark host rock
    drawRockOutcrop(ctx, cx, cy, 12 * scale, 8.8 * scale, 0.25, '#3b2e2a', '#52403a', '#6e574e');

    // Oxidized copper-orange & verdigris-teal crystalline veins
    const crystals: ReadonlyArray<readonly [number, number, number, number, string, string]> = [
      [-6.5, -3.5, 4.6, 8.5, '#ea580c', '#fdba74'],
      [3.5, -5.0, 4.0, 7.6, '#0d9488', '#5eead4'],
      [5.2, 2.5, 4.4, 7.2, '#c2410c', '#fb923c'],
      [-2.0, 3.8, 3.8, 6.4, '#14b8a6', '#99f6e4'],
    ];

    for (let i = 0; i < crystals.length; i += 1) {
      const cr = crystals[i];
      if (!cr) continue;
      if (i >= 2 && ratio < 0.4) continue;
      const [ox, oy, cw, ch, darkCol, brightCol] = cr;
      const bx = cx + ox * scale;
      const by = cy + oy * scale;
      const w = cw * scale;
      const h = ch * scale;

      const shard: Array<[number, number]> = [
        [bx, by - h * 0.65],
        [bx + w * 0.6, by],
        [bx + w * 0.15, by + h * 0.5],
        [bx - w * 0.55, by + h * 0.15],
      ];
      drawPolygon(ctx, shard);
      ctx.fillStyle = darkCol;
      ctx.fill();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 0.85;
      ctx.stroke();

      // Bright crystalline highlight face
      const hi: Array<[number, number]> = [
        [bx, by - h * 0.62],
        [bx + w * 0.45, by - h * 0.05],
        [bx, by + h * 0.12],
      ];
      drawPolygon(ctx, hi);
      ctx.fillStyle = brightCol;
      ctx.fill();
    }

    if (ratio < 0.99) {
      drawDepletionBar(ctx, px, py, size, ratio, '#ea580c');
    }
    return;
  }

  if (terrain === 'iron_ore') {
    const ratio =
      tile.maxResourceAmount > 0 ? clamp(tile.resourceAmount / tile.maxResourceAmount, 0, 1) : 1;

    ctx.fillStyle = variant % 2 === 0 ? '#242932' : '#20252e';
    ctx.fillRect(px, py, size, size);

    ctx.fillStyle = 'rgba(203, 213, 225, 0.18)';
    for (let i = 0; i < 4; i += 1) {
      const sx = px + 5 + tileRand(x, y, variant, 180 + i * 2) * (size - 10);
      const sy = py + 5 + tileRand(x, y, variant, 181 + i * 2) * (size - 10);
      ctx.fillRect(sx, sy, 2, 2);
    }

    if (building) {
      drawRockOutcrop(ctx, px + 8, py + 9, 4.2, 3, 0.4, '#333a45', '#94a3b8', '#e2e8f0');
      drawRockOutcrop(ctx, px + size - 8, py + size - 8, 4, 2.8, 1.3, '#333a45', '#9a3412', '#cbd5e1');
      if (ratio < 0.99) {
        drawDepletionBar(ctx, px, py, size, ratio, '#94a3b8');
      }
      return;
    }

    const scale = 0.42 + 0.58 * ratio;
    const cx = px + size * 0.5;
    const cy = py + size * 0.5;

    // Dark slate host boulders
    drawRockOutcrop(
      ctx,
      cx - 2 * scale,
      cy + 1 * scale,
      12.2 * scale,
      8.6 * scale,
      -0.2,
      '#2d3440',
      '#475569',
      '#64748b'
    );

    // Metallic iron-silver & rust-red angular ore seams
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-0.35);

    // Primary silver metallic seam
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(-9 * scale, -4.2 * scale, 16 * scale, 2.8 * scale);
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(-8 * scale, -4.2 * scale, 11 * scale, 1.1 * scale);

    // Secondary rust-red ferric band
    ctx.fillStyle = '#9a3412';
    ctx.fillRect(-6.5 * scale, -0.2 * scale, 13 * scale, 2.4 * scale);
    ctx.fillStyle = '#ea580c';
    ctx.fillRect(-5 * scale, 0.2 * scale, 7 * scale, 1 * scale);

    // Lower metallic vein
    if (ratio > 0.35) {
      ctx.fillStyle = '#94a3b8';
      ctx.fillRect(-7.5 * scale, 3.2 * scale, 12 * scale, 2.2 * scale);
      ctx.fillStyle = '#e2e8f0';
      ctx.fillRect(-6 * scale, 3.2 * scale, 7 * scale, 0.9 * scale);
    }
    ctx.restore();

    if (ratio < 0.99) {
      drawDepletionBar(ctx, px, py, size, ratio, '#94a3b8');
    }
    return;
  }

  if (terrain === 'gold_ore') {
    const ratio =
      tile.maxResourceAmount > 0 ? clamp(tile.resourceAmount / tile.maxResourceAmount, 0, 1) : 1;

    // Dark rich earth base
    ctx.fillStyle = variant % 2 === 0 ? '#2b2217' : '#251d13';
    ctx.fillRect(px, py, size, size);

    // Subtle golden mineral dust flecks
    ctx.fillStyle = 'rgba(250, 204, 21, 0.24)';
    for (let i = 0; i < 4; i += 1) {
      const sx = px + 5 + tileRand(x, y, variant, 200 + i * 2) * (size - 10);
      const sy = py + 5 + tileRand(x, y, variant, 201 + i * 2) * (size - 10);
      ctx.fillRect(sx, sy, 2, 2);
    }

    if (building) {
      drawRockOutcrop(ctx, px + 8, py + 9, 4.2, 3.1, 0.35, '#3b2e1e', '#ca8a04', '#fde047');
      drawRockOutcrop(ctx, px + size - 8, py + size - 8, 4, 2.9, 1.2, '#3b2e1e', '#eab308', '#fef08a');
      if (ratio < 0.99) {
        drawDepletionBar(ctx, px, py, size, ratio, '#facc15');
      }
      return;
    }

    const scale = 0.42 + 0.58 * ratio;
    const cx = px + size * 0.5;
    const cy = py + size * 0.5;

    // Dark umber host rock
    drawRockOutcrop(
      ctx,
      cx,
      cy + 0.8 * scale,
      12.4 * scale,
      8.8 * scale,
      0.18,
      '#362a1d',
      '#4d3c28',
      '#685134'
    );

    // Gleaming golden crystalline veins (#facc15 / #fde047)
    const goldVeins: ReadonlyArray<readonly [number, number, number, number, string, string]> = [
      [-6.2, -3.6, 5.0, 9.2, '#ca8a04', '#fde047'],
      [3.8, -4.4, 4.5, 8.2, '#eab308', '#fef08a'],
      [5.0, 3.0, 4.6, 7.6, '#ca8a04', '#facc15'],
      [-2.8, 3.8, 4.2, 6.8, '#eab308', '#fde047'],
    ];

    for (let i = 0; i < goldVeins.length; i += 1) {
      const gv = goldVeins[i];
      if (!gv) continue;
      if (i >= 2 && ratio < 0.4) continue;
      const [ox, oy, cw, ch, baseCol, brightCol] = gv;
      const bx = cx + ox * scale;
      const by = cy + oy * scale;
      const w = cw * scale;
      const h = ch * scale;

      const shard: Array<[number, number]> = [
        [bx, by - h * 0.65],
        [bx + w * 0.62, by - h * 0.08],
        [bx + w * 0.2, by + h * 0.52],
        [bx - w * 0.58, by + h * 0.14],
      ];
      drawPolygon(ctx, shard);
      ctx.fillStyle = baseCol;
      ctx.fill();
      ctx.strokeStyle = '#1c1917';
      ctx.lineWidth = 0.85;
      ctx.stroke();

      const facet: Array<[number, number]> = [
        [bx, by - h * 0.62],
        [bx + w * 0.5, by - h * 0.08],
        [bx, by + h * 0.16],
      ];
      drawPolygon(ctx, facet);
      ctx.fillStyle = brightCol;
      ctx.fill();
    }

    // Subtle golden sparkle gleam
    const phase = tileRand(x, y, variant, 210) * Math.PI * 2;
    const glint = Math.max(0, Math.sin(now * 0.0042 + phase));
    if (glint > 0.55) {
      const gAlpha = ((glint - 0.55) / 0.45) * 0.9;
      const gx = cx - 5.2 * scale;
      const gy = cy - 6.2 * scale;
      ctx.save();
      ctx.globalAlpha = gAlpha;
      ctx.strokeStyle = '#fef9c3';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(gx - 3.2, gy);
      ctx.lineTo(gx + 3.2, gy);
      ctx.moveTo(gx, gy - 3.2);
      ctx.lineTo(gx, gy + 3.2);
      ctx.stroke();
      ctx.restore();
    }

    if (ratio < 0.99) {
      drawDepletionBar(ctx, px, py, size, ratio, '#facc15');
    }
    return;
  }

  // diamond_ore: deep obsidian-slate crater rock with luminous cyan diamond prisms
  const ratio =
    tile.maxResourceAmount > 0 ? clamp(tile.resourceAmount / tile.maxResourceAmount, 0, 1) : 1;

  ctx.fillStyle = variant % 2 === 0 ? '#141b26' : '#101620';
  ctx.fillRect(px, py, size, size);

  // Obsidian crater rim depression
  ctx.beginPath();
  ctx.ellipse(px + size * 0.5, py + size * 0.5, size * 0.39, size * 0.34, 0.2, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(2, 6, 23, 0.55)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(51, 65, 85, 0.55)';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // Subtle luminous cyan crystal specks
  ctx.fillStyle = 'rgba(34, 211, 238, 0.26)';
  for (let i = 0; i < 4; i += 1) {
    const sx = px + 5 + tileRand(x, y, variant, 220 + i * 2) * (size - 10);
    const sy = py + 5 + tileRand(x, y, variant, 221 + i * 2) * (size - 10);
    ctx.fillRect(sx, sy, 2, 2);
  }

  if (building) {
    drawRockOutcrop(ctx, px + 8, py + 9, 4.2, 3.0, 0.5, '#1e293b', '#0891b2', '#67e8f9');
    drawRockOutcrop(ctx, px + size - 8, py + size - 8, 4.0, 2.9, 1.4, '#1e293b', '#22d3ee', '#cffafe');
    if (ratio < 0.99) {
      drawDepletionBar(ctx, px, py, size, ratio, '#22d3ee');
    }
    return;
  }

  const scale = 0.42 + 0.58 * ratio;
  const cx = px + size * 0.5;
  const cy = py + size * 0.5;

  // Obsidian host crater spire
  drawRockOutcrop(
    ctx,
    cx,
    cy + 1 * scale,
    11.8 * scale,
    8.4 * scale,
    -0.25,
    '#1e293b',
    '#334155',
    '#475569'
  );

  // Sharp luminous cyan diamond prisms (#22d3ee / #a5f3fc)
  const prisms: ReadonlyArray<readonly [number, number, number, number, string, string]> = [
    [-4.8, -3.4, 5.2, 9.6, '#0891b2', '#a5f3fc'],
    [4.4, -3.2, 4.8, 8.8, '#06b6d4', '#cffafe'],
    [1.2, 3.6, 4.6, 8.0, '#22d3ee', '#ecfeff'],
    [-5.2, 3.4, 3.8, 6.8, '#0891b2', '#67e8f9'],
  ];

  for (let i = 0; i < prisms.length; i += 1) {
    const pr = prisms[i];
    if (!pr) continue;
    if (i >= 2 && ratio < 0.4) continue;
    const [ox, oy, pw, ph, bodyCol, hiCol] = pr;
    const bx = cx + ox * scale;
    const by = cy + oy * scale;
    const w = pw * scale;
    const h = ph * scale;

    // Sharp faceted diamond prism
    const diamondPoly: Array<[number, number]> = [
      [bx, by - h * 0.68],
      [bx + w * 0.58, by - h * 0.06],
      [bx, by + h * 0.58],
      [bx - w * 0.58, by - h * 0.06],
    ];
    drawPolygon(ctx, diamondPoly);
    ctx.fillStyle = bodyCol;
    ctx.fill();
    ctx.strokeStyle = '#020617';
    ctx.lineWidth = 0.9;
    ctx.stroke();

    // Bright specular crown facet
    const crownFacet: Array<[number, number]> = [
      [bx, by - h * 0.65],
      [bx + w * 0.5, by - h * 0.08],
      [bx, by + h * 0.05],
      [bx - w * 0.25, by - h * 0.14],
    ];
    drawPolygon(ctx, crownFacet);
    ctx.fillStyle = hiCol;
    ctx.fill();
  }

  // Luminous cyan sparkle gleam
  const dPhase = tileRand(x, y, variant, 230) * Math.PI * 2;
  const dGlint = 0.5 + 0.5 * Math.sin(now * 0.0052 + dPhase);
  if (dGlint > 0.48) {
    const alpha = ((dGlint - 0.48) / 0.52) * 0.95;
    const sx = cx + 4.2 * scale;
    const sy = cy - 6.0 * scale;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.arc(sx, sy, 3.6, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(34, 211, 238, 0.35)';
    ctx.fill();
    ctx.strokeStyle = '#ecfeff';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(sx - 4, sy);
    ctx.lineTo(sx + 4, sy);
    ctx.moveTo(sx, sy - 4);
    ctx.lineTo(sx, sy + 4);
    ctx.stroke();
    ctx.restore();
  }

  if (ratio < 0.99) {
    drawDepletionBar(ctx, px, py, size, ratio, '#22d3ee');
  }
}

// ============================================================================
// BUILDING RENDERER (ERAS 1–4 + AUTO-CONNECTING WALLS)
// ============================================================================

function drawBuilding(
  ctx: CanvasRenderingContext2D,
  type: BuildingId,
  px: number,
  py: number,
  size: number,
  now: number,
  animate: boolean,
  isGhost: boolean,
  currentEra: EraId,
  drawCtx?: BuildingDrawContext
): void {
  ctx.save();
  if (isGhost) {
    ctx.globalAlpha = 0.72;
  }

  const pad = 5;
  const bx = px + pad;
  const by = py + pad;
  const bw = size - pad * 2;
  const bh = size - pad * 2;

  if (type === 'town_hall') {
    const thPad = 2.5;
    const tx = px + thPad;
    const ty = py + thPad;
    const tw = size - thPad * 2;
    const th = size - thPad * 2;

    const auraColor =
      currentEra >= 4
        ? 'rgba(34, 211, 238, 0.54)'
        : currentEra >= 3
          ? 'rgba(56, 189, 248, 0.48)'
          : currentEra >= 2
            ? 'rgba(16, 185, 129, 0.42)'
            : 'rgba(245, 158, 11, 0.36)';
    ctx.strokeStyle = auraColor;
    ctx.lineWidth = 2;
    ctx.strokeRect(px + 1, py + 1, size - 2, size - 2);

    roundedRectPath(ctx, tx + 2, ty + 2.5, tw, th, 3);
    ctx.fillStyle = 'rgba(2, 6, 23, 0.62)';
    ctx.fill();

    roundedRectPath(ctx, tx, ty, tw, th, 3);
    ctx.fillStyle = '#475569';
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
    ctx.lineWidth = 0.9;
    ctx.strokeRect(tx + 2.5, ty + 2.5, tw - 5, th - 5);

    const cornerAccent = currentEra >= 3 ? '#38bdf8' : currentEra >= 2 ? '#10b981' : '#f59e0b';
    ctx.fillStyle = cornerAccent;
    ctx.fillRect(tx + 2, ty + 2, 4, 4);
    ctx.fillRect(tx + tw - 6, ty + 2, 4, 4);
    ctx.fillRect(tx + 2, ty + th - 6, 4, 4);
    ctx.fillRect(tx + tw - 6, ty + th - 6, 4, 4);

    const hallX = tx + 6;
    const hallY = ty + 6;
    const hallW = tw - 12;
    const hallH = th - 12;

    ctx.fillStyle = '#64748b';
    ctx.fillRect(hallX, hallY, hallW, hallH);
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.4;
    ctx.strokeRect(hallX, hallY, hallW, hallH);

    const r1X = hallX + 2;
    const r1Y = hallY + 2;
    const r1W = hallW - 4;
    const r1H = hallH - 4;
    ctx.fillStyle = currentEra >= 3 ? '#0369a1' : '#b45309';
    ctx.fillRect(r1X, r1Y, r1W, r1H);
    ctx.strokeStyle = currentEra >= 3 ? '#082f49' : '#451a03';
    ctx.lineWidth = 1.1;
    ctx.strokeRect(r1X, r1Y, r1W, r1H);

    const r2X = r1X + 4;
    const r2Y = r1Y + 4;
    const r2W = r1W - 8;
    const r2H = r1H - 8;
    ctx.fillStyle = currentEra >= 3 ? '#38bdf8' : '#f59e0b';
    ctx.fillRect(r2X, r2Y, r2W, r2H);
    ctx.strokeStyle = currentEra >= 3 ? '#0c4a6e' : '#78350f';
    ctx.lineWidth = 1;
    ctx.strokeRect(r2X, r2Y, r2W, r2H);

    const cx = px + size * 0.5;
    const cy = py + size * 0.5;
    ctx.fillStyle = currentEra >= 3 ? '#e0f2fe' : currentEra >= 2 ? '#34d399' : '#fde68a';
    ctx.fillRect(cx - 4.5, cy - 4.5, 9, 9);
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1;
    ctx.strokeRect(cx - 4.5, cy - 4.5, 9, 9);
    ctx.fillStyle = '#fef3c7';
    ctx.fillRect(cx - 2, cy - 2, 4, 4);

    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(cx - 5, hallY + hallH, 10, 4);
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(cx - 6, hallY + hallH + 2.5, 12, 2);

    const poleX = tx + tw - 8.5;
    const poleBaseY = ty + 11;
    const wave = animate && !isGhost ? Math.sin(now * 0.007) * 1.8 : 0.4;

    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(poleX, poleBaseY);
    ctx.lineTo(poleX, poleBaseY - 9.5);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(poleX + 0.5, poleBaseY - 9.5);
    ctx.quadraticCurveTo(
      poleX + 5.5,
      poleBaseY - 10.5 + wave,
      poleX + 10.5,
      poleBaseY - 8.5 - wave * 0.6
    );
    ctx.lineTo(poleX + 9, poleBaseY - 5.2 - wave * 0.5);
    ctx.quadraticCurveTo(poleX + 5, poleBaseY - 6.2 + wave, poleX + 0.5, poleBaseY - 4.8);
    ctx.closePath();

    if (currentEra >= 3) {
      ctx.fillStyle = '#0ea5e9';
      ctx.fill();
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 1.1;
      ctx.stroke();
      ctx.fillStyle = '#fef08a';
      ctx.fillRect(poleX + 3, poleBaseY - 8.1 + wave * 0.35, 3, 2);
    } else if (currentEra >= 2) {
      ctx.fillStyle = '#10b981';
      ctx.fill();
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 1.1;
      ctx.stroke();
      ctx.fillStyle = '#fde047';
      ctx.fillRect(poleX + 3, poleBaseY - 8.1 + wave * 0.35, 3, 2);
    } else {
      ctx.fillStyle = '#fbbf24';
      ctx.fill();
      ctx.strokeStyle = '#78350f';
      ctx.lineWidth = 0.9;
      ctx.stroke();
    }

    ctx.restore();
    return;
  }

  if (type === 'cabin') {
    roundedRectPath(ctx, bx + 2.5, by + 3, bw, bh, 3);
    ctx.fillStyle = 'rgba(2, 6, 23, 0.55)';
    ctx.fill();

    roundedRectPath(ctx, bx, by, bw, bh, 3);
    ctx.fillStyle = '#475569';
    ctx.fill();
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#64748b';
    ctx.fillRect(bx + 2, by + 2, bw - 4, 2);

    const rx = bx + 3.5;
    const ry = by + 4;
    const rw = bw - 7;
    const rh = bh - 11;
    const midY = ry + rh * 0.48;

    ctx.fillStyle = '#c2610c';
    ctx.fillRect(rx, ry, rw, midY - ry);
    ctx.fillStyle = '#8a3c0c';
    ctx.fillRect(rx, midY, rw, ry + rh - midY);

    ctx.strokeStyle = 'rgba(15, 23, 42, 0.3)';
    ctx.lineWidth = 1;
    for (let lx = rx + 6; lx < rx + rw - 3; lx += 6) {
      ctx.beginPath();
      ctx.moveTo(lx, ry);
      ctx.lineTo(lx, ry + rh);
      ctx.stroke();
    }

    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.4;
    ctx.strokeRect(rx, ry, rw, rh);

    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(rx - 1, midY - 1.5, rw + 2, 3);

    ctx.fillStyle = '#64748b';
    ctx.fillRect(rx + rw - 8, ry + 2.5, 5.5, 5.5);
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1;
    ctx.strokeRect(rx + rw - 8, ry + 2.5, 5.5, 5.5);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(rx + rw - 6.5, ry + 4, 2.5, 2.5);

    const winW = 7;
    const winH = 5;
    const winX = px + size * 0.5 - winW / 2;
    const winY = ry + rh + 1;
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(winX - 1.5, winY - 1, winW + 3, winH + 2);
    ctx.fillStyle = '#fbbf24';
    ctx.fillRect(winX, winY, winW, winH);
    ctx.fillStyle = '#fef3c7';
    ctx.fillRect(winX + 1.5, winY + 1, winW - 3, winH - 2.5);
    ctx.restore();
    return;
  }

  if (type === 'rural_house') {
    const rPad = 3.5;
    const rx = px + rPad;
    const ry = py + rPad;
    const rw = size - rPad * 2;
    const rh = size - rPad * 2;

    roundedRectPath(ctx, rx + 2.2, ry + 2.8, rw, rh, 3);
    ctx.fillStyle = 'rgba(2, 6, 23, 0.58)';
    ctx.fill();

    roundedRectPath(ctx, rx, ry, rw, rh, 3);
    ctx.fillStyle = '#3f4b3b';
    ctx.fill();
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    const gx = rx + rw * 0.5;
    const gy = ry + rh * 0.52;
    const gw = rw * 0.44;
    const gh = rh * 0.41;
    ctx.fillStyle = '#3b2f1c';
    ctx.fillRect(gx, gy, gw, gh);
    ctx.strokeStyle = '#92400e';
    ctx.lineWidth = 1;
    ctx.strokeRect(gx, gy, gw, gh);
    for (let row = 0; row < 3; row += 1) {
      const vy = gy + 3 + row * 4.5;
      if (vy < gy + gh - 2) {
        ctx.fillStyle = row % 2 === 0 ? '#4ade80' : '#84cc16';
        ctx.fillRect(gx + 2.5, vy, gw - 5, 2.2);
      }
    }

    const topX = rx + 2;
    const topY = ry + 2;
    const topW = rw - 4;
    const topH = rh * 0.46;

    const leftX = rx + 2;
    const leftY = topY + topH - 2;
    const leftW = rw * 0.44;
    const leftH = rh - topH - 2;

    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(topX - 0.5, topY + topH - 1, topW + 1, 3);
    ctx.fillRect(leftX + leftW - 1, leftY, 2.5, leftH + 0.5);

    const topMidY = topY + topH * 0.48;
    ctx.fillStyle = '#ea580c';
    ctx.fillRect(topX, topY, topW, topMidY - topY);
    ctx.fillStyle = '#9a3412';
    ctx.fillRect(topX, topMidY, topW, topY + topH - topMidY);
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.3;
    ctx.strokeRect(topX, topY, topW, topH);

    const leftMidX = leftX + leftW * 0.5;
    ctx.fillStyle = '#c2410c';
    ctx.fillRect(leftX, leftY, leftMidX - leftX, leftH);
    ctx.fillStyle = '#7c2d12';
    ctx.fillRect(leftMidX, leftY, leftX + leftW - leftMidX, leftH);
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.3;
    ctx.strokeRect(leftX, leftY, leftW, leftH);

    ctx.fillStyle = '#fbbf24';
    ctx.fillRect(topX + 1, topMidY - 1.3, topW - 2, 2.6);
    ctx.fillRect(leftMidX - 1.3, topMidY, 2.6, leftY + leftH - topMidY - 1);

    ctx.fillStyle = '#64748b';
    ctx.fillRect(topX + topW - 7.5, topY + 2, 5, 5);
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 0.9;
    ctx.strokeRect(topX + topW - 7.5, topY + 2, 5, 5);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(topX + topW - 6.2, topY + 3.3, 2.4, 2.4);

    ctx.fillStyle = '#fde047';
    ctx.fillRect(topX + topW * 0.62, topY + topH - 1.5, 6, 3.2);
    ctx.fillRect(leftX + leftW - 1.5, leftY + leftH * 0.35, 3, 5.5);
    ctx.fillStyle = '#fef9c3';
    ctx.fillRect(topX + topW * 0.62 + 1.2, topY + topH - 0.8, 3.6, 1.8);

    ctx.restore();
    return;
  }

  if (type === 'farm') {
    const fPad = 3;
    const fx = px + fPad;
    const fy = py + fPad;
    const fw = size - fPad * 2;
    const fh = size - fPad * 2;

    ctx.fillStyle = '#3b2e19';
    ctx.fillRect(fx, fy, fw, fh);

    const rows = 5;
    const rowSpacing = (fh - 8) / rows;
    for (let r = 0; r < rows; r += 1) {
      const baseRowY = fy + 5 + r * rowSpacing;
      const sway =
        animate && !isGhost ? Math.sin(now * 0.0032 + r * 0.9 + px * 0.05) * 1.6 : 0;

      ctx.fillStyle = '#241b0d';
      ctx.fillRect(fx + 3, baseRowY + 2.8, fw - 6, 1.8);

      ctx.fillStyle = r % 2 === 0 ? '#ca8a04' : '#84cc16';
      ctx.fillRect(fx + 3.5 + sway * 0.35, baseRowY, fw - 7, 3.4);

      ctx.fillStyle = r % 2 === 0 ? '#facc15' : '#bef264';
      for (let sx = fx + 5; sx < fx + fw - 7; sx += 5.5) {
        ctx.fillRect(sx + sway, baseRowY - 0.8, 3.2, 1.8);
      }
    }

    ctx.fillStyle = '#eab308';
    ctx.fillRect(fx + fw - 10, fy + 3, 7, 5);
    ctx.strokeStyle = '#713f12';
    ctx.lineWidth = 0.9;
    ctx.strokeRect(fx + fw - 10, fy + 3, 7, 5);
    ctx.beginPath();
    ctx.moveTo(fx + fw - 6.5, fy + 3);
    ctx.lineTo(fx + fw - 6.5, fy + 8);
    ctx.stroke();

    ctx.strokeStyle = '#b45309';
    ctx.lineWidth = 1.6;
    ctx.strokeRect(fx + 0.8, fy + 0.8, fw - 1.6, fh - 1.6);

    ctx.fillStyle = '#78350f';
    const posts: ReadonlyArray<readonly [number, number]> = [
      [fx, fy],
      [fx + fw * 0.5, fy],
      [fx + fw, fy],
      [fx + fw, fy + fh * 0.5],
      [fx + fw, fy + fh],
      [fx + fw * 0.5, fy + fh],
      [fx, fy + fh],
      [fx, fy + fh * 0.5],
    ];
    for (const [postX, postY] of posts) {
      ctx.fillRect(postX - 1.5, postY - 1.5, 3, 3);
    }

    ctx.restore();
    return;
  }

  if (type === 'silo') {
    roundedRectPath(ctx, bx + 2, by + 2.5, bw, bh, 3);
    ctx.fillStyle = 'rgba(2, 6, 23, 0.56)';
    ctx.fill();

    roundedRectPath(ctx, bx, by, bw, bh, 3);
    ctx.fillStyle = '#334155';
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    const cx = px + size * 0.45;
    const cy = py + size * 0.46;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(0.68);
    ctx.fillStyle = '#92400e';
    ctx.fillRect(4, -3, 15, 6);
    ctx.strokeStyle = '#1c1917';
    ctx.lineWidth = 1;
    ctx.strokeRect(4, -3, 15, 6);
    ctx.fillStyle = '#facc15';
    ctx.fillRect(8, -1.2, 9, 2.4);
    ctx.restore();

    ctx.beginPath();
    ctx.arc(cx + 2.4, cy + 3, 13, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(2, 6, 23, 0.55)';
    ctx.fill();

    const towerGrad = ctx.createRadialGradient(cx - 4, cy - 4, 2, cx, cy, 13.5);
    towerGrad.addColorStop(0, '#e2e8f0');
    towerGrad.addColorStop(0.55, '#94a3b8');
    towerGrad.addColorStop(1, '#475569');

    ctx.beginPath();
    ctx.arc(cx, cy, 13, 0, Math.PI * 2);
    ctx.fillStyle = towerGrad;
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, 9.2, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.45)';
    ctx.lineWidth = 1.1;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, 12.2, -Math.PI * 0.9, -Math.PI * 0.35);
    ctx.closePath();
    ctx.fillStyle = 'rgba(248, 250, 252, 0.38)';
    ctx.fill();

    ctx.beginPath();
    ctx.arc(cx, cy, 5.2, 0, Math.PI * 2);
    ctx.fillStyle = '#65a30d';
    ctx.fill();
    ctx.strokeStyle = '#1a2e05';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, 2.1, 0, Math.PI * 2);
    ctx.fillStyle = '#f8fafc';
    ctx.fill();

    ctx.fillStyle = '#d6d3d1';
    ctx.fillRect(bx + 2.5, by + bh - 8, 5, 5.5);
    ctx.strokeStyle = '#44403c';
    ctx.lineWidth = 0.8;
    ctx.strokeRect(bx + 2.5, by + bh - 8, 5, 5.5);

    ctx.restore();
    return;
  }

  if (type === 'mill') {
    const cx = px + size * 0.5;
    const cy = py + size * 0.5;

    roundedRectPath(ctx, bx + 2, by + 2.5, bw, bh, 4);
    ctx.fillStyle = 'rgba(2, 6, 23, 0.54)';
    ctx.fill();

    roundedRectPath(ctx, bx, by, bw, bh, 4);
    ctx.fillStyle = '#3f4956';
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    const octPts: Array<[number, number]> = [];
    const octR = 11.5;
    for (let i = 0; i < 8; i += 1) {
      const a = (i * Math.PI) / 4 + Math.PI / 8;
      octPts.push([cx + Math.cos(a) * octR, cy + Math.sin(a) * octR]);
    }
    drawPolygon(ctx, octPts);
    ctx.fillStyle = '#92400e';
    ctx.fill();
    ctx.strokeStyle = '#1c1917';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, 7.2, 0, Math.PI * 2);
    ctx.fillStyle = '#64748b';
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.1;
    ctx.stroke();

    const sailAngle = animate && !isGhost ? (now * 0.0022) % (Math.PI * 2) : 0.42;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(sailAngle);

    ctx.fillStyle = 'rgba(2, 6, 23, 0.35)';
    for (let i = 0; i < 4; i += 1) {
      ctx.save();
      ctx.rotate((i * Math.PI) / 2);
      ctx.fillRect(4, -0.5, 16, 6);
      ctx.restore();
    }

    for (let i = 0; i < 4; i += 1) {
      ctx.save();
      ctx.rotate((i * Math.PI) / 2);
      ctx.fillStyle = '#d97706';
      ctx.fillRect(0, -1.2, 20.5, 2.4);

      ctx.fillStyle = 'rgba(254, 243, 199, 0.92)';
      ctx.fillRect(5, 1, 14.5, 5.2);
      ctx.strokeStyle = '#78350f';
      ctx.lineWidth = 0.9;
      ctx.strokeRect(5, 1, 14.5, 5.2);

      ctx.strokeStyle = 'rgba(120, 53, 15, 0.55)';
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      ctx.moveTo(9.8, 1);
      ctx.lineTo(9.8, 6.2);
      ctx.moveTo(14.6, 1);
      ctx.lineTo(14.6, 6.2);
      ctx.stroke();
      ctx.restore();
    }

    ctx.beginPath();
    ctx.arc(0, 0, 3.2, 0, Math.PI * 2);
    ctx.fillStyle = '#a3e635';
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.restore();
    ctx.restore();
    return;
  }

  if (type === 'market') {
    const mPad = 3;
    const mx = px + mPad;
    const my = py + mPad;
    const mw = size - mPad * 2;
    const mh = size - mPad * 2;

    roundedRectPath(ctx, mx + 2, my + 2.5, mw, mh, 3);
    ctx.fillStyle = 'rgba(2, 6, 23, 0.56)';
    ctx.fill();

    roundedRectPath(ctx, mx, my, mw, mh, 3);
    ctx.fillStyle = '#475569';
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.24)';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(mx + mw * 0.5, my + 2);
    ctx.lineTo(mx + mw * 0.5, my + mh - 2);
    ctx.moveTo(mx + 2, my + mh * 0.5);
    ctx.lineTo(mx + mw - 2, my + mh * 0.5);
    ctx.stroke();

    const drawStall = (
      sx: number,
      sy: number,
      sw: number,
      sh: number,
      stripeA: string,
      stripeB: string
    ) => {
      ctx.fillStyle = 'rgba(2, 6, 23, 0.45)';
      ctx.fillRect(sx + 1.5, sy + 2, sw, sh);
      const stripeCount = 4;
      const stripeW = sw / stripeCount;
      for (let i = 0; i < stripeCount; i += 1) {
        ctx.fillStyle = i % 2 === 0 ? stripeA : stripeB;
        ctx.fillRect(sx + i * stripeW, sy, stripeW + 0.3, sh);
      }
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.1;
      ctx.strokeRect(sx, sy, sw, sh);
    };

    drawStall(mx + 3, my + 3, 16, 11, '#10b981', '#ecfdf5');
    drawStall(mx + mw - 19, my + 3, 16, 11, '#f59e0b', '#fef3c7');
    drawStall(mx + 4, my + mh - 14, 18, 11, '#ea580c', '#ffedd5');

    const cx = mx + mw - 15;
    const cy = my + mh - 14;
    ctx.fillStyle = '#b45309';
    ctx.fillRect(cx, cy, 6, 6);
    ctx.fillRect(cx + 6.8, cy + 2, 5.5, 5.5);
    ctx.strokeStyle = '#1c1917';
    ctx.lineWidth = 0.9;
    ctx.strokeRect(cx, cy, 6, 6);
    ctx.strokeRect(cx + 6.8, cy + 2, 5.5, 5.5);

    ctx.beginPath();
    ctx.arc(cx + 4, cy + 10, 3, 0, Math.PI * 2);
    ctx.fillStyle = '#92400e';
    ctx.fill();
    ctx.strokeStyle = '#1c1917';
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(mx + mw * 0.5, my + mh * 0.5, 2.6, 0, Math.PI * 2);
    ctx.fillStyle = '#34d399';
    ctx.fill();

    ctx.restore();
    return;
  }

  if (type === 'lumber_mill') {
    roundedRectPath(ctx, bx + 2.5, by + 3, bw, bh, 2);
    ctx.fillStyle = 'rgba(2, 6, 23, 0.58)';
    ctx.fill();

    roundedRectPath(ctx, bx, by, bw, bh, 2);
    ctx.fillStyle = '#334155';
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
    ctx.lineWidth = 1;
    ctx.strokeRect(bx + 2, by + 2, bw - 4, bh - 4);

    const shedX = bx + 2.5;
    const shedY = by + 3;
    const shedW = bw * 0.56;
    const shedH = bh - 6;

    ctx.fillStyle = '#1e293b';
    ctx.fillRect(shedX, shedY, shedW, shedH);

    ctx.fillStyle = '#334155';
    for (let ribY = shedY + 3; ribY < shedY + shedH - 2; ribY += 5) {
      ctx.fillRect(shedX + 1.5, ribY, shedW - 3, 2);
    }

    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.4;
    ctx.strokeRect(shedX, shedY, shedW, shedH);
    ctx.fillStyle = '#64748b';
    ctx.fillRect(shedX + shedW * 0.5 - 1, shedY, 2, shedH);

    const sawCx = shedX + shedW + 6.5;
    const sawCy = by + 11.5;
    const sawR = 6.2;

    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(sawCx, sawCy, sawR + 1.5, 0, Math.PI * 2);
    ctx.fill();

    const angle = animate && !isGhost ? (now * 0.0045) % (Math.PI * 2) : 0.35;
    ctx.save();
    ctx.translate(sawCx, sawCy);
    ctx.rotate(angle);

    const teeth = 8;
    ctx.beginPath();
    for (let i = 0; i < teeth * 2; i += 1) {
      const a = (i * Math.PI) / teeth;
      const r = i % 2 === 0 ? sawR : sawR * 0.68;
      const tx = Math.cos(a) * r;
      const ty = Math.sin(a) * r;
      if (i === 0) ctx.moveTo(tx, ty);
      else ctx.lineTo(tx, ty);
    }
    ctx.closePath();
    ctx.fillStyle = '#f59e0b';
    ctx.fill();
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 0.9;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, 0, 2, 0, Math.PI * 2);
    ctx.fillStyle = '#fef3c7';
    ctx.fill();
    ctx.restore();

    const logX = shedX + shedW + 2.5;
    const logBaseY = by + bh - 15;
    const logW = bw - shedW - 7;
    for (let row = 0; row < 3; row += 1) {
      const ly = logBaseY + row * 4.2;
      ctx.fillStyle = row % 2 === 0 ? '#b45309' : '#92400e';
      ctx.fillRect(logX, ly, logW, 3.4);
      ctx.strokeStyle = '#1c1917';
      ctx.lineWidth = 0.8;
      ctx.strokeRect(logX, ly, logW, 3.4);
      ctx.fillStyle = '#fcd34d';
      ctx.fillRect(logX + logW - 2.4, ly + 0.5, 2, 2.4);
    }

    ctx.restore();
    return;
  }

  if (type === 'quarry') {
    roundedRectPath(ctx, bx + 2, by + 2.5, bw, bh, 3);
    ctx.fillStyle = 'rgba(2, 6, 23, 0.55)';
    ctx.fill();

    roundedRectPath(ctx, bx, by, bw, bh, 2);
    ctx.fillStyle = '#475569';
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#334155';
    ctx.fillRect(bx + 4, by + 4, bw - 8, bh - 8);
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(bx + 4, by + 4, bw - 8, bh - 8);

    ctx.fillStyle = '#18202c';
    ctx.fillRect(bx + 8.5, by + 8.5, bw - 17, bh - 17);
    ctx.strokeStyle = '#090d14';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(bx + 8.5, by + 8.5, bw - 17, bh - 17);

    ctx.fillStyle = '#0b1018';
    ctx.fillRect(bx + 12, by + 12, bw - 24, bh - 24);

    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(bx + 1.5, by + 1.5, 4, 2);
    ctx.fillRect(bx + bw - 5.5, by + 1.5, 4, 2);

    const blockX = bx + bw - 13;
    const blockY = by + bh - 10;
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(blockX, blockY, 5, 4);
    ctx.fillRect(blockX + 5.5, blockY, 5, 4);
    ctx.fillRect(blockX + 2.5, blockY - 4.2, 5.2, 4);
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(blockX, blockY, 5, 1.2);
    ctx.fillRect(blockX + 5.5, blockY, 5, 1.2);
    ctx.fillRect(blockX + 2.5, blockY - 4.2, 5.2, 1.2);
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 0.8;
    ctx.strokeRect(blockX, blockY, 5, 4);
    ctx.strokeRect(blockX + 5.5, blockY, 5, 4);
    ctx.strokeRect(blockX + 2.5, blockY - 4.2, 5.2, 4);

    const turretX = bx + 7;
    const turretY = by + 7.5;
    const sway = animate && !isGhost ? Math.sin(now * 0.0022) * 1.4 : 0;
    const tipX = bx + bw * 0.62 + sway;
    const tipY = by + bh * 0.54 - sway * 0.4;

    ctx.strokeStyle = 'rgba(2, 6, 23, 0.55)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(turretX + 1.5, turretY + 2.5);
    ctx.lineTo(tipX + 1.5, tipY + 2.5);
    ctx.stroke();

    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'square';
    ctx.beginPath();
    ctx.moveTo(turretX, turretY);
    ctx.lineTo(tipX, tipY);
    ctx.stroke();

    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 1.2;
    ctx.setLineDash([2.5, 2.5]);
    ctx.beginPath();
    ctx.moveTo(turretX, turretY);
    ctx.lineTo(tipX, tipY);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = '#64748b';
    ctx.fillRect(turretX - 4, turretY - 4, 8, 8);
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(turretX - 4, turretY - 4, 8, 8);
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(turretX - 1.5, turretY - 1.5, 3, 3);

    ctx.beginPath();
    ctx.arc(tipX, tipY, 2.8, 0, Math.PI * 2);
    ctx.fillStyle = '#f59e0b';
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.restore();
    return;
  }

  // ---- DEFENSIVE BUILDINGS (ERA 1–3 EVOLVABLE WALL & WATCHTOWER) ----

  if (type === 'wall') {
    const level = drawCtx?.level ?? 1;
    const nb = drawCtx?.wallNeighbors ?? { n: false, e: false, s: false, w: false };
    const cx = px + size * 0.5;
    const cy = py + size * 0.5;

    if (level >= 3) {
      // LEVEL 3: Muralha de Aço Fortificada (dark titanium bulkheads + steel ribs + cyan-steel rivets)
      const armT = 18;
      const halfT = armT / 2;
      const hubS = 24;
      const halfH = hubS / 2;

      // Ground drop shadow
      ctx.fillStyle = 'rgba(2, 6, 23, 0.62)';
      if (nb.n) ctx.fillRect(cx - halfT + 2, py + 2, armT, cy - py);
      if (nb.s) ctx.fillRect(cx - halfT + 2, cy + 2, armT, py + size - cy);
      if (nb.w) ctx.fillRect(px + 2, cy - halfT + 2, cx - px, armT);
      if (nb.e) ctx.fillRect(cx + 2, cy - halfT + 2, px + size - cx, armT);
      roundedRectPath(ctx, cx - halfH + 2, cy - halfH + 2.5, hubS, hubS, 3);
      ctx.fill();

      // Connecting heavy steel bulkheads
      const drawSteelArm = (x: number, y: number, w: number, h: number, vertical: boolean) => {
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(x, y, w, h);
        ctx.fillStyle = '#334155';
        if (vertical) {
          ctx.fillRect(x + 2.5, y, w - 5, h);
          // Steel armor cross-ribs
          ctx.fillStyle = '#64748b';
          for (let ry = y + 3; ry < y + h - 2; ry += 6) {
            ctx.fillRect(x + 2, ry, w - 4, 2);
          }
          // Cyan reinforcement conduit spine
          ctx.fillStyle = '#38bdf8';
          ctx.fillRect(x + w * 0.5 - 1, y, 2, h);
        } else {
          ctx.fillRect(x, y + 2.5, w, h - 5);
          ctx.fillStyle = '#64748b';
          for (let rx = x + 3; rx < x + w - 2; rx += 6) {
            ctx.fillRect(rx, y + 2, 2, h - 4);
          }
          ctx.fillStyle = '#38bdf8';
          ctx.fillRect(x, y + h * 0.5 - 1, w, 2);
        }
        ctx.strokeStyle = '#090d14';
        ctx.lineWidth = 1.4;
        ctx.strokeRect(x, y, w, h);
      };

      if (nb.n) drawSteelArm(cx - halfT, py, armT, cy - py, true);
      if (nb.s) drawSteelArm(cx - halfT, cy, armT, py + size - cy, true);
      if (nb.w) drawSteelArm(px, cy - halfT, cx - px, armT, false);
      if (nb.e) drawSteelArm(cx, cy - halfT, px + size - cx, armT, false);

      // Central heavy titanium bastion block
      roundedRectPath(ctx, cx - halfH, cy - halfH, hubS, hubS, 2.5);
      ctx.fillStyle = '#1e293b';
      ctx.fill();
      ctx.strokeStyle = '#090d14';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // Inner armored plate + diagonal steel ribs
      ctx.fillStyle = '#334155';
      ctx.fillRect(cx - halfH + 3.5, cy - halfH + 3.5, hubS - 7, hubS - 7);
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 1.1;
      ctx.strokeRect(cx - halfH + 3.5, cy - halfH + 3.5, hubS - 7, hubS - 7);

      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(cx - 5.5, cy - 5.5);
      ctx.lineTo(cx + 5.5, cy + 5.5);
      ctx.moveTo(cx + 5.5, cy - 5.5);
      ctx.lineTo(cx - 5.5, cy + 5.5);
      ctx.stroke();

      // Core steel cap
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(cx - 4, cy - 4, 8, 8);
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(cx - 1.8, cy - 1.8, 3.6, 3.6);

      // 4 glowing cyan-steel corner rivets (#38bdf8)
      const rivetOff = halfH - 3.2;
      const rivets: ReadonlyArray<readonly [number, number]> = [
        [cx - rivetOff, cy - rivetOff],
        [cx + rivetOff, cy - rivetOff],
        [cx - rivetOff, cy + rivetOff],
        [cx + rivetOff, cy + rivetOff],
      ];
      for (const [rx, ry] of rivets) {
        ctx.beginPath();
        ctx.arc(rx, ry, 1.8, 0, Math.PI * 2);
        ctx.fillStyle = '#38bdf8';
        ctx.fill();
        ctx.beginPath();
        ctx.arc(rx - 0.4, ry - 0.4, 0.7, 0, Math.PI * 2);
        ctx.fillStyle = '#e0f2fe';
        ctx.fill();
      }
    } else if (level === 2) {
      // LEVEL 2: Muralha de Pedra (cut-stone fortress rampart + corner merlons + seamless stone walls)
      const armT = 15;
      const halfT = armT / 2;
      const hubS = 21;
      const halfH = hubS / 2;

      // Ground shadow
      ctx.fillStyle = 'rgba(2, 6, 23, 0.56)';
      if (nb.n) ctx.fillRect(cx - halfT + 2, py + 2, armT, cy - py);
      if (nb.s) ctx.fillRect(cx - halfT + 2, cy + 2, armT, py + size - cy);
      if (nb.w) ctx.fillRect(px + 2, cy - halfT + 2, cx - px, armT);
      if (nb.e) ctx.fillRect(cx + 2, cy - halfT + 2, px + size - cx, armT);
      ctx.fillRect(cx - halfH + 2, cy - halfH + 2.5, hubS, hubS);

      const drawStoneArm = (x: number, y: number, w: number, h: number, vertical: boolean) => {
        ctx.fillStyle = '#64748b';
        ctx.fillRect(x, y, w, h);
        // Recessed stone parapet walkway
        ctx.fillStyle = '#475569';
        if (vertical) {
          ctx.fillRect(x + 3.2, y, w - 6.4, h);
          // Light cut-stone merlon notches along sides
          ctx.fillStyle = '#94a3b8';
          for (let ry = y + 2; ry < y + h - 3; ry += 7) {
            ctx.fillRect(x + 0.8, ry, 2.5, 4);
            ctx.fillRect(x + w - 3.3, ry, 2.5, 4);
          }
        } else {
          ctx.fillRect(x, y + 3.2, w, h - 6.4);
          ctx.fillStyle = '#94a3b8';
          for (let rx = x + 2; rx < x + w - 3; rx += 7) {
            ctx.fillRect(rx, y + 0.8, 4, 2.5);
            ctx.fillRect(rx, y + h - 3.3, 4, 2.5);
          }
        }
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 1.3;
        ctx.strokeRect(x, y, w, h);
      };

      if (nb.n) drawStoneArm(cx - halfT, py, armT, cy - py, true);
      if (nb.s) drawStoneArm(cx - halfT, cy, armT, py + size - cy, true);
      if (nb.w) drawStoneArm(px, cy - halfT, cx - px, armT, false);
      if (nb.e) drawStoneArm(cx, cy - halfT, px + size - cx, armT, false);

      // Central cut-stone rampart turret block
      ctx.fillStyle = '#64748b';
      ctx.fillRect(cx - halfH, cy - halfH, hubS, hubS);
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(cx - halfH, cy - halfH, hubS, hubS);

      // Recessed walkway core
      ctx.fillStyle = '#334155';
      ctx.fillRect(cx - halfH + 4, cy - halfH + 4, hubS - 8, hubS - 8);
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 1;
      ctx.strokeRect(cx - halfH + 4, cy - halfH + 4, hubS - 8, hubS - 8);

      // 4 crisp corner stone merlons
      ctx.fillStyle = '#cbd5e1';
      const mS = 5.2;
      ctx.fillRect(cx - halfH + 1, cy - halfH + 1, mS, mS);
      ctx.fillRect(cx + halfH - mS - 1, cy - halfH + 1, mS, mS);
      ctx.fillRect(cx - halfH + 1, cy + halfH - mS - 1, mS, mS);
      ctx.fillRect(cx + halfH - mS - 1, cy + halfH - mS - 1, mS, mS);

      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 0.85;
      ctx.strokeRect(cx - halfH + 1, cy - halfH + 1, mS, mS);
      ctx.strokeRect(cx + halfH - mS - 1, cy - halfH + 1, mS, mS);
      ctx.strokeRect(cx - halfH + 1, cy + halfH - mS - 1, mS, mS);
      ctx.strokeRect(cx + halfH - mS - 1, cy + halfH - mS - 1, mS, mS);
    } else {
      // LEVEL 1: Paliçada de Madeira (rugged brown timber posts + connecting palisade beams)
      const armT = 10.5;
      const halfT = armT / 2;

      // Ground shadow
      ctx.fillStyle = 'rgba(2, 6, 23, 0.5)';
      if (nb.n) ctx.fillRect(cx - halfT + 2, py + 2, armT, cy - py);
      if (nb.s) ctx.fillRect(cx - halfT + 2, cy + 2, armT, py + size - cy);
      if (nb.w) ctx.fillRect(px + 2, cy - halfT + 2, cx - px, armT);
      if (nb.e) ctx.fillRect(cx + 2, cy - halfT + 2, px + size - cx, armT);
      ctx.beginPath();
      ctx.arc(cx + 2, cy + 2.5, 9, 0, Math.PI * 2);
      ctx.fill();

      const drawWoodArm = (x: number, y: number, w: number, h: number, vertical: boolean) => {
        ctx.fillStyle = '#92400e';
        ctx.fillRect(x, y, w, h);
        // Sunlit beam highlight
        ctx.fillStyle = '#b45309';
        if (vertical) {
          ctx.fillRect(x + 1.5, y, w * 0.42, h);
        } else {
          ctx.fillRect(x, y + 1.5, w, h * 0.42);
        }
        ctx.strokeStyle = '#1c1917';
        ctx.lineWidth = 1.2;
        ctx.strokeRect(x, y, w, h);

        // Timber log posts along palisade beam
        const step = 7;
        if (vertical) {
          for (let pyPos = y + 3.5; pyPos < y + h - 2; pyPos += step) {
            ctx.beginPath();
            ctx.arc(x + w * 0.5, pyPos, 3.2, 0, Math.PI * 2);
            ctx.fillStyle = '#b45309';
            ctx.fill();
            ctx.strokeStyle = '#451a03';
            ctx.lineWidth = 0.9;
            ctx.stroke();
            ctx.beginPath();
            ctx.arc(x + w * 0.5, pyPos, 1.4, 0, Math.PI * 2);
            ctx.fillStyle = '#fbbf24';
            ctx.fill();
          }
        } else {
          for (let pxPos = x + 3.5; pxPos < x + w - 2; pxPos += step) {
            ctx.beginPath();
            ctx.arc(pxPos, y + h * 0.5, 3.2, 0, Math.PI * 2);
            ctx.fillStyle = '#b45309';
            ctx.fill();
            ctx.strokeStyle = '#451a03';
            ctx.lineWidth = 0.9;
            ctx.stroke();
            ctx.beginPath();
            ctx.arc(pxPos, y + h * 0.5, 1.4, 0, Math.PI * 2);
            ctx.fillStyle = '#fbbf24';
            ctx.fill();
          }
        }
      };

      if (nb.n) drawWoodArm(cx - halfT, py, armT, cy - py, true);
      if (nb.s) drawWoodArm(cx - halfT, cy, armT, py + size - cy, true);
      if (nb.w) drawWoodArm(px, cy - halfT, cx - px, armT, false);
      if (nb.e) drawWoodArm(cx, cy - halfT, px + size - cx, armT, false);

      // Central sturdy timber post hub
      roundedRectPath(ctx, cx - 8, cy - 8, 16, 16, 3);
      ctx.fillStyle = '#78350f';
      ctx.fill();
      ctx.strokeStyle = '#1c1917';
      ctx.lineWidth = 1.4;
      ctx.stroke();

      // 4 sharpened palisade corner stakes
      const stakes: ReadonlyArray<readonly [number, number]> = [
        [cx - 4.5, cy - 4.5],
        [cx + 4.5, cy - 4.5],
        [cx - 4.5, cy + 4.5],
        [cx + 4.5, cy + 4.5],
      ];
      for (const [sx, sy] of stakes) {
        ctx.beginPath();
        ctx.arc(sx, sy, 2.7, 0, Math.PI * 2);
        ctx.fillStyle = '#b45309';
        ctx.fill();
        ctx.strokeStyle = '#451a03';
        ctx.lineWidth = 0.9;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(sx, sy, 1.1, 0, Math.PI * 2);
        ctx.fillStyle = '#fde68a';
        ctx.fill();
      }

      // Central iron binding ring
      ctx.beginPath();
      ctx.arc(cx, cy, 2.8, 0, Math.PI * 2);
      ctx.fillStyle = '#92400e';
      ctx.fill();
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    ctx.restore();
    return;
  }

  if (type === 'watchtower') {
    const wPad = 4.5;
    const wx = px + wPad;
    const wy = py + wPad;
    const ww = size - wPad * 2;
    const wh = size - wPad * 2;
    const cx = px + size * 0.5;
    const cy = py + size * 0.5;

    // Ground drop shadow
    roundedRectPath(ctx, wx + 2.8, wy + 3.2, ww, wh, 2.5);
    ctx.fillStyle = 'rgba(2, 6, 23, 0.62)';
    ctx.fill();

    // Heavy stone base plinth
    roundedRectPath(ctx, wx, wy, ww, wh, 2.5);
    ctx.fillStyle = '#475569';
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Timber defense framing band
    ctx.fillStyle = '#92400e';
    ctx.fillRect(wx + 3.5, wy + 3.5, ww - 7, wh - 7);
    ctx.strokeStyle = '#451a03';
    ctx.lineWidth = 1.1;
    ctx.strokeRect(wx + 3.5, wy + 3.5, ww - 7, wh - 7);

    // 4 crenelated stone corner parapet merlons
    const mS = 7.2;
    const merlons: ReadonlyArray<readonly [number, number]> = [
      [wx - 0.5, wy - 0.5],
      [wx + ww - mS + 0.5, wy - 0.5],
      [wx - 0.5, wy + wh - mS + 0.5],
      [wx + ww - mS + 0.5, wy + wh - mS + 0.5],
    ];
    for (const [mx, my] of merlons) {
      ctx.fillStyle = '#94a3b8';
      ctx.fillRect(mx, my, mS, mS);
      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(mx + 1, my + 1, mS - 2, 2);
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.1;
      ctx.strokeRect(mx, my, mS, mS);
    }

    // Elevated circular lookout deck
    ctx.beginPath();
    ctx.arc(cx, cy, 11.2, 0, Math.PI * 2);
    ctx.fillStyle = '#1e293b';
    ctx.fill();
    ctx.strokeStyle = '#f97316';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Inner deck timber planks ring
    ctx.beginPath();
    ctx.arc(cx, cy, 8.2, 0, Math.PI * 2);
    ctx.fillStyle = '#334155';
    ctx.fill();

    // Rotating / scanning lookout turret silhouette
    const aimAngle =
      animate && !isGhost ? Math.sin(now * 0.0014 + px * 0.07 + py * 0.05) * 1.1 - 0.45 : -0.45;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(aimAngle);

    // Crossbow / heavy sentry bow arms
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 2.1;
    ctx.beginPath();
    ctx.moveTo(2, -7.2);
    ctx.quadraticCurveTo(6.2, 0, 2, 7.2);
    ctx.stroke();

    // Sentry stock & barrel
    ctx.fillStyle = '#f97316';
    ctx.fillRect(-5.5, -2.2, 13.5, 4.4);
    ctx.strokeStyle = '#090d14';
    ctx.lineWidth = 1;
    ctx.strokeRect(-5.5, -2.2, 13.5, 4.4);

    // Steel tip
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(8, -1.2, 4.5, 2.4);

    // Turret pivot cap
    ctx.beginPath();
    ctx.arc(0, 0, 3.2, 0, Math.PI * 2);
    ctx.fillStyle = '#fed7aa';
    ctx.fill();
    ctx.strokeStyle = '#7c2d12';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();

    ctx.restore();
    return;
  }

  // ---- ERA 3 BUILDINGS ----

  if (type === 'copper_mine') {
    // Ground shadow & timber-steel mining pad
    roundedRectPath(ctx, bx + 2, by + 2.5, bw, bh, 3);
    ctx.fillStyle = 'rgba(2, 6, 23, 0.58)';
    ctx.fill();

    roundedRectPath(ctx, bx, by, bw, bh, 3);
    ctx.fillStyle = '#3b322d';
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Dark minehead shaft pit (top-left)
    const shaftX = bx + 3.5;
    const shaftY = by + 3.5;
    ctx.fillStyle = '#0c0a09';
    ctx.fillRect(shaftX, shaftY, 17, 17);
    ctx.strokeStyle = '#92400e';
    ctx.lineWidth = 2;
    ctx.strokeRect(shaftX, shaftY, 17, 17);

    // Timber-steel A-frame gantry over shaft
    ctx.strokeStyle = '#b45309';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(shaftX + 1, shaftY + 16);
    ctx.lineTo(shaftX + 8.5, shaftY + 2);
    ctx.lineTo(shaftX + 16, shaftY + 16);
    ctx.stroke();
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(shaftX + 3, shaftY + 9);
    ctx.lineTo(shaftX + 14, shaftY + 9);
    ctx.stroke();

    // Diagonal orange copper ore conveyor chute
    ctx.save();
    ctx.translate(bx + 16, by + 15);
    ctx.rotate(0.62);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(0, -3.5, 22, 7);
    ctx.strokeStyle = '#ea580c';
    ctx.lineWidth = 1.1;
    ctx.strokeRect(0, -3.5, 22, 7);

    // Animated copper nuggets moving along conveyor
    const shift = animate && !isGhost ? ((now * 0.014) % 6) : 0;
    ctx.fillStyle = '#fb923c';
    for (let cx = 2 + shift; cx < 20; cx += 6) {
      ctx.fillRect(cx, -1.6, 3.2, 3.2);
    }
    ctx.restore();

    // Copper ore mound (bottom-left)
    ctx.beginPath();
    ctx.arc(bx + 9, by + bh - 8, 5.2, 0, Math.PI * 2);
    ctx.fillStyle = '#c2410c';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(bx + 8, by + bh - 9, 2.5, 0, Math.PI * 2);
    ctx.fillStyle = '#fdba74';
    ctx.fill();
    ctx.fillStyle = '#2dd4bf';
    ctx.fillRect(bx + 10.5, by + bh - 7.5, 2.2, 2);

    // Glowing warm lantern beside shaft
    const lx = bx + bw - 8;
    const ly = by + 8;
    const glow = animate && !isGhost ? 0.65 + 0.35 * Math.sin(now * 0.008) : 0.85;
    ctx.beginPath();
    ctx.arc(lx, ly, 5.5, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(251, 191, 36, ${(0.28 * glow).toFixed(2)})`;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(lx, ly, 2.3, 0, Math.PI * 2);
    ctx.fillStyle = '#fef08a';
    ctx.fill();
    ctx.strokeStyle = '#92400e';
    ctx.lineWidth = 0.8;
    ctx.stroke();

    ctx.restore();
    return;
  }

  if (type === 'iron_mine') {
    roundedRectPath(ctx, bx + 2, by + 2.5, bw, bh, 3);
    ctx.fillStyle = 'rgba(2, 6, 23, 0.58)';
    ctx.fill();

    roundedRectPath(ctx, bx, by, bw, bh, 3);
    ctx.fillStyle = '#272c35';
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Ore cart rails running diagonally/horizontally across lower bay
    const railY = by + bh - 10;
    ctx.fillStyle = '#52525b';
    for (let sx = bx + 4; sx < bx + bw - 4; sx += 5) {
      ctx.fillRect(sx, railY - 1, 2, 7);
    }
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(bx + 2, railY + 0.5);
    ctx.lineTo(bx + bw - 2, railY + 0.5);
    ctx.moveTo(bx + 2, railY + 4.5);
    ctx.lineTo(bx + bw - 2, railY + 4.5);
    ctx.stroke();

    // Animated ore cart sliding gently on rails
    const cartOffset = animate && !isGhost ? Math.sin(now * 0.0028) * 5.5 : 0;
    const cartX = bx + bw * 0.56 + cartOffset;
    ctx.fillStyle = '#475569';
    ctx.fillRect(cartX - 4.5, railY - 1.5, 9, 7.5);
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1;
    ctx.strokeRect(cartX - 4.5, railY - 1.5, 9, 7.5);
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(cartX - 3, railY, 6, 4.2);

    // Reinforced dark-iron headframe over deep shaft (top-left)
    const hx = bx + 3.5;
    const hy = by + 3.5;
    ctx.fillStyle = '#090d14';
    ctx.fillRect(hx, hy, 18, 16);
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 1.6;
    ctx.strokeRect(hx, hy, 18, 16);

    // Crossed steel headframe girders
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(hx, hy);
    ctx.lineTo(hx + 18, hy + 16);
    ctx.moveTo(hx + 18, hy);
    ctx.lineTo(hx, hy + 16);
    ctx.stroke();

    // Winding pulley wheel
    ctx.beginPath();
    ctx.arc(hx + 9, hy + 8, 4.2, 0, Math.PI * 2);
    ctx.fillStyle = '#334155';
    ctx.fill();
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Grey-silver iron ore pile (top-right)
    const pileX = bx + bw - 8.5;
    const pileY = by + 11;
    ctx.beginPath();
    ctx.arc(pileX, pileY, 5.5, 0, Math.PI * 2);
    ctx.fillStyle = '#64748b';
    ctx.fill();
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(pileX - 3, pileY - 3, 3.2, 2.5);
    ctx.fillRect(pileX + 0.5, pileY - 1, 2.8, 2.8);
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(pileX - 2, pileY - 2.5, 1.8, 1.4);

    ctx.restore();
    return;
  }

  if (type === 'power_plant') {
    const pPad = 3.5;
    const gx = px + pPad;
    const gy = py + pPad;
    const gw = size - pPad * 2;
    const gh = size - pPad * 2;

    roundedRectPath(ctx, gx + 2, gy + 2.8, gw, gh, 3);
    ctx.fillStyle = 'rgba(2, 6, 23, 0.6)';
    ctx.fill();

    // Concrete industrial foundation
    roundedRectPath(ctx, gx, gy, gw, gh, 3);
    ctx.fillStyle = '#334155';
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Concrete turbine hall (left half)
    const hallX = gx + 2.5;
    const hallY = gy + 3;
    const hallW = gw * 0.48;
    const hallH = gh - 6;
    ctx.fillStyle = '#475569';
    ctx.fillRect(hallX, hallY, hallW, hallH);
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(hallX, hallY, hallW, hallH);
    // Turbine roof ribs
    ctx.fillStyle = '#64748b';
    for (let ry = hallY + 3; ry < hallY + hallH - 3; ry += 5) {
      ctx.fillRect(hallX + 2, ry, hallW - 4, 2);
    }

    // Twin cooling stacks (top-right)
    const stacks: ReadonlyArray<readonly [number, number]> = [
      [gx + gw - 14.5, gy + 9.5],
      [gx + gw - 6.5, gy + 9.5],
    ];
    for (const [sx, sy] of stacks) {
      ctx.beginPath();
      ctx.arc(sx, sy, 4.4, 0, Math.PI * 2);
      ctx.fillStyle = '#64748b';
      ctx.fill();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.1;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(sx, sy, 2.4, 0, Math.PI * 2);
      ctx.fillStyle = '#0f172a';
      ctx.fill();
      if (animate && !isGhost) {
        const steam = 0.25 + 0.25 * Math.sin(now * 0.005 + sx);
        ctx.beginPath();
        ctx.arc(sx, sy, 3.2, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(226, 232, 240, ${steam.toFixed(2)})`;
        ctx.fill();
      }
    }

    // Pulsing electric sky-blue generator coil (#38bdf8) in bottom-right bay
    const coilX = gx + gw - 10.5;
    const coilY = gy + gh - 11;
    const pulse = animate && !isGhost ? 0.5 + 0.5 * Math.sin(now * 0.009) : 0.7;

    ctx.fillStyle = '#0f172a';
    ctx.fillRect(coilX - 7.5, coilY - 7.5, 15, 15);
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1;
    ctx.strokeRect(coilX - 7.5, coilY - 7.5, 15, 15);

    // Outer electric aura
    ctx.beginPath();
    ctx.arc(coilX, coilY, 5.2 + pulse * 1.4, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(56, 189, 248, ${(0.22 + 0.28 * pulse).toFixed(2)})`;
    ctx.fill();

    // Electric ring + white-hot core
    ctx.beginPath();
    ctx.arc(coilX, coilY, 4.2, 0, Math.PI * 2);
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(coilX, coilY, 2.2, 0, Math.PI * 2);
    ctx.fillStyle = '#e0f2fe';
    ctx.fill();

    ctx.restore();
    return;
  }

  if (type === 'steelworks') {
    const sPad = 3.5;
    const sx = px + sPad;
    const sy = py + sPad;
    const sw = size - sPad * 2;
    const sh = size - sPad * 2;

    roundedRectPath(ctx, sx + 2, sy + 2.8, sw, sh, 2.5);
    ctx.fillStyle = 'rgba(2, 6, 23, 0.62)';
    ctx.fill();

    // Heavy industrial plate pad
    roundedRectPath(ctx, sx, sy, sw, sh, 2.5);
    ctx.fillStyle = '#1f2937';
    ctx.fill();
    ctx.strokeStyle = '#090d14';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Heavy foundry roof (left 62%)
    const fW = sw * 0.6;
    const fH = sh - 6;
    ctx.fillStyle = '#334155';
    ctx.fillRect(sx + 2.5, sy + 3, fW, fH);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(sx + 2.5, sy + 3 + fH * 0.5, fW, fH * 0.5);
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.3;
    ctx.strokeRect(sx + 2.5, sy + 3, fW, fH);
    // Roof ridge beam
    ctx.fillStyle = '#64748b';
    ctx.fillRect(sx + 2.5, sy + 3 + fH * 0.47, fW, 2.2);

    // Glowing molten orange blast furnace slit (#f97316)
    const moltenPulse = animate && !isGhost ? 0.65 + 0.35 * Math.sin(now * 0.01) : 0.85;
    ctx.fillStyle = `rgba(249, 115, 22, ${(0.35 * moltenPulse).toFixed(2)})`;
    ctx.fillRect(sx + 4.5, sy + sh - 10, fW - 4, 6.5);
    ctx.fillStyle = '#f97316';
    ctx.fillRect(sx + 6, sy + sh - 8.2, fW - 7, 3.2);
    ctx.fillStyle = '#fde047';
    ctx.fillRect(sx + 8, sy + sh - 7.4, fW - 11, 1.5);

    // Twin smokestacks (top-right)
    for (let i = 0; i < 2; i += 1) {
      const cx = sx + sw - 10 + i * 5.2;
      const cy = sy + 8.5;
      ctx.beginPath();
      ctx.arc(cx, cy, 3.2, 0, Math.PI * 2);
      ctx.fillStyle = '#475569';
      ctx.fill();
      ctx.strokeStyle = '#090d14';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy, 1.5, 0, Math.PI * 2);
      ctx.fillStyle = '#f97316';
      ctx.fill();
    }

    // Stacked steel I-beams racked on right yard
    const beamX = sx + fW + 4.5;
    const beamW = sw - fW - 7;
    for (let i = 0; i < 4; i += 1) {
      const byPos = sy + 16 + i * 5.2;
      ctx.fillStyle = i % 2 === 0 ? '#38bdf8' : '#cbd5e1';
      ctx.fillRect(beamX, byPos, beamW, 3);
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 0.8;
      ctx.strokeRect(beamX, byPos, beamW, 3);
      ctx.fillStyle = '#e0f2fe';
      ctx.fillRect(beamX + 1, byPos + 0.5, beamW - 2, 0.9);
    }

    ctx.restore();
    return;
  }

  if (type === 'apartment') {
    const aPad = 4;
    const ax = px + aPad;
    const ay = py + aPad;
    const aw = size - aPad * 2;
    const ah = size - aPad * 2;

    // Crisp multi-story cast shadow
    roundedRectPath(ctx, ax + 4, ay + 4.5, aw, ah, 2.5);
    ctx.fillStyle = 'rgba(2, 6, 23, 0.62)';
    ctx.fill();

    // Paved urban sidewalk plaza
    roundedRectPath(ctx, ax - 1, ay - 1, aw + 2, ah + 2, 2.5);
    ctx.fillStyle = '#475569';
    ctx.fill();

    // Main residential tower roof & facade edge
    roundedRectPath(ctx, ax + 1.5, ay + 1.5, aw - 3, ah - 3, 2);
    ctx.fillStyle = '#334155';
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Sunlit balcony strips along top & left perimeter
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(ax + 3, ay + 2.5, aw - 6, 2.2);
    ctx.fillRect(ax + 2.5, ay + 3, 2.2, ah - 6);

    // Recessed architectural roof deck
    ctx.fillStyle = '#475569';
    ctx.fillRect(ax + 6, ay + 6, aw - 12, ah - 15);
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 1;
    ctx.strokeRect(ax + 6, ay + 6, aw - 12, ah - 15);

    // Rooftop HVAC vents & stairwell penthouse
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(ax + 8, ay + 8, 7, 5);
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 0.8;
    ctx.strokeRect(ax + 8, ay + 8, 7, 5);
    ctx.fillStyle = '#64748b';
    ctx.fillRect(ax + aw - 15, ay + 8.5, 6, 6);
    ctx.strokeRect(ax + aw - 15, ay + 8.5, 6, 6);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(ax + aw - 13.5, ay + 10, 3, 3);

    // Warm lit window grid along southern multi-story facade band
    const facY = ay + ah - 8.5;
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(ax + 3, facY, aw - 6, 6);
    for (let wx = ax + 5; wx < ax + aw - 6; wx += 4.5) {
      ctx.fillStyle = '#fde68a';
      ctx.fillRect(wx, facY + 1, 2.8, 1.8);
      ctx.fillStyle = (Math.floor(wx) % 2 === 0) ? '#60a5fa' : '#fbbf24';
      ctx.fillRect(wx, facY + 3.4, 2.8, 1.8);
    }

    ctx.restore();
    return;
  }

  // ---- ERA 4 & NATIONAL INFRASTRUCTURE BUILDINGS ----

  if (type === 'research_lab') {
    const lPad = 3.5;
    const lx = px + lPad;
    const ly = py + lPad;
    const lw = size - lPad * 2;
    const lh = size - lPad * 2;
    const cx = px + size * 0.5;
    const cy = py + size * 0.5;

    // Cast ground shadow
    roundedRectPath(ctx, lx + 2.2, ly + 2.8, lw, lh, 3.5);
    ctx.fillStyle = 'rgba(2, 6, 23, 0.58)';
    ctx.fill();

    // Sleek dark slate tech courtyard foundation
    roundedRectPath(ctx, lx, ly, lw, lh, 3.5);
    ctx.fillStyle = '#1e293b';
    ctx.fill();
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Twin sleek white/violet laboratory wings (left & right symmetrical)
    const wingW = 10.5;
    const wingH = lh - 9;
    const leftWingX = lx + 2.5;
    const rightWingX = lx + lw - wingW - 2.5;
    const wingY = ly + 4.5;

    for (const wxPos of [leftWingX, rightWingX]) {
      roundedRectPath(ctx, wxPos, wingY, wingW, wingH, 2);
      ctx.fillStyle = '#e2e8f0';
      ctx.fill();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.1;
      ctx.stroke();

      // Violet-accented cleanroom glass roof strips
      ctx.fillStyle = '#a855f7';
      ctx.fillRect(wxPos + 2, wingY + 3, wingW - 4, 2.5);
      ctx.fillRect(wxPos + 2, wingY + wingH - 5.5, wingW - 4, 2.5);
      ctx.fillStyle = '#94a3b8';
      ctx.fillRect(wxPos + 2.5, wingY + 8, wingW - 5, wingH - 16);
    }

    // Central horizontal skybridge connector
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(leftWingX + wingW - 1, cy - 4.5, rightWingX - (leftWingX + wingW) + 2, 9);

    // Central architectural laboratory dome
    ctx.beginPath();
    ctx.arc(cx + 1.5, cy + 2, 11.2, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(2, 6, 23, 0.45)';
    ctx.fill();

    const domeGrad = ctx.createRadialGradient(cx - 3.5, cy - 3.5, 1.5, cx, cy, 11.5);
    domeGrad.addColorStop(0, '#f8fafc');
    domeGrad.addColorStop(0.58, '#cbd5e1');
    domeGrad.addColorStop(1, '#475569');
    ctx.beginPath();
    ctx.arc(cx, cy, 11.2, 0, Math.PI * 2);
    ctx.fillStyle = domeGrad;
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // Subtle dome rib crosshairs
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.28)';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(cx - 10, cy);
    ctx.lineTo(cx + 10, cy);
    ctx.moveTo(cx, cy - 10);
    ctx.lineTo(cx, cy + 10);
    ctx.stroke();

    // Pulsing soft violet-cyan telemetry ring (#c084fc)
    const pulse = animate && !isGhost ? 0.5 + 0.5 * Math.sin(now * 0.0075) : 0.72;
    ctx.beginPath();
    ctx.arc(cx, cy, 6.2 + pulse * 2.2, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(192, 132, 252, ${(0.35 + 0.5 * pulse).toFixed(2)})`;
    ctx.lineWidth = 1.7;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, 4.4, 0, Math.PI * 2);
    ctx.fillStyle = '#581c87';
    ctx.fill();
    ctx.strokeStyle = '#c084fc';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, 2.0, 0, Math.PI * 2);
    ctx.fillStyle = pulse > 0.5 ? '#e9d5ff' : '#38bdf8';
    ctx.fill();

    ctx.restore();
    return;
  }

  if (type === 'gold_mine') {
    // Ground shadow & reinforced timber-steel mining pad
    roundedRectPath(ctx, bx + 2, by + 2.5, bw, bh, 3);
    ctx.fillStyle = 'rgba(2, 6, 23, 0.6)';
    ctx.fill();

    roundedRectPath(ctx, bx, by, bw, bh, 3);
    ctx.fillStyle = '#33291e';
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Lower steel rails for golden ore cart
    const railY = by + bh - 10.5;
    ctx.fillStyle = '#57534e';
    for (let sx = bx + 4; sx < bx + bw - 4; sx += 5) {
      ctx.fillRect(sx, railY - 1, 2, 7.2);
    }
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(bx + 2, railY + 0.5);
    ctx.lineTo(bx + bw - 2, railY + 0.5);
    ctx.moveTo(bx + 2, railY + 4.7);
    ctx.lineTo(bx + bw - 2, railY + 4.7);
    ctx.stroke();

    // Gleaming golden ore cart sliding along rail
    const cartOffset = animate && !isGhost ? Math.sin(now * 0.0032 + px) * 5.2 : 0;
    const cartX = bx + bw * 0.55 + cartOffset;
    ctx.fillStyle = '#475569';
    ctx.fillRect(cartX - 5, railY - 1.5, 10, 7.8);
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1;
    ctx.strokeRect(cartX - 5, railY - 1.5, 10, 7.8);
    // Bright gold load inside cart
    ctx.fillStyle = '#facc15';
    ctx.fillRect(cartX - 3.5, railY - 0.2, 7, 5);
    ctx.fillStyle = '#fef9c3';
    ctx.fillRect(cartX - 2.4, railY + 0.5, 3.2, 2.2);

    // Reinforced timber-steel minehead shaft (top-left)
    const hx = bx + 3;
    const hy = by + 3;
    ctx.fillStyle = '#0c0a09';
    ctx.fillRect(hx, hy, 18, 16.5);
    ctx.strokeStyle = '#ca8a04';
    ctx.lineWidth = 1.8;
    ctx.strokeRect(hx, hy, 18, 16.5);

    // Timber-steel hoist A-frame
    ctx.strokeStyle = '#92400e';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(hx + 1.5, hy + 15.5);
    ctx.lineTo(hx + 9, hy + 2);
    ctx.lineTo(hx + 16.5, hy + 15.5);
    ctx.stroke();
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(hx + 3.5, hy + 9);
    ctx.lineTo(hx + 14.5, hy + 9);
    ctx.stroke();

    // Gold hoist wheel
    ctx.beginPath();
    ctx.arc(hx + 9, hy + 8.5, 3.6, 0, Math.PI * 2);
    ctx.fillStyle = '#facc15';
    ctx.fill();
    ctx.strokeStyle = '#451a03';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Gleaming gold bullion & ore stockpile (top-right)
    const sx = bx + bw - 13.5;
    const sy = by + 4.5;
    ctx.beginPath();
    ctx.arc(sx + 5.5, sy + 7, 5.8, 0, Math.PI * 2);
    ctx.fillStyle = '#ca8a04';
    ctx.fill();
    // Stacked gleaming gold bars
    ctx.fillStyle = '#facc15';
    ctx.fillRect(sx + 1, sy + 6, 5.2, 3.4);
    ctx.fillRect(sx + 5.6, sy + 6, 5.2, 3.4);
    ctx.fillRect(sx + 3.2, sy + 2.4, 5.4, 3.4);
    ctx.fillStyle = '#fef9c3';
    ctx.fillRect(sx + 1.6, sy + 6.5, 3.4, 1.2);
    ctx.fillRect(sx + 3.8, sy + 2.9, 3.8, 1.2);
    ctx.strokeStyle = '#422006';
    ctx.lineWidth = 0.8;
    ctx.strokeRect(sx + 1, sy + 6, 5.2, 3.4);
    ctx.strokeRect(sx + 5.6, sy + 6, 5.2, 3.4);
    ctx.strokeRect(sx + 3.2, sy + 2.4, 5.4, 3.4);

    ctx.restore();
    return;
  }

  if (type === 'diamond_mine') {
    const dPad = 3.5;
    const dx = px + dPad;
    const dy = py + dPad;
    const dw = size - dPad * 2;
    const dh = size - dPad * 2;
    const cx = px + size * 0.5;
    const cy = py + size * 0.5;

    // Ground shadow
    roundedRectPath(ctx, dx + 2.2, dy + 2.8, dw, dh, 4);
    ctx.fillStyle = 'rgba(2, 6, 23, 0.65)';
    ctx.fill();

    // High-tech obsidian-slate octagonal/armored foundation
    roundedRectPath(ctx, dx, dy, dw, dh, 4);
    ctx.fillStyle = '#0f172a';
    ctx.fill();
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Cyan hazard corner anchor pads
    ctx.fillStyle = '#22d3ee';
    ctx.fillRect(dx + 2, dy + 2, 4.5, 2.2);
    ctx.fillRect(dx + dw - 6.5, dy + 2, 4.5, 2.2);
    ctx.fillRect(dx + 2, dy + dh - 4.2, 4.5, 2.2);
    ctx.fillRect(dx + dw - 6.5, dy + dh - 4.2, 4.5, 2.2);

    // 4 heavy geodesic stabilization struts converging to center
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(dx + 4, dy + 4);
    ctx.lineTo(dx + dw - 4, dy + dh - 4);
    ctx.moveTo(dx + dw - 4, dy + 4);
    ctx.lineTo(dx + 4, dy + dh - 4);
    ctx.stroke();

    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(dx + 5, dy + 5);
    ctx.lineTo(dx + dw - 5, dy + dh - 5);
    ctx.moveTo(dx + dw - 5, dy + 5);
    ctx.lineTo(dx + 5, dy + dh - 5);
    ctx.stroke();

    // Geodesic outer circular drill collar
    ctx.beginPath();
    ctx.arc(cx, cy, 12.6, 0, Math.PI * 2);
    ctx.fillStyle = '#1e293b';
    ctx.fill();
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Bore shaft abyss
    ctx.beginPath();
    ctx.arc(cx, cy, 9.2, 0, Math.PI * 2);
    ctx.fillStyle = '#020617';
    ctx.fill();
    ctx.strokeStyle = '#0891b2';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Spinning cyan laser/drill core (#22d3ee)
    const drillAngle = animate && !isGhost ? (now * 0.0065) % (Math.PI * 2) : 0.4;
    const laserPulse = animate && !isGhost ? 0.65 + 0.35 * Math.sin(now * 0.012) : 0.85;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(drillAngle);

    // 3 spinning geodesic laser/drill blades
    for (let i = 0; i < 3; i += 1) {
      ctx.save();
      ctx.rotate((i * Math.PI * 2) / 3);
      ctx.fillStyle = '#22d3ee';
      ctx.beginPath();
      ctx.moveTo(0, -1.6);
      ctx.lineTo(8.5, -0.7);
      ctx.lineTo(6.5, 2.2);
      ctx.lineTo(0, 1.4);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();

    // Pulsing cyan energy glow core
    ctx.beginPath();
    ctx.arc(cx, cy, 4.5 + laserPulse * 1.4, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(34, 211, 238, ${(0.28 + 0.25 * laserPulse).toFixed(2)})`;
    ctx.fill();

    ctx.beginPath();
    ctx.arc(cx, cy, 3.0, 0, Math.PI * 2);
    ctx.fillStyle = '#67e8f9';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx, cy, 1.4, 0, Math.PI * 2);
    ctx.fillStyle = '#ecfeff';
    ctx.fill();

    // Diamond crystal containment pod (bottom-right rim)
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(dx + dw - 10, dy + dh - 10, 7.5, 7.5);
    ctx.strokeStyle = '#22d3ee';
    ctx.lineWidth = 0.9;
    ctx.strokeRect(dx + dw - 10, dy + dh - 10, 7.5, 7.5);
    const podX = dx + dw - 6.2;
    const podY = dy + dh - 6.2;
    drawPolygon(ctx, [
      [podX, podY - 2.6],
      [podX + 2.4, podY],
      [podX, podY + 2.6],
      [podX - 2.4, podY],
    ]);
    ctx.fillStyle = '#a5f3fc';
    ctx.fill();

    ctx.restore();
    return;
  }

  if (type === 'spaceport') {
    const cx = px + size * 0.5;
    const cy = py + size * 0.5;
    const octR = size * 0.46;

    // Octagonal blast concrete pad vertices
    const buildOct = (ox: number, oy: number, r: number): Array<[number, number]> => {
      const pts: Array<[number, number]> = [];
      for (let i = 0; i < 8; i += 1) {
        const a = (i * Math.PI) / 4 + Math.PI / 8;
        pts.push([ox + Math.cos(a) * r, oy + Math.sin(a) * r]);
      }
      return pts;
    };

    // Dramatic cast shadow
    drawPolygon(ctx, buildOct(cx + 2.5, cy + 3, octR));
    ctx.fillStyle = 'rgba(2, 6, 23, 0.72)';
    ctx.fill();

    // Outer octagonal blast concrete apron
    drawPolygon(ctx, buildOct(cx, cy, octR));
    ctx.fillStyle = '#334155';
    ctx.fill();
    ctx.strokeStyle = '#22d3ee';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Inner recessed blast concrete deck
    drawPolygon(ctx, buildOct(cx, cy, octR - 3.6));
    ctx.fillStyle = '#475569';
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.1;
    ctx.stroke();

    // Radial flame-deflector blast trenches
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(cx - octR + 5, cy);
    ctx.lineTo(cx + octR - 5, cy);
    ctx.moveTo(cx, cy - octR + 5);
    ctx.lineTo(cx, cy + octR - 5);
    ctx.stroke();

    // Caution amber pad perimeter marks
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(cx - 3.5, cy - octR + 2.2, 7, 1.8);
    ctx.fillRect(cx - 3.5, cy + octR - 4.0, 7, 1.8);
    ctx.fillRect(cx + octR - 4.0, cy - 3.5, 1.8, 7);

    // Central circular launch exhaust ring
    ctx.beginPath();
    ctx.arc(cx + 1.5, cy, 10.6, 0, Math.PI * 2);
    ctx.fillStyle = '#0f172a';
    ctx.fill();
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Pulsing cyan orbital beacon halo around rocket pad
    const beaconPulse = animate && !isGhost ? 0.5 + 0.5 * Math.sin(now * 0.007) : 0.75;
    ctx.beginPath();
    ctx.arc(cx + 1.5, cy, 12.2 + beaconPulse * 3.5, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(34, 211, 238, ${(0.22 + 0.45 * beaconPulse).toFixed(2)})`;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Steel gantry tower (left side) with crisp red-white truss stripes
    const gx = px + 6.5;
    const gy = py + 9;
    const gw = 7.5;
    const gh = size - 18;
    ctx.fillStyle = 'rgba(2, 6, 23, 0.55)';
    ctx.fillRect(gx + 1.8, gy + 2, gw, gh);
    const stripes = 6;
    const stripeH = gh / stripes;
    for (let i = 0; i < stripes; i += 1) {
      ctx.fillStyle = i % 2 === 0 ? '#ef4444' : '#f8fafc';
      ctx.fillRect(gx, gy + i * stripeH, gw, stripeH + 0.4);
    }
    ctx.strokeStyle = '#090d14';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(gx, gy, gw, gh);

    // Gantry umbilical arm connecting to rocket
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(gx + gw, cy - 2, 8.5, 4);
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 0.9;
    ctx.strokeRect(gx + gw, cy - 2, 8.5, 4);

    // Orbital rocket stabilizing fins (4 cardinal fins)
    const rx = cx + 2;
    const ry = cy;
    ctx.fillStyle = '#94a3b8';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 0.9;
    ctx.fillRect(rx - 9.2, ry - 1.5, 18.4, 3);
    ctx.fillRect(rx - 1.5, ry - 9.2, 3, 18.4);

    // Gleaming white-cyan orbital rocket hull & nosecone (top-down view)
    ctx.beginPath();
    ctx.arc(rx, ry, 6.8, 0, Math.PI * 2);
    ctx.fillStyle = '#f8fafc';
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.3;
    ctx.stroke();

    // Cyan orbital fuselage ring
    ctx.beginPath();
    ctx.arc(rx, ry, 4.7, 0, Math.PI * 2);
    ctx.strokeStyle = '#22d3ee';
    ctx.lineWidth = 1.7;
    ctx.stroke();

    // Gleaming specular nosecone apex
    ctx.beginPath();
    ctx.arc(rx - 0.6, ry - 0.6, 2.4, 0, Math.PI * 2);
    ctx.fillStyle = '#ecfeff';
    ctx.fill();

    // Pulsing cyan beacon light atop gantry tower
    const bX = gx + gw * 0.5;
    const bY = gy + 2.5;
    ctx.beginPath();
    ctx.arc(bX, bY, 3.2 + beaconPulse * 2.2, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(34, 211, 238, ${(0.3 + 0.4 * beaconPulse).toFixed(2)})`;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(bX, bY, 1.8, 0, Math.PI * 2);
    ctx.fillStyle = '#a5f3fc';
    ctx.fill();

    ctx.restore();
    return;
  }

  // skyscraper (Era 3 Metropolitan Tower)
  const kPad = 3;
  const kx = px + kPad;
  const ky = py + kPad;
  const kw = size - kPad * 2;
  const kh = size - kPad * 2;

  // Dramatic crisp diagonal tower shadow extending across tile
  const shadowPoly: Array<[number, number]> = [
    [kx + 6, ky + 6],
    [kx + kw - 4, ky + 4],
    [kx + kw + 10, ky + 14],
    [kx + kw + 10, ky + kh + 10],
    [kx + 14, ky + kh + 10],
    [kx + 4, ky + kh - 4],
  ];
  drawPolygon(ctx, shadowPoly);
  ctx.fillStyle = 'rgba(2, 6, 23, 0.56)';
  ctx.fill();

  // Base urban plaza podium
  roundedRectPath(ctx, kx, ky, kw, kh, 2.5);
  ctx.fillStyle = '#1e293b';
  ctx.fill();
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 1.1;
  ctx.stroke();

  // Tier 1: Lower steel-and-glass setback
  const t1x = kx + 3;
  const t1y = ky + 3;
  const t1w = kw - 6;
  const t1h = kh - 6;
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(t1x, t1y, t1w, t1h);
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 1.2;
  ctx.strokeRect(t1x, t1y, t1w, t1h);

  // Glowing amber & cyan floor accent bands around Tier 1
  ctx.fillStyle = '#fbbf24';
  ctx.fillRect(t1x + 2, t1y + t1h - 3.2, t1w - 4, 1.6);
  ctx.fillStyle = '#38bdf8';
  ctx.fillRect(t1x + 2, t1y + 1.6, t1w - 4, 1.6);

  // Tier 2: Mid geometric glass spire section
  const t2x = kx + 8;
  const t2y = ky + 8;
  const t2w = kw - 16;
  const t2h = kh - 16;
  ctx.fillStyle = '#1e3a5f';
  ctx.fillRect(t2x, t2y, t2w, t2h);
  ctx.strokeStyle = '#7dd3fc';
  ctx.lineWidth = 1.2;
  ctx.strokeRect(t2x, t2y, t2w, t2h);

  // Diagonal architectural glass reflection sheen
  const sheen: Array<[number, number]> = [
    [t2x + 1, t2y + 1],
    [t2x + t2w - 1, t2y + 1],
    [t2x + 1, t2y + t2h - 1],
  ];
  drawPolygon(ctx, sheen);
  ctx.fillStyle = 'rgba(56, 189, 248, 0.28)';
  ctx.fill();

  // Tier 3: Crown glass apex deck
  const cx = px + size * 0.5;
  const cy = py + size * 0.5;
  ctx.fillStyle = '#38bdf8';
  ctx.fillRect(cx - 5.5, cy - 5.5, 11, 11);
  ctx.strokeStyle = '#e0f2fe';
  ctx.lineWidth = 1;
  ctx.strokeRect(cx - 5.5, cy - 5.5, 11, 11);

  ctx.fillStyle = '#0f172a';
  ctx.fillRect(cx - 3.2, cy - 3.2, 6.4, 6.4);

  // Blinking red aviation beacon at apex
  const blink = !isGhost && (animate ? Math.sin(now * 0.0085) > 0.15 : true);
  if (blink) {
    ctx.beginPath();
    ctx.arc(cx, cy, 4.8, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(239, 68, 68, 0.45)';
    ctx.fill();
  }
  ctx.beginPath();
  ctx.arc(cx, cy, 1.9, 0, Math.PI * 2);
  ctx.fillStyle = blink ? '#ef4444' : '#7f1d1d';
  ctx.fill();

  ctx.restore();
}

// ============================================================================
// MINIMALIST PROCEDURAL CITIZENS, MILITARY & CAPTAIN RENDERER
// ============================================================================

function drawVillagerHairBack(
  ctx: CanvasRenderingContext2D,
  wx: number,
  headY: number,
  headR: number,
  hairStyle: CitizenUnit['appearance']['hairStyle'],
  hairColor: string,
  accentColor: string,
  s: number
): void {
  if (hairStyle === 'long') {
    // Flowing hair framing both sides & draping softly onto shoulders
    ctx.beginPath();
    ctx.moveTo(wx - headR * 1.05, headY - headR * 0.25);
    ctx.quadraticCurveTo(wx - headR * 1.38, headY + 3.2 * s, wx - headR * 0.95, headY + 5.8 * s);
    ctx.lineTo(wx + headR * 0.95, headY + 5.8 * s);
    ctx.quadraticCurveTo(wx + headR * 1.38, headY + 3.2 * s, wx + headR * 1.05, headY - headR * 0.25);
    ctx.closePath();
    ctx.fillStyle = hairColor;
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 0.75;
    ctx.stroke();
    return;
  }

  if (hairStyle === 'bun') {
    // Top-back neat hair bun circle + hair band in accentColor
    const bunX = wx;
    const bunY = headY - headR - 1.5 * s;
    ctx.beginPath();
    ctx.arc(bunX, bunY, 2.0 * s, 0, Math.PI * 2);
    ctx.fillStyle = hairColor;
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 0.7;
    ctx.stroke();

    // Accent hair band
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 1.15 * s;
    ctx.beginPath();
    ctx.moveTo(bunX - 1.6 * s, bunY + 1.3 * s);
    ctx.lineTo(bunX + 1.6 * s, bunY + 1.3 * s);
    ctx.stroke();
    return;
  }

  if (hairStyle === 'ponytail') {
    // Angled side-back sweeping ponytail + accent tie
    ctx.beginPath();
    ctx.moveTo(wx + headR * 0.72, headY - headR * 0.45);
    ctx.quadraticCurveTo(
      wx + headR * 1.9,
      headY - headR * 0.25,
      wx + headR * 1.65,
      headY + headR * 1.25
    );
    ctx.quadraticCurveTo(
      wx + headR * 0.95,
      headY + headR * 0.75,
      wx + headR * 0.6,
      headY + headR * 0.1
    );
    ctx.closePath();
    ctx.fillStyle = hairColor;
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 0.7;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(wx + headR * 0.9, headY - headR * 0.3, 0.9 * s, 0, Math.PI * 2);
    ctx.fillStyle = accentColor;
    ctx.fill();
    return;
  }

  if (hairStyle === 'bob') {
    // Curved chin-length bob framing face
    ctx.beginPath();
    ctx.arc(wx, headY + 0.3 * s, headR * 1.18, Math.PI * 0.85, Math.PI * 2.15);
    ctx.quadraticCurveTo(wx + headR * 1.12, headY + headR * 1.25, wx + headR * 0.72, headY + headR * 1.02);
    ctx.lineTo(wx - headR * 0.72, headY + headR * 1.02);
    ctx.quadraticCurveTo(wx - headR * 1.12, headY + headR * 1.25, wx - headR * 1.05, headY + headR * 0.4);
    ctx.closePath();
    ctx.fillStyle = hairColor;
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 0.7;
    ctx.stroke();
  }
}

function drawVillagerHairFront(
  ctx: CanvasRenderingContext2D,
  wx: number,
  headY: number,
  headR: number,
  hairStyle: CitizenUnit['appearance']['hairStyle'],
  hairColor: string,
  s: number
): void {
  if (hairStyle === 'balding') {
    // Side hair tufts + shiny crown dot
    ctx.fillStyle = hairColor;
    ctx.beginPath();
    ctx.arc(wx - headR * 0.85, headY - headR * 0.15, 1.05 * s, 0, Math.PI * 2);
    ctx.arc(wx + headR * 0.85, headY - headR * 0.15, 1.05 * s, 0, Math.PI * 2);
    ctx.fill();

    ctx.beginPath();
    ctx.arc(wx - 0.8 * s, headY - headR * 0.45, 0.85 * s, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
    ctx.fill();
    return;
  }

  // Neat crown cap for short / spiky / beard / long / bun / ponytail / bob
  ctx.beginPath();
  ctx.arc(wx, headY - 0.35 * s, headR * 1.02, Math.PI * 1.05, Math.PI * 1.95);
  ctx.closePath();
  ctx.fillStyle = hairColor;
  ctx.fill();

  if (hairStyle === 'spiky') {
    // 3 crisp angled spikes jutting up
    ctx.fillStyle = hairColor;
    const spikes: ReadonlyArray<readonly [number, number, number]> = [
      [-1.8 * s, -headR * 0.85, -2.5 * s],
      [0, -headR * 0.95, 0.2 * s],
      [1.8 * s, -headR * 0.85, 2.6 * s],
    ];
    for (const [bx, by, tipOffsetX] of spikes) {
      ctx.beginPath();
      ctx.moveTo(wx + bx - 1.1 * s, headY + by + 0.6 * s);
      ctx.lineTo(wx + tipOffsetX, headY + by - 2.3 * s);
      ctx.lineTo(wx + bx + 1.1 * s, headY + by + 0.6 * s);
      ctx.closePath();
      ctx.fill();
    }
  } else if (hairStyle === 'beard') {
    // Minimal dark chin beard arc
    ctx.beginPath();
    ctx.arc(wx, headY + 0.15 * s, headR * 0.96, Math.PI * 0.18, Math.PI * 0.82);
    ctx.strokeStyle = hairColor;
    ctx.lineWidth = 1.65 * s;
    ctx.lineCap = 'round';
    ctx.stroke();
  } else if (hairStyle === 'long' || hairStyle === 'bob') {
    // Soft parted bangs framing temples
    ctx.fillStyle = hairColor;
    ctx.beginPath();
    ctx.arc(wx - headR * 0.72, headY - headR * 0.3, 1.15 * s, 0, Math.PI * 2);
    ctx.arc(wx + headR * 0.72, headY - headR * 0.3, 1.15 * s, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawCaptainCape(
  ctx: CanvasRenderingContext2D,
  wx: number,
  uy: number,
  now: number,
  phase: number,
  isRunning: boolean,
  isMounted: boolean
): void {
  const flutter = isRunning ? Math.sin(now * 0.011 + phase) * 1.9 : 0.4;
  ctx.save();
  ctx.beginPath();
  if (isMounted) {
    ctx.moveTo(wx - 2, uy - 2);
    ctx.quadraticCurveTo(wx - 11, uy - 4 + flutter * 0.5, wx - 16, uy + 2.5 + flutter);
    ctx.lineTo(wx - 12.5, uy + 6.5 + flutter * 0.6);
    ctx.quadraticCurveTo(wx - 7, uy + 3, wx - 1, uy + 1.5);
  } else {
    ctx.moveTo(wx - 5.2, uy - 2.2);
    ctx.lineTo(wx + 5.2, uy - 2.2);
    ctx.quadraticCurveTo(wx + 7.2 + flutter * 0.4, uy + 5.2, wx + 4.5 + flutter, uy + 9.2);
    ctx.lineTo(wx - 4.5 + flutter * 0.7, uy + 9.2);
    ctx.quadraticCurveTo(wx - 7.2 + flutter * 0.4, uy + 5.2, wx - 5.2, uy - 2.2);
  }
  ctx.closePath();
  ctx.fillStyle = '#f59e0b';
  ctx.fill();
  ctx.strokeStyle = '#78350f';
  ctx.lineWidth = 1;
  ctx.stroke();

  // Golden inner cape highlight
  ctx.strokeStyle = '#fde68a';
  ctx.lineWidth = 0.9;
  ctx.stroke();
  ctx.restore();
}

function drawCaptainCrest(
  ctx: CanvasRenderingContext2D,
  wx: number,
  topY: number,
  now: number,
  isRunning: boolean
): void {
  const bob = isRunning ? Math.sin(now * 0.008) * 0.9 : 0;
  const cy = topY + bob;

  ctx.save();
  // Subtle golden halo
  ctx.beginPath();
  ctx.arc(wx, cy, 4.8, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(251, 191, 36, 0.28)';
  ctx.fill();

  drawStar5(ctx, wx, cy, 4.2, 1.9);
  ctx.fillStyle = '#fde047';
  ctx.fill();
  ctx.strokeStyle = '#92400e';
  ctx.lineWidth = 0.9;
  ctx.stroke();
  ctx.restore();
}

function drawUnit(
  ctx: CanvasRenderingContext2D,
  unit: CitizenUnit,
  wx: number,
  wy: number,
  isSelected: boolean,
  zoom: number,
  now: number,
  isRunning: boolean
): void {
  const phase = entityPhase(unit.id);
  const isFleeing = unit.task === 'fleeing';
  const isMoving = unit.task === 'moving' || unit.task === 'returning' || isFleeing;
  const isAttacking = unit.task === 'attacking';
  const walkBob =
    isRunning && isMoving
      ? Math.sin(now * (isFleeing ? 0.028 : 0.017) + phase) * (isFleeing ? 1.5 : 1.15)
      : 0;
  const attackPulse = isRunning && isAttacking ? Math.sin(now * 0.025 + phase) * 2.2 : 0;
  const uy = wy + walkBob;
  const isMounted = unit.role === 'cavalry' || unit.role === 'heavy_cavalry';

  // 0. Captain Leadership Aura Circle when selected
  if (unit.isCaptain && isSelected) {
    const auraR = GAME_CONSTANTS.CAPTAIN_AURA_RADIUS * TILE_SIZE;
    ctx.save();
    ctx.beginPath();
    ctx.arc(wx, wy, auraR, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(251, 191, 36, 0.065)';
    ctx.fill();

    ctx.strokeStyle = 'rgba(251, 191, 36, 0.65)';
    ctx.lineWidth = 1.8;
    ctx.setLineDash([8, 6]);
    ctx.lineDashOffset = isRunning ? -(now * 0.018) : 0;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(wx, wy, auraR - 4, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(253, 224, 71, 0.22)';
    ctx.lineWidth = 1;
    ctx.setLineDash([]);
    ctx.stroke();
    ctx.restore();
  }

  // 1. Captain Golden Double-Ring beneath feet (always visible for Captain)
  if (unit.isCaptain) {
    const capR = isMounted ? 13.5 : 10.2;
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(wx, wy + 5.2, capR + 2.4, (capR + 2.4) * 0.58, 0, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.72)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.beginPath();
    ctx.ellipse(wx, wy + 5.2, capR, capR * 0.58, 0, 0, Math.PI * 2);
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.restore();
  }

  // 2. Selection ring (crisp emerald ring + subtle pulse)
  if (isSelected) {
    const ringR = isMounted ? 14.5 : unit.lifeStage === 'child' ? 8.5 : 11.2;
    const pulse = 0.5 + 0.5 * Math.sin(now * 0.0075);

    ctx.beginPath();
    ctx.ellipse(wx, wy + 5, ringR + 2 * pulse, (ringR + 2 * pulse) * 0.6, 0, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(16, 185, 129, ${(0.16 + 0.12 * (1 - pulse)).toFixed(3)})`;
    ctx.fill();

    ctx.beginPath();
    ctx.ellipse(wx, wy + 5, ringR, ringR * 0.6, 0, 0, Math.PI * 2);
    ctx.strokeStyle = '#10b981';
    ctx.lineWidth = 1.8;
    ctx.stroke();
  }

  // 3. Contact ground shadow
  const shadowRx = isMounted ? 11 : unit.lifeStage === 'child' ? 4.4 : 6.4;
  ctx.beginPath();
  ctx.ellipse(wx + 1.1, wy + 4.4, shadowRx, shadowRx * 0.55, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(2, 6, 23, 0.52)';
  ctx.fill();

  // 4. Captain flowing golden cape behind unit
  if (unit.isCaptain) {
    drawCaptainCape(ctx, wx, uy, now, phase, isRunning, isMounted);
  }

  let hpBarY = uy - 12.5;
  let hpBarW = 16;

  // 5. Role-specific minimalist silhouette
  if (unit.role === 'heavy_cavalry') {
    hpBarY = uy - 15.5;
    hpBarW = 22;
    ctx.save();
    ctx.translate(wx, uy);

    // Armored steel-barded warhorse body
    ctx.beginPath();
    ctx.ellipse(0, 1.4, 10.4, 5.6, -0.12, 0, Math.PI * 2);
    ctx.fillStyle = '#334155';
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.3;
    ctx.stroke();

    // Steel barding armor plates (front & hindquarters)
    ctx.fillStyle = '#64748b';
    ctx.beginPath();
    ctx.ellipse(-4.5, 1.4, 4.2, 4.2, 0, 0, Math.PI * 2);
    ctx.ellipse(5.0, 0.5, 4.0, 3.8, 0, 0, Math.PI * 2);
    ctx.fill();

    // Crimson-gold caparison cloth
    ctx.fillStyle = '#e11d48';
    ctx.fillRect(-5.2, -3.2, 9.2, 6.4);
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 1.1;
    ctx.strokeRect(-5.2, -3.2, 9.2, 6.4);

    // Armored horse head (steel chanfron)
    ctx.beginPath();
    ctx.ellipse(9.0, -1.8, 3.9, 2.5, -0.45, 0, Math.PI * 2);
    ctx.fillStyle = '#475569';
    ctx.fill();
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 0.9;
    ctx.stroke();

    // Dark horse tail
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.7;
    ctx.beginPath();
    ctx.moveTo(-9.2, 2.6);
    ctx.lineTo(-12.5, 4.4);
    ctx.stroke();

    // Knight armored shoulders
    ctx.beginPath();
    ctx.arc(-0.5, -1.8, 5.0, 0, Math.PI * 2);
    ctx.fillStyle = '#475569';
    ctx.fill();
    ctx.strokeStyle = unit.isCaptain ? '#fbbf24' : '#0f172a';
    ctx.lineWidth = 1.25;
    ctx.stroke();

    // Knight steel helm + crimson crest
    ctx.beginPath();
    ctx.arc(-0.2, -3.1, 3.0, 0, Math.PI * 2);
    ctx.fillStyle = '#e2e8f0';
    ctx.fill();
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 0.9;
    ctx.stroke();
    ctx.fillStyle = '#f43f5e';
    ctx.fillRect(-1.2, -5.8, 2.4, 2.0);

    // Heavy jousting lance with crimson pennant
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(-4 + attackPulse * 0.5, 2.4);
    ctx.lineTo(15.5 + attackPulse, -10.5);
    ctx.stroke();

    // Lance hand guard
    ctx.fillStyle = '#fbbf24';
    ctx.beginPath();
    ctx.arc(3.5 + attackPulse * 0.6, -2.5, 2.0, 0, Math.PI * 2);
    ctx.fill();

    // Crimson pennant near lance tip
    ctx.beginPath();
    ctx.moveTo(11.5 + attackPulse, -7.8);
    ctx.lineTo(14.5 + attackPulse, -5.2);
    ctx.lineTo(9.8 + attackPulse, -4.4);
    ctx.closePath();
    ctx.fillStyle = '#f43f5e';
    ctx.fill();
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 0.7;
    ctx.stroke();

    ctx.restore();
  } else if (unit.role === 'cavalry') {
    hpBarY = uy - 14.5;
    hpBarW = 20;
    ctx.save();
    ctx.translate(wx, uy);

    ctx.beginPath();
    ctx.ellipse(0, 1.2, 9.6, 5.2, -0.15, 0, Math.PI * 2);
    ctx.fillStyle = '#7c2d12';
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.beginPath();
    ctx.ellipse(8.2, -1.6, 3.6, 2.3, -0.5, 0, Math.PI * 2);
    ctx.fillStyle = '#9a3412';
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.strokeStyle = '#29150b';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-8.5, 2.4);
    ctx.lineTo(-11.5, 4.2);
    ctx.stroke();

    ctx.fillStyle = '#7e22ce';
    ctx.fillRect(-4.2, -2.6, 7.6, 5.4);
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 0.9;
    ctx.strokeRect(-4.2, -2.6, 7.6, 5.4);

    ctx.beginPath();
    ctx.arc(-0.5, -1.4, 4.6, 0, Math.PI * 2);
    ctx.fillStyle = '#a855f7';
    ctx.fill();
    ctx.strokeStyle = unit.isCaptain ? '#fbbf24' : '#0f172a';
    ctx.lineWidth = 1.15;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(-0.2, -2.6, 2.7, 0, Math.PI * 2);
    ctx.fillStyle = '#e2e8f0';
    ctx.fill();
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 0.9;
    ctx.stroke();

    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-4 + attackPulse * 0.4, 2.5);
    ctx.lineTo(14 + attackPulse, -9.5);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(10.5 + attackPulse, -7.2);
    ctx.lineTo(13.2 + attackPulse, -5.2);
    ctx.lineTo(9.2 + attackPulse, -4.4);
    ctx.closePath();
    ctx.fillStyle = '#fbbf24';
    ctx.fill();

    ctx.restore();
  } else if (unit.role === 'heavy_infantry') {
    hpBarY = uy - 14.5;
    hpBarW = 18;

    // Broad dark-steel plate armor shoulders
    roundedRectPath(ctx, wx - 8.2, uy - 5.2, 16.4, 10.8, 4.2);
    ctx.fillStyle = '#1e293b';
    ctx.fill();
    ctx.strokeStyle = unit.isCaptain ? '#fbbf24' : '#090d14';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // Beveled steel pauldrons + cyan trim
    ctx.fillStyle = '#475569';
    ctx.fillRect(wx - 7.5, uy - 3.6, 3.8, 6.2);
    ctx.fillRect(wx + 3.7, uy - 3.6, 3.8, 6.2);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(wx - 3.2, uy - 3.5, 6.4, 1.3);

    // Dark-steel helmet + glowing cyan energy visor (#38bdf8)
    ctx.beginPath();
    ctx.arc(wx, uy - 1.5, 4.1, 0, Math.PI * 2);
    ctx.fillStyle = '#334155';
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.1;
    ctx.stroke();

    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(wx - 2.6, uy - 1.6, 5.2, 1.6);
    ctx.fillStyle = '#e0f2fe';
    ctx.fillRect(wx - 1.5, uy - 1.4, 3.0, 0.8);

    // Heavy tower shield (left side)
    ctx.fillStyle = '#475569';
    ctx.fillRect(wx - 10.2, uy - 4.8, 5.0, 10.6);
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.1;
    ctx.strokeRect(wx - 10.2, uy - 4.8, 5.0, 10.6);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(wx - 8.3, uy - 3.5, 1.3, 8.0);

    // Broad steel blade (right side)
    ctx.save();
    ctx.translate(wx + 6.4, uy + 1.8);
    ctx.rotate(attackPulse * 0.25);
    ctx.fillStyle = '#e2e8f0';
    ctx.beginPath();
    ctx.moveTo(-1.1, 0);
    ctx.lineTo(4.2, -10.4);
    ctx.lineTo(5.8, -8.8);
    ctx.lineTo(1.2, 1.2);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 0.85;
    ctx.stroke();
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(-1.8, -0.5, 4.2, 1.6);
    ctx.restore();
  } else if (unit.role === 'soldier') {
    const r = 7.4;

    ctx.beginPath();
    ctx.arc(wx, uy, r, 0, Math.PI * 2);
    ctx.fillStyle = '#dc2626';
    ctx.fill();
    ctx.strokeStyle = unit.isCaptain ? '#fbbf24' : '#0f172a';
    ctx.lineWidth = 1.35;
    ctx.stroke();

    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(wx - r + 1, uy - 2.6, 3.2, 5.2);
    ctx.fillRect(wx + r - 4.2, uy - 2.6, 3.2, 5.2);

    ctx.beginPath();
    ctx.arc(wx, uy - 1, 3.8, 0, Math.PI * 2);
    ctx.fillStyle = '#cbd5e1';
    ctx.fill();
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(wx - 1.5, uy - 3.2, 3, 1.4);

    // Kite shield with crimson cross
    ctx.beginPath();
    ctx.moveTo(wx - 8.5, uy - 3.2);
    ctx.lineTo(wx - 3.6, uy - 3.2);
    ctx.lineTo(wx - 3.6, uy + 1.8);
    ctx.lineTo(wx - 6.1, uy + 5.2);
    ctx.lineTo(wx - 8.5, uy + 1.8);
    ctx.closePath();
    ctx.fillStyle = '#e2e8f0';
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(wx - 6.7, uy - 2.2, 1.3, 5.6);
    ctx.fillRect(wx - 7.9, uy - 0.5, 3.7, 1.3);

    // Silver sword
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(wx + 5.5, uy + 2.5);
    ctx.lineTo(wx + 11.2 + attackPulse, uy - 6.8 - attackPulse * 0.4);
    ctx.stroke();
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(wx + 4.4, uy + 0.5);
    ctx.lineTo(wx + 8.2, uy + 2.6);
    ctx.stroke();
  } else if (unit.role === 'militia') {
    const r = 7;

    ctx.beginPath();
    ctx.arc(wx, uy, r, 0, Math.PI * 2);
    ctx.fillStyle = '#b45309';
    ctx.fill();
    ctx.strokeStyle = unit.isCaptain ? '#fbbf24' : '#0f172a';
    ctx.lineWidth = 1.35;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(wx, uy - 0.9, 3.4, 0, Math.PI * 2);
    ctx.fillStyle = unit.appearance.skinTone;
    ctx.fill();
    ctx.strokeStyle = '#451a03';
    ctx.lineWidth = 0.9;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(wx, uy - 1.6, 3.2, Math.PI, Math.PI * 2);
    ctx.fillStyle = '#78350f';
    ctx.fill();

    ctx.beginPath();
    ctx.arc(wx - 6.2, uy + 1.2, 3.6, 0, Math.PI * 2);
    ctx.fillStyle = '#92400e';
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(wx - 6.2, uy + 1.2, 1.3, 0, Math.PI * 2);
    ctx.fillStyle = '#fbbf24';
    ctx.fill();

    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(wx + 3.5, uy + 5.5);
    ctx.lineTo(wx + 9.5 + attackPulse, uy - 8.2 - attackPulse * 0.5);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(wx + 9.5 + attackPulse, uy - 8.2 - attackPulse * 0.5);
    ctx.lineTo(wx + 7.6 + attackPulse, uy - 5.4 - attackPulse * 0.5);
    ctx.lineTo(wx + 10.6 + attackPulse, uy - 4.4 - attackPulse * 0.5);
    ctx.closePath();
    ctx.fillStyle = '#e2e8f0';
    ctx.fill();
  } else {
    // ---- ENHANCED MINIMALIST PROCEDURAL VILLAGER (MALE / FEMALE + APPEARANCE) ----
    const isChild = unit.lifeStage === 'child';
    const isElder = unit.lifeStage === 'elder';
    const s = isChild ? 0.72 : isElder ? 0.95 : 1.0;
    const { skinTone, tunicColor, accentColor, hairStyle } = unit.appearance;
    const hairColor = isElder ? '#e2e8f0' : unit.appearance.hairColor;
    const headY = uy - 2.3 * s;
    const headR = 3.45 * s;
    hpBarY = uy - 11.5 * s;

    // 1. Body silhouette distinct by gender
    if (unit.gender === 'F') {
      // Graceful slightly tapered tunic silhouette
      ctx.beginPath();
      ctx.moveTo(wx - 4.6 * s, uy - 1.2 * s);
      ctx.quadraticCurveTo(wx, uy - 2.6 * s, wx + 4.6 * s, uy - 1.2 * s);
      ctx.lineTo(wx + 6.4 * s, uy + 5.2 * s);
      ctx.quadraticCurveTo(wx, uy + 6.4 * s, wx - 6.4 * s, uy + 5.2 * s);
      ctx.closePath();
      ctx.fillStyle = tunicColor;
      ctx.fill();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.15;
      ctx.stroke();

      // Subtle waist sash & V-collar accent
      ctx.strokeStyle = accentColor;
      ctx.lineWidth = 1.25 * s;
      ctx.beginPath();
      ctx.moveTo(wx - 4.8 * s, uy + 2.2 * s);
      ctx.quadraticCurveTo(wx, uy + 3.0 * s, wx + 4.8 * s, uy + 2.2 * s);
      ctx.stroke();
    } else {
      // Male: broader squared shoulders
      ctx.beginPath();
      ctx.moveTo(wx - 6.3 * s, uy - 1.4 * s);
      ctx.lineTo(wx + 6.3 * s, uy - 1.4 * s);
      ctx.lineTo(wx + 5.4 * s, uy + 5.0 * s);
      ctx.quadraticCurveTo(wx, uy + 5.9 * s, wx - 5.4 * s, uy + 5.0 * s);
      ctx.closePath();
      ctx.fillStyle = tunicColor;
      ctx.fill();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.15;
      ctx.stroke();

      // Male belt & collar trim
      ctx.fillStyle = accentColor;
      ctx.fillRect(wx - 5.1 * s, uy + 2.3 * s, 10.2 * s, 1.3 * s);
      ctx.fillRect(wx - 2.0 * s, uy - 1.2 * s, 4.0 * s, 1.1 * s);
    }

    // Elder warm shawl trim over shoulders
    if (isElder) {
      ctx.beginPath();
      ctx.arc(wx, uy - 0.5 * s, 5.2 * s, Math.PI * 1.12, Math.PI * 1.88);
      ctx.strokeStyle = '#f1f5f9';
      ctx.lineWidth = 1.7 * s;
      ctx.lineCap = 'round';
      ctx.stroke();
    }

    // 2. Back hair layer (for long / bun / ponytail / bob)
    drawVillagerHairBack(ctx, wx, headY, headR, hairStyle, hairColor, accentColor, s);

    // 3. Head circle
    ctx.beginPath();
    ctx.arc(wx, headY, headR, 0, Math.PI * 2);
    ctx.fillStyle = skinTone;
    ctx.fill();
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 0.85;
    ctx.stroke();

    // 4. Front hair cap / spikes / beard / balding tufts
    drawVillagerHairFront(ctx, wx, headY, headR, hairStyle, hairColor, s);

    // 5. Minimal facial traits when zoomed in (zoom >= 1.15)
    if (zoom >= 1.15) {
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(wx - 1.15 * s, headY + 0.35 * s, 0.48 * s, 0, Math.PI * 2);
      ctx.arc(wx + 1.15 * s, headY + 0.35 * s, 0.48 * s, 0, Math.PI * 2);
      ctx.fill();

      if (unit.gender === 'F') {
        ctx.fillStyle = 'rgba(251, 113, 133, 0.55)';
        ctx.beginPath();
        ctx.arc(wx - 1.85 * s, headY + 1.15 * s, 0.52 * s, 0, Math.PI * 2);
        ctx.arc(wx + 1.85 * s, headY + 1.15 * s, 0.52 * s, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 6. Active gathering/farming tool swing (axe / pickaxe / scythe)
    if (!isChild && (unit.task === 'gathering' || unit.task === 'farming')) {
      const swing = isRunning ? Math.sin(now * 0.019 + phase) * 0.85 : 0.25;
      ctx.save();
      ctx.translate(wx + 5.2 * s, uy + 0.8 * s);
      ctx.rotate(-0.55 + swing);
      ctx.strokeStyle = '#92400e';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, -7.8 * s);
      ctx.stroke();

      if (unit.task === 'farming') {
        // Curved scythe blade
        ctx.strokeStyle = '#bef264';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(2.2 * s, -7.2 * s, 3.2 * s, Math.PI * 0.9, Math.PI * 1.75);
        ctx.stroke();
      } else if (
        unit.preferredResourceType === 'stone' ||
        unit.preferredResourceType === 'copper' ||
        unit.preferredResourceType === 'iron' ||
        unit.preferredResourceType === 'gold' ||
        unit.preferredResourceType === 'diamond'
      ) {
        // Pickaxe head
        ctx.strokeStyle = '#e2e8f0';
        ctx.lineWidth = 1.7;
        ctx.beginPath();
        ctx.moveTo(-3.2 * s, -6.8 * s);
        ctx.quadraticCurveTo(0, -8.8 * s, 3.2 * s, -6.8 * s);
        ctx.stroke();
      } else {
        // Timber axe head
        ctx.fillStyle = '#e2e8f0';
        ctx.fillRect(-0.5, -8.4 * s, 3.6 * s, 2.8 * s);
      }
      ctx.restore();
    }

    // 7. Carried resource bundle
    if (unit.carryingAmount > 0 && unit.carryingResource) {
      const bundleColor =
        unit.carryingResource === 'wood'
          ? '#f59e0b'
          : unit.carryingResource === 'stone'
            ? '#cbd5e1'
            : unit.carryingResource === 'food'
              ? '#84cc16'
              : unit.carryingResource === 'copper'
                ? '#ea580c'
                : unit.carryingResource === 'iron'
                  ? '#94a3b8'
                  : RESOURCES[unit.carryingResource].accentHex;
      ctx.beginPath();
      ctx.arc(wx - 5.4 * s, uy + 0.2 * s, 2.9 * s, 0, Math.PI * 2);
      ctx.fillStyle = bundleColor;
      ctx.fill();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 0.9;
      ctx.stroke();
    }

    // 8. Married heart indicator
    if (unit.spouseId !== null && (zoom >= 1.1 || isSelected)) {
      const hx = wx + 5.8 * s;
      const hy = uy - 6.2 * s;
      ctx.fillStyle = '#fb7185';
      ctx.beginPath();
      ctx.arc(hx - 1.1, hy, 1.3, 0, Math.PI * 2);
      ctx.arc(hx + 1.1, hy, 1.3, 0, Math.PI * 2);
      ctx.moveTo(hx - 2.3, hy + 0.4);
      ctx.lineTo(hx, hy + 2.8);
      ctx.lineTo(hx + 2.3, hy + 0.4);
      ctx.closePath();
      ctx.fill();
    }
  }

  // 6. Captain floating golden star crest above helm
  if (unit.isCaptain) {
    drawCaptainCrest(ctx, wx, hpBarY - 2.2, now, isRunning);
    hpBarY -= 6.5;
  }

  // 7. Minimalist HP bar when damaged
  const hasHpBar = unit.maxHp > 0 && unit.hp < unit.maxHp;
  if (hasHpBar) {
    const ratio = clamp(unit.hp / unit.maxHp, 0, 1);
    const barColor = ratio > 0.55 ? '#10b981' : ratio > 0.25 ? '#f59e0b' : '#ef4444';
    drawHpBar(ctx, wx, hpBarY, hpBarW, 2.2, ratio, barColor);
  }

  // 8. Fleeing villager alert "!" chevron bobbing above head
  if (unit.role === 'villager' && isFleeing) {
    const alertBob = isRunning ? Math.sin(now * 0.022 + phase) * 1.6 : 0;
    const alertY = (hasHpBar ? hpBarY - 6.8 : hpBarY - 2.6) + alertBob;
    const flashRed = isRunning ? Math.sin(now * 0.016 + phase) > 0 : true;

    ctx.save();
    // Crisp amber/red alert chevron badge
    ctx.beginPath();
    ctx.moveTo(wx, alertY - 6.8);
    ctx.lineTo(wx + 5.2, alertY + 1.2);
    ctx.lineTo(wx, alertY + 3.2);
    ctx.lineTo(wx - 5.2, alertY + 1.2);
    ctx.closePath();
    ctx.fillStyle = flashRed ? '#ef4444' : '#f59e0b';
    ctx.fill();
    ctx.strokeStyle = '#090d14';
    ctx.lineWidth = 1.1;
    ctx.stroke();

    // Crisp "!" glyph
    ctx.fillStyle = '#fefce8';
    ctx.fillRect(wx - 0.85, alertY - 4.4, 1.7, 3.5);
    ctx.fillRect(wx - 0.85, alertY + 0.1, 1.7, 1.4);
    ctx.restore();
  }
}

// ============================================================================
// RIVAL CIVILIZATIONS: ENEMY STRUCTURES, ENEMY UNITS & COMBAT EFFECTS
// ============================================================================

function drawEnemyStructure(
  ctx: CanvasRenderingContext2D,
  struct: EnemyStructure,
  factionColor: string,
  px: number,
  py: number,
  size: number,
  now: number,
  isRunning: boolean,
  isSelected: boolean,
  isHovered: boolean
): void {
  const cx = px + size * 0.5;
  const cy = py + size * 0.5;
  const wave = isRunning ? Math.sin(now * 0.008 + struct.x) * 1.8 : 0.4;

  ctx.save();

  // Subtle menacing territorial ground wash
  ctx.fillStyle = 'rgba(15, 10, 18, 0.34)';
  ctx.fillRect(px + 2, py + 2, size - 4, size - 4);

  if (struct.kind === 'raider_camp') {
    // Spiked wooden palisade ring
    const ringR = size * 0.42;
    ctx.beginPath();
    ctx.arc(cx, cy, ringR, 0, Math.PI * 2);
    ctx.strokeStyle = '#5c3415';
    ctx.lineWidth = 3.2;
    ctx.stroke();

    // Outward-pointing wooden palisade stakes
    const stakeCount = 12;
    for (let i = 0; i < stakeCount; i += 1) {
      const a = (i * Math.PI * 2) / stakeCount;
      const sx0 = cx + Math.cos(a) * (ringR - 1);
      const sy0 = cy + Math.sin(a) * (ringR - 1);
      const sx1 = cx + Math.cos(a) * (ringR + 3.4);
      const sy1 = cy + Math.sin(a) * (ringR + 3.4);
      ctx.strokeStyle = '#92400e';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(sx0, sy0);
      ctx.lineTo(sx1, sy1);
      ctx.stroke();
    }

    // Two tattered faction-colored tents
    const tentA: Array<[number, number]> = [
      [px + 8, py + 22],
      [px + 15, py + 9],
      [px + 23, py + 21],
    ];
    drawPolygon(ctx, tentA);
    ctx.fillStyle = factionColor;
    ctx.fill();
    ctx.strokeStyle = '#090d14';
    ctx.lineWidth = 1.1;
    ctx.stroke();

    const tentB: Array<[number, number]> = [
      [px + 25, py + 37],
      [px + 33, py + 24],
      [px + 40, py + 36],
    ];
    drawPolygon(ctx, tentB);
    ctx.fillStyle = factionColor;
    ctx.fill();
    ctx.strokeStyle = '#090d14';
    ctx.lineWidth = 1.1;
    ctx.stroke();

    // Campfire flicker in center
    const flicker = isRunning ? 0.75 + 0.25 * Math.sin(now * 0.02 + struct.y) : 0.9;
    ctx.beginPath();
    ctx.arc(cx - 1, cy + 3, 5.2 * flicker, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(249, 115, 22, 0.34)';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx - 1, cy + 3, 2.7, 0, Math.PI * 2);
    ctx.fillStyle = '#f97316';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx - 1, cy + 2.5, 1.4, 0, Math.PI * 2);
    ctx.fillStyle = '#fde047';
    ctx.fill();

    // Faction banner
    const bx = px + size - 12;
    const by = py + 18;
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.lineTo(bx, by - 11);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(bx, by - 11);
    ctx.lineTo(bx + 8.5, by - 9.2 + wave * 0.6);
    ctx.lineTo(bx, by - 6.5);
    ctx.closePath();
    ctx.fillStyle = factionColor;
    ctx.fill();
    ctx.strokeStyle = '#090d14';
    ctx.lineWidth = 0.8;
    ctx.stroke();
  } else if (struct.kind === 'outpost') {
    // Timber barricade perimeter corners
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 2.4;
    ctx.strokeRect(px + 5, py + 5, size - 10, size - 10);

    // Corner spikes
    ctx.fillStyle = '#b45309';
    ctx.fillRect(px + 3, py + 3, 4, 4);
    ctx.fillRect(px + size - 7, py + 3, 4, 4);
    ctx.fillRect(px + 3, py + size - 7, 4, 4);
    ctx.fillRect(px + size - 7, py + size - 7, 4, 4);

    // Shadow
    ctx.fillStyle = 'rgba(2, 6, 23, 0.6)';
    ctx.fillRect(px + 12, py + 12.5, size - 21, size - 21);

    // Stone watchtower
    const tx = px + 10;
    const ty = py + 10;
    const tw = size - 20;
    ctx.fillStyle = '#475569';
    ctx.fillRect(tx, ty, tw, tw);
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(tx, ty, tw, tw);

    // Battlements
    ctx.fillStyle = '#64748b';
    ctx.fillRect(tx + 2, ty + 2, 5, 5);
    ctx.fillRect(tx + tw - 7, ty + 2, 5, 5);
    ctx.fillRect(tx + 2, ty + tw - 7, 5, 5);
    ctx.fillRect(tx + tw - 7, ty + tw - 7, 5, 5);

    // Faction trim roof deck
    ctx.fillStyle = factionColor;
    ctx.fillRect(tx + 6.5, ty + 6.5, tw - 13, tw - 13);
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1;
    ctx.strokeRect(tx + 6.5, ty + 6.5, tw - 13, tw - 13);

    // Fluttering faction flag atop tower
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx, cy - 13);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx + 0.5, cy - 13);
    ctx.quadraticCurveTo(cx + 5, cy - 13.5 + wave, cx + 10, cy - 11.5 - wave * 0.4);
    ctx.lineTo(cx + 8.5, cy - 8.2);
    ctx.lineTo(cx + 0.5, cy - 8.2);
    ctx.closePath();
    ctx.fillStyle = factionColor;
    ctx.fill();
    ctx.strokeStyle = '#090d14';
    ctx.lineWidth = 0.85;
    ctx.stroke();
  } else {
    // CITADEL: Fortified multi-tower rival fortress
    const pad = 2.5;
    const fx = px + pad;
    const fy = py + pad;
    const fw = size - pad * 2;
    const fh = size - pad * 2;

    // Dramatic drop shadow
    ctx.fillStyle = 'rgba(2, 6, 23, 0.72)';
    ctx.fillRect(fx + 2.5, fy + 3, fw, fh);

    // Thick curtain wall perimeter
    ctx.fillStyle = '#334155';
    ctx.fillRect(fx, fy, fw, fh);
    ctx.strokeStyle = '#090d14';
    ctx.lineWidth = 1.6;
    ctx.strokeRect(fx, fy, fw, fh);

    // Inner faction-colored courtyard roof
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(fx + 5, fy + 5, fw - 10, fh - 10);
    ctx.fillStyle = factionColor;
    ctx.fillRect(fx + 9, fy + 9, fw - 18, fh - 18);
    ctx.strokeStyle = '#090d14';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(fx + 9, fy + 9, fw - 18, fh - 18);

    // Central dark keep spire
    ctx.fillStyle = '#475569';
    ctx.fillRect(cx - 5.5, cy - 5.5, 11, 11);
    ctx.strokeStyle = '#090d14';
    ctx.lineWidth = 1.1;
    ctx.strokeRect(cx - 5.5, cy - 5.5, 11, 11);
    ctx.fillStyle = factionColor;
    ctx.fillRect(cx - 2.6, cy - 2.6, 5.2, 5.2);

    // 4 Corner bastion towers with battlements
    const towerSize = 9.5;
    const corners: ReadonlyArray<readonly [number, number]> = [
      [fx - 1, fy - 1],
      [fx + fw - towerSize + 1, fy - 1],
      [fx - 1, fy + fh - towerSize + 1],
      [fx + fw - towerSize + 1, fy + fh - towerSize + 1],
    ];
    for (const [bx, by] of corners) {
      ctx.fillStyle = '#64748b';
      ctx.fillRect(bx, by, towerSize, towerSize);
      ctx.strokeStyle = '#090d14';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(bx, by, towerSize, towerSize);
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(bx + 2.5, by + 2.5, towerSize - 5, towerSize - 5);
    }

    // Tall fluttering citadel banner
    const poleX = cx;
    const poleY = cy;
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(poleX, poleY);
    ctx.lineTo(poleX, poleY - 16);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(poleX + 0.5, poleY - 16);
    ctx.quadraticCurveTo(poleX + 6.5, poleY - 17 + wave, poleX + 12.5, poleY - 14.5 - wave * 0.5);
    ctx.lineTo(poleX + 10.5, poleY - 10.2);
    ctx.quadraticCurveTo(poleX + 5.5, poleY - 11.2 + wave, poleX + 0.5, poleY - 10.5);
    ctx.closePath();
    ctx.fillStyle = factionColor;
    ctx.fill();
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  // Selection / hover brackets
  if (isSelected) {
    drawSelectionBrackets(ctx, px, py, size, '#f43f5e', 10, 2.4);
  } else if (isHovered) {
    drawSelectionBrackets(ctx, px, py, size, factionColor, 8, 1.8);
  }

  // Crisp HP bar when damaged, hovered, or selected
  if (struct.maxHp > 0 && (struct.hp < struct.maxHp || isHovered || isSelected)) {
    drawHpBar(ctx, cx, py - 5, size - 8, 3.6, struct.hp / struct.maxHp, factionColor);
  }

  ctx.restore();
}

function drawEnemyUnit(
  ctx: CanvasRenderingContext2D,
  enemy: EnemyUnit,
  factionColor: string,
  wx: number,
  wy: number,
  now: number,
  isRunning: boolean,
  isHovered: boolean
): void {
  const phase = entityPhase(enemy.id);
  const bob = isRunning ? Math.sin(now * 0.016 + phase) * 0.95 : 0;
  const uy = wy + bob;
  const isMounted = enemy.role === 'enemy_cavalry';
  const isWarlord = enemy.role === 'warlord';

  // Menacing danger ring under enemy feet
  ctx.beginPath();
  ctx.ellipse(
    wx,
    wy + 4.8,
    isMounted ? 11.5 : isWarlord ? 10 : 7.8,
    (isMounted ? 11.5 : isWarlord ? 10 : 7.8) * 0.56,
    0,
    0,
    Math.PI * 2
  );
  ctx.strokeStyle = isHovered ? '#ef4444' : 'rgba(239, 68, 68, 0.45)';
  ctx.lineWidth = isHovered ? 1.8 : 1.1;
  ctx.stroke();

  // Contact shadow
  ctx.beginPath();
  ctx.ellipse(wx + 1, wy + 4.2, isMounted ? 10 : 6.5, isMounted ? 5.2 : 3.6, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(2, 6, 23, 0.56)';
  ctx.fill();

  let hpBarY = uy - 12.5;

  if (enemy.role === 'enemy_cavalry') {
    hpBarY = uy - 14.5;
    ctx.save();
    ctx.translate(wx, uy);

    // Dark obsidian charger horse
    ctx.beginPath();
    ctx.ellipse(0, 1.2, 9.8, 5.2, -0.15, 0, Math.PI * 2);
    ctx.fillStyle = '#18181b';
    ctx.fill();
    ctx.strokeStyle = '#090d14';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.beginPath();
    ctx.ellipse(8.2, -1.6, 3.6, 2.3, -0.5, 0, Math.PI * 2);
    ctx.fillStyle = '#27272a';
    ctx.fill();

    // Tattered faction caparison
    ctx.fillStyle = factionColor;
    ctx.fillRect(-4.5, -2.5, 8.2, 5.4);
    ctx.strokeStyle = '#090d14';
    ctx.lineWidth = 0.9;
    ctx.strokeRect(-4.5, -2.5, 8.2, 5.4);

    // Armored dark rider
    ctx.beginPath();
    ctx.arc(-0.5, -1.6, 4.4, 0, Math.PI * 2);
    ctx.fillStyle = '#1f2937';
    ctx.fill();
    ctx.strokeStyle = factionColor;
    ctx.lineWidth = 1.1;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(-0.2, -2.8, 2.6, 0, Math.PI * 2);
    ctx.fillStyle = '#3f3f46';
    ctx.fill();

    // Jagged dark lance
    ctx.strokeStyle = '#f87171';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-4, 2.2);
    ctx.lineTo(13.5, -9.2);
    ctx.stroke();
    ctx.restore();
  } else if (enemy.role === 'warlord') {
    hpBarY = uy - 16.5;

    // Imposing cape in faction color
    ctx.beginPath();
    ctx.moveTo(wx - 7.5, uy - 2);
    ctx.lineTo(wx + 7.5, uy - 2);
    ctx.lineTo(wx + 9.5, uy + 8.5);
    ctx.lineTo(wx - 9.5, uy + 8.5);
    ctx.closePath();
    ctx.fillStyle = factionColor;
    ctx.fill();
    ctx.strokeStyle = '#090d14';
    ctx.lineWidth = 1.1;
    ctx.stroke();

    // Heavy angular dark armor torso
    const bodyPts: Array<[number, number]> = [
      [wx - 9, uy - 4.5],
      [wx + 9, uy - 4.5],
      [wx + 7.2, uy + 5.5],
      [wx - 7.2, uy + 5.5],
    ];
    drawPolygon(ctx, bodyPts);
    ctx.fillStyle = '#18181b';
    ctx.fill();
    ctx.strokeStyle = factionColor;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Horned heavy helm
    ctx.beginPath();
    ctx.arc(wx, uy - 2.2, 4.4, 0, Math.PI * 2);
    ctx.fillStyle = '#27272a';
    ctx.fill();
    ctx.strokeStyle = '#090d14';
    ctx.lineWidth = 1.1;
    ctx.stroke();

    // Curved ivory/steel horns
    ctx.strokeStyle = '#f1f5f9';
    ctx.lineWidth = 1.9;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(wx - 3.6, uy - 3.6);
    ctx.quadraticCurveTo(wx - 7.8, uy - 5.5, wx - 6.8, uy - 9.2);
    ctx.moveTo(wx + 3.6, uy - 3.6);
    ctx.quadraticCurveTo(wx + 7.8, uy - 5.5, wx + 6.8, uy - 9.2);
    ctx.stroke();

    // Glowing crimson visor eyes
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(wx - 2.2, uy - 2.2, 4.4, 1.3);

    // Glowing double-headed battle axe
    ctx.strokeStyle = '#52525b';
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(wx + 5.5, uy + 5);
    ctx.lineTo(wx + 11.5, uy - 9.5);
    ctx.stroke();
    ctx.fillStyle = '#f97316';
    ctx.beginPath();
    ctx.arc(wx + 10.8, uy - 7.8, 3.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#fef08a';
    ctx.lineWidth = 0.9;
    ctx.stroke();
  } else if (enemy.role === 'enemy_soldier') {
    // Angular dark iron armor with faction trim
    const bodyPts: Array<[number, number]> = [
      [wx - 7.5, uy - 3.6],
      [wx + 7.5, uy - 3.6],
      [wx + 5.8, uy + 5.2],
      [wx - 5.8, uy + 5.2],
    ];
    drawPolygon(ctx, bodyPts);
    ctx.fillStyle = '#27272a';
    ctx.fill();
    ctx.strokeStyle = '#090d14';
    ctx.lineWidth = 1.3;
    ctx.stroke();

    // Faction chest sash
    ctx.fillStyle = factionColor;
    ctx.fillRect(wx - 4.8, uy - 2.2, 9.6, 3.2);

    // Spiked dark helm
    ctx.beginPath();
    ctx.arc(wx, uy - 1.4, 3.5, 0, Math.PI * 2);
    ctx.fillStyle = '#52525b';
    ctx.fill();
    ctx.strokeStyle = '#090d14';
    ctx.lineWidth = 0.9;
    ctx.stroke();

    // Dark jagged shield (left)
    ctx.fillStyle = '#18181b';
    ctx.fillRect(wx - 8.8, uy - 3.4, 4.2, 7.6);
    ctx.strokeStyle = factionColor;
    ctx.lineWidth = 1;
    ctx.strokeRect(wx - 8.8, uy - 3.4, 4.2, 7.6);

    // Battle axe (right)
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(wx + 5.2, uy + 4);
    ctx.lineTo(wx + 10.2, uy - 6.8);
    ctx.stroke();
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(wx + 8.5, uy - 7.4, 3.6, 3.2);
  } else {
    // raider: hooded angular cloak + spiked wooden club
    const cloakPts: Array<[number, number]> = [
      [wx, uy - 6.8],
      [wx + 6.8, uy + 3.8],
      [wx, uy + 5.8],
      [wx - 6.8, uy + 3.8],
    ];
    drawPolygon(ctx, cloakPts);
    ctx.fillStyle = '#1f1b24';
    ctx.fill();
    ctx.strokeStyle = factionColor;
    ctx.lineWidth = 1.3;
    ctx.stroke();

    // Shadowed hood
    ctx.beginPath();
    ctx.arc(wx, uy - 1.5, 3.1, 0, Math.PI * 2);
    ctx.fillStyle = factionColor;
    ctx.fill();
    ctx.strokeStyle = '#090d14';
    ctx.lineWidth = 0.9;
    ctx.stroke();

    // Spiked club
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(wx + 4.5, uy + 3.5);
    ctx.lineTo(wx + 9.4, uy - 5.2);
    ctx.stroke();
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(wx + 8.2, uy - 5.8, 2.2, 2.2);
  }

  // Crisp crimson HP bar when damaged
  if (enemy.maxHp > 0 && (enemy.hp < enemy.maxHp || isHovered)) {
    drawHpBar(ctx, wx, hpBarY, isWarlord ? 22 : 16, 2.4, enemy.hp / enemy.maxHp, '#ef4444');
  }
}

function drawCombatEffect(
  ctx: CanvasRenderingContext2D,
  effect: CombatEffect,
  progress: number
): void {
  const cx = (Number.isInteger(effect.x) ? effect.x + 0.5 : effect.x) * TILE_SIZE;
  const cy = (Number.isInteger(effect.y) ? effect.y + 0.5 : effect.y) * TILE_SIZE;
  const easeOut = 1 - (1 - progress) * (1 - progress);
  const alpha = clamp(1 - progress, 0, 1);

  ctx.save();
  ctx.translate(cx, cy);

  // Impact shock ring
  ctx.beginPath();
  ctx.arc(0, 0, 3 + easeOut * 14, 0, Math.PI * 2);
  ctx.strokeStyle = effect.color;
  ctx.globalAlpha = alpha * 0.72;
  ctx.lineWidth = 1.8 * (1 - progress * 0.5);
  ctx.stroke();

  // Snappy crossed-slash blades
  const slashLen = 4 + easeOut * 11;
  ctx.globalAlpha = alpha;
  ctx.lineCap = 'round';

  // Outer glow slash
  ctx.strokeStyle = effect.color;
  ctx.lineWidth = 3.2 * (1 - progress * 0.55);
  ctx.beginPath();
  ctx.moveTo(-slashLen, -slashLen * 0.75);
  ctx.lineTo(slashLen, slashLen * 0.75);
  ctx.moveTo(slashLen * 0.85, -slashLen * 0.85);
  ctx.lineTo(-slashLen * 0.85, slashLen * 0.85);
  ctx.stroke();

  // White-hot slash core
  ctx.strokeStyle = '#fef9c3';
  ctx.lineWidth = 1.4 * (1 - progress * 0.5);
  ctx.beginPath();
  ctx.moveTo(-slashLen * 0.75, -slashLen * 0.55);
  ctx.lineTo(slashLen * 0.75, slashLen * 0.55);
  ctx.moveTo(slashLen * 0.65, -slashLen * 0.65);
  ctx.lineTo(-slashLen * 0.65, slashLen * 0.65);
  ctx.stroke();

  // Radial impact spark burst
  const sparkCount = 6;
  const seed = entityPhase(effect.id);
  ctx.strokeStyle = '#fde047';
  ctx.lineWidth = 1.3;
  for (let i = 0; i < sparkCount; i += 1) {
    const a = seed + (i * Math.PI * 2) / sparkCount;
    const r0 = 3 + easeOut * 7;
    const r1 = r0 + 4.5 * (1 - progress * 0.6);
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
    ctx.lineTo(Math.cos(a) * r1, Math.sin(a) * r1);
    ctx.stroke();
  }

  ctx.restore();
}

function drawCommandPing(
  ctx: CanvasRenderingContext2D,
  ping: CommandPing,
  progress: number
): void {
  const cx = (ping.x + 0.5) * TILE_SIZE;
  const cy = (ping.y + 0.5) * TILE_SIZE;
  const easeOut = 1 - (1 - progress) * (1 - progress);
  const alpha = clamp(1 - progress, 0, 1);

  ctx.save();
  const outerR = 4 + easeOut * 19;
  ctx.beginPath();
  ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
  ctx.strokeStyle = ping.color;
  ctx.globalAlpha = alpha * 0.95;
  ctx.lineWidth = 2;
  ctx.stroke();

  const innerProgress = clamp((progress - 0.14) / 0.86, 0, 1);
  if (innerProgress > 0) {
    const innerEase = 1 - (1 - innerProgress) * (1 - innerProgress);
    ctx.beginPath();
    ctx.arc(cx, cy, 3 + innerEase * 13, 0, Math.PI * 2);
    ctx.strokeStyle = ping.color;
    ctx.globalAlpha = (1 - innerProgress) * 0.7;
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }

  const cross = 4.5 * (1 - progress * 0.45);
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = ping.color;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(cx - cross, cy);
  ctx.lineTo(cx + cross, cy);
  ctx.moveTo(cx, cy - cross);
  ctx.lineTo(cx, cy + cross);
  ctx.stroke();
  ctx.restore();
}

function drawSelectionBrackets(
  ctx: CanvasRenderingContext2D,
  px: number,
  py: number,
  size: number,
  color: string,
  armLen: number,
  lineWidth: number
): void {
  const inset = 1.5;
  const x0 = px + inset;
  const y0 = py + inset;
  const x1 = px + size - inset;
  const y1 = py + size - inset;

  const traceCorners = () => {
    ctx.beginPath();
    ctx.moveTo(x0, y0 + armLen);
    ctx.lineTo(x0, y0);
    ctx.lineTo(x0 + armLen, y0);

    ctx.moveTo(x1 - armLen, y0);
    ctx.lineTo(x1, y0);
    ctx.lineTo(x1, y0 + armLen);

    ctx.moveTo(x1, y1 - armLen);
    ctx.lineTo(x1, y1);
    ctx.lineTo(x1 - armLen, y1);

    ctx.moveTo(x0 + armLen, y1);
    ctx.lineTo(x0, y1);
    ctx.lineTo(x0, y1 - armLen);
  };

  traceCorners();
  ctx.strokeStyle = 'rgba(2, 6, 23, 0.85)';
  ctx.lineWidth = lineWidth + 2;
  ctx.lineCap = 'square';
  ctx.stroke();

  traceCorners();
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = 'square';
  ctx.stroke();
}

function drawScreenPill(
  ctx: CanvasRenderingContext2D,
  cx: number,
  bottomY: number,
  text: string,
  borderColor: string,
  textColor: string,
  bgColor: string
): void {
  ctx.save();
  ctx.font = '700 11px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
  const metrics = ctx.measureText(text);
  const padX = 8;
  const pillW = Math.ceil(metrics.width + padX * 2);
  const pillH = 20;
  const x = Math.round(cx - pillW / 2);
  const y = Math.round(bottomY - pillH);

  roundedRectPath(ctx, x, y, pillW, pillH, 4);
  ctx.fillStyle = bgColor;
  ctx.fill();
  ctx.strokeStyle = borderColor;
  ctx.lineWidth = 1.25;
  ctx.stroke();

  ctx.fillStyle = textColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + pillW / 2, y + pillH / 2 + 0.5);
  ctx.restore();
}

function getAdjacencyHighlightCoords(
  planet: PlanetState,
  gx: number,
  gy: number,
  buildingId: BuildingId,
  expectedCount: number
): TileCoord[] {
  const def = BUILDINGS[buildingId];
  if (!def.adjacencyBonus || expectedCount <= 0) {
    return [];
  }
  const targetTerrain = def.adjacencyBonus.terrain;
  const targetBuilding = def.adjacencyBonus.building;

  const matchesNeighbor = (neighbor: TileState | null): boolean => {
    if (!neighbor) return false;
    if (targetBuilding !== undefined) {
      return neighbor.building?.type === targetBuilding;
    }
    if (targetTerrain !== undefined) {
      return neighbor.terrain === targetTerrain;
    }
    return false;
  };

  const orthoMatches: TileCoord[] = [];
  for (const [dx, dy] of ORTHO_DIRS) {
    const neighbor = getTileAt(planet, gx + dx, gy + dy);
    if (matchesNeighbor(neighbor) && neighbor) {
      orthoMatches.push({ x: neighbor.x, y: neighbor.y });
    }
  }

  if (expectedCount <= orthoMatches.length) {
    return orthoMatches;
  }

  const eightMatches: TileCoord[] = [];
  for (const [dx, dy] of EIGHT_DIRS) {
    const neighbor = getTileAt(planet, gx + dx, gy + dy);
    if (matchesNeighbor(neighbor) && neighbor) {
      eightMatches.push({ x: neighbor.x, y: neighbor.y });
    }
  }
  return eightMatches;
}

function drawWatchtowerRangeRing(
  ctx: CanvasRenderingContext2D,
  tileX: number,
  tileY: number,
  now: number,
  isRunning: boolean,
  valid = true
): void {
  const cx = (tileX + 0.5) * TILE_SIZE;
  const cy = (tileY + 0.5) * TILE_SIZE;
  const r = GAME_CONSTANTS.WATCHTOWER_RANGE * TILE_SIZE;

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = valid ? 'rgba(249, 115, 22, 0.06)' : 'rgba(239, 68, 68, 0.05)';
  ctx.fill();

  ctx.strokeStyle = valid ? 'rgba(249, 115, 22, 0.62)' : 'rgba(239, 68, 68, 0.52)';
  ctx.lineWidth = 1.6;
  ctx.setLineDash([7, 5]);
  ctx.lineDashOffset = isRunning ? -(now * 0.014) : 0;
  ctx.stroke();
  ctx.restore();
}

function renderMinimapTerrainCache(
  cacheCanvas: HTMLCanvasElement,
  planet: PlanetState
): TileCoord | null {
  const ctx = cacheCanvas.getContext('2d');
  if (!ctx) return null;

  const scaleX = cacheCanvas.width / planet.gridWidth;
  const scaleY = cacheCanvas.height / planet.gridHeight;
  let spaceportCoord: TileCoord | null = null;

  for (let gy = 0; gy < planet.gridHeight; gy += 1) {
    const row = planet.tiles[gy];
    if (!row) continue;
    const py = gy * scaleY;
    for (let gx = 0; gx < planet.gridWidth; gx += 1) {
      const tile = row[gx];
      if (!tile) continue;

      if (tile.building) {
        if (tile.building.type === 'wall') {
          ctx.fillStyle = '#d6d3d1';
        } else if (tile.building.type === 'spaceport') {
          ctx.fillStyle = '#22d3ee';
          spaceportCoord = { x: gx, y: gy };
        } else if (tile.building.type === 'watchtower') {
          ctx.fillStyle = '#f97316';
        } else {
          ctx.fillStyle = BUILDINGS[tile.building.type].accentHex;
        }
      } else {
        switch (tile.terrain) {
          case 'plains':
            ctx.fillStyle = '#2d4233';
            break;
          case 'forest':
            ctx.fillStyle = '#154428';
            break;
          case 'rock':
            ctx.fillStyle = '#5a6573';
            break;
          case 'water':
            ctx.fillStyle = '#133a5c';
            break;
          case 'fertile':
            ctx.fillStyle = '#5c5224';
            break;
          case 'desert':
            ctx.fillStyle = '#8b7242';
            break;
          case 'tundra':
            ctx.fillStyle = '#4e6578';
            break;
          case 'swamp':
            ctx.fillStyle = '#233b30';
            break;
          case 'copper_ore':
            ctx.fillStyle = '#c25e28';
            break;
          case 'iron_ore':
            ctx.fillStyle = '#737d8c';
            break;
          case 'gold_ore':
            ctx.fillStyle = '#eab308';
            break;
          case 'diamond_ore':
            ctx.fillStyle = '#22d3ee';
            break;
        }
      }

      ctx.fillRect(gx * scaleX, py, Math.ceil(scaleX), Math.ceil(scaleY));
    }
  }

  return spaceportCoord;
}

// ============================================================================
// MAIN MAP CANVAS COMPONENT
// ============================================================================

export const MapCanvas: React.FC = () => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const minimapCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const offscreenMinimapRef = useRef<HTMLCanvasElement | null>(null);
  const lastMinimapCacheDrawRef = useRef<number>(0);
  const lastMinimapPlanetIdRef = useRef<string>('');
  const lastMinimapTilesRef = useRef<TileState[][] | null>(null);
  const spaceportCoordRef = useRef<TileCoord | null>(null);
  const minimapDraggingRef = useRef<boolean>(false);

  // Store selectors
  const activePlanetId = useGameStore((s) => s.activePlanetId);
  const planet = useGameStore((s) => s.planets[s.activePlanetId]);
  const currentEra = useGameStore((s) => s.currentEra);
  const activeTool = useGameStore((s) => s.activeTool);
  const selectedTile = useGameStore((s) => s.selectedTile);
  const selectedUnitIds = useGameStore((s) => s.selectedUnitIds);
  const selectedEnemyStructureId = useGameStore((s) => s.selectedEnemyStructureId);
  const cameraFocusTarget = useGameStore((s) => s.cameraFocusTarget);
  const speed = useGameStore((s) => s.speed);
  const settings = useGameStore((s) => s.settings);
  const floatingFeedback = useGameStore((s) => s.floatingFeedback);
  const commandPings = useGameStore((s) => s.commandPings);
  const combatEffects = useGameStore((s) => s.combatEffects);

  const interactTile = useGameStore((s) => s.interactTile);
  const selectTile = useGameStore((s) => s.selectTile);
  const selectUnits = useGameStore((s) => s.selectUnits);
  const selectEnemyStructure = useGameStore((s) => s.selectEnemyStructure);
  const commandUnitsToTile = useGameStore((s) => s.commandUnitsToTile);
  const setActiveTool = useGameStore((s) => s.setActiveTool);
  const pruneVisualEffects = useGameStore((s) => s.pruneVisualEffects);

  // Mirror reactive store fields into refs for zero-overhead 60fps canvas rendering
  const renderStateRef = useRef<{
    planet: PlanetState | undefined;
    currentEra: EraId;
    activeTool: ToolMode;
    selectedTile: TileCoord | null;
    selectedUnitIds: string[];
    selectedEnemyStructureId: string | null;
    speed: number;
    settings: GameSettings;
    floatingFeedback: FloatingFeedback[];
    commandPings: CommandPing[];
    combatEffects: CombatEffect[];
  }>({
    planet,
    currentEra,
    activeTool,
    selectedTile,
    selectedUnitIds,
    selectedEnemyStructureId,
    speed,
    settings,
    floatingFeedback,
    commandPings,
    combatEffects,
  });

  renderStateRef.current.planet = planet;
  renderStateRef.current.currentEra = currentEra;
  renderStateRef.current.activeTool = activeTool;
  renderStateRef.current.selectedTile = selectedTile;
  renderStateRef.current.selectedUnitIds = selectedUnitIds;
  renderStateRef.current.selectedEnemyStructureId = selectedEnemyStructureId;
  renderStateRef.current.speed = speed;
  renderStateRef.current.settings = settings;
  renderStateRef.current.floatingFeedback = floatingFeedback;
  renderStateRef.current.commandPings = commandPings;
  renderStateRef.current.combatEffects = combatEffects;

  const viewportRef = useRef<{ width: number; height: number; dpr: number }>({
    width: 0,
    height: 0,
    dpr: 1,
  });

  const cameraRef = useRef<CameraState>({
    x: 0,
    y: 0,
    zoom: INITIAL_ZOOM,
    targetX: 0,
    targetY: 0,
    targetZoom: INITIAL_ZOOM,
    initialized: false,
  });

  const dragRef = useRef<PointerDragState>({
    active: false,
    isPanning: false,
    shiftOnDown: false,
    button: -1,
    startClientX: 0,
    startClientY: 0,
    startScreenX: 0,
    startScreenY: 0,
    lastClientX: 0,
    lastClientY: 0,
    movedDistance: 0,
    pointerId: null,
  });

  const marqueeRef = useRef<MarqueeState>({
    active: false,
    startX: 0,
    startY: 0,
    curX: 0,
    curY: 0,
  });

  const unitVisualPosRef = useRef<Map<string, VisualPos>>(new Map());
  const enemyVisualPosRef = useRef<Map<string, VisualPos>>(new Map());
  const hoveredTileRef = useRef<TileCoord | null>(null);
  const hoveredUnitIdRef = useRef<string | null>(null);
  const hoveredEnemyRef = useRef<HoveredEnemyInfo | null>(null);
  const keysPressedRef = useRef<Set<string>>(new Set());
  const shiftHeldRef = useRef<boolean>(false);
  const lastPruneRef = useRef<number>(0);

  const [hoveredTile, setHoveredTile] = useState<TileCoord | null>(null);
  const [hoveredEnemy, setHoveredEnemy] = useState<HoveredEnemyInfo | null>(null);
  const [zoomPercent, setZoomPercent] = useState<number>(Math.round(INITIAL_ZOOM * 100));
  const [cursorMode, setCursorMode] = useState<
    'default' | 'pointer' | 'grab' | 'grabbing' | 'crosshair'
  >('default');

  const clampCameraTargets = useCallback(() => {
    const currentPlanet = renderStateRef.current.planet;
    if (!currentPlanet) return;
    const { width, height } = viewportRef.current;
    if (width <= 0 || height <= 0) return;

    const cam = cameraRef.current;
    const mapW = currentPlanet.gridWidth * TILE_SIZE * cam.targetZoom;
    const mapH = currentPlanet.gridHeight * TILE_SIZE * cam.targetZoom;

    const marginX = Math.max(120, width * 0.22);
    const marginY = Math.max(100, height * 0.22);

    const minX = width - mapW - marginX;
    const maxX = marginX;
    const minY = height - mapH - marginY;
    const maxY = marginY;

    if (minX <= maxX) {
      cam.targetX = clamp(cam.targetX, minX, maxX);
    } else {
      cam.targetX = (width - mapW) / 2;
    }

    if (minY <= maxY) {
      cam.targetY = clamp(cam.targetY, minY, maxY);
    } else {
      cam.targetY = (height - mapH) / 2;
    }
  }, []);

  const panCameraToTilePoint = useCallback(
    (tileX: number, tileY: number, options?: { zoom?: number; instant?: boolean }) => {
      const currentPlanet = renderStateRef.current.planet;
      if (!currentPlanet) return;
      const { width, height } = viewportRef.current;
      if (width <= 0 || height <= 0) return;

      const cam = cameraRef.current;
      const nextZoom =
        options?.zoom !== undefined
          ? clamp(options.zoom, MIN_ZOOM, MAX_ZOOM)
          : cam.targetZoom;

      const worldX = tileX * TILE_SIZE;
      const worldY = tileY * TILE_SIZE;

      cam.targetZoom = nextZoom;
      cam.targetX = width / 2 - worldX * nextZoom;
      cam.targetY = height / 2 - worldY * nextZoom;
      cam.initialized = true;
      clampCameraTargets();

      if (options?.instant) {
        cam.zoom = cam.targetZoom;
        cam.x = cam.targetX;
        cam.y = cam.targetY;
      }

      setZoomPercent(Math.round(cam.targetZoom * 100));
    },
    [clampCameraTargets]
  );

  const centerOnTownHall = useCallback(
    (instant = false) => {
      const currentPlanet = renderStateRef.current.planet;
      if (!currentPlanet) return;
      const th = currentPlanet.townHallCoord;
      panCameraToTilePoint(th.x + 0.5, th.y + 0.5, { zoom: INITIAL_ZOOM, instant });
    },
    [panCameraToTilePoint]
  );

  const zoomAtPoint = useCallback(
    (nextZoomRaw: number, screenX: number, screenY: number) => {
      const cam = cameraRef.current;
      const nextZoom = clamp(nextZoomRaw, MIN_ZOOM, MAX_ZOOM);
      if (Math.abs(nextZoom - cam.targetZoom) < 0.0005) {
        return;
      }

      const worldX = (screenX - cam.targetX) / cam.targetZoom;
      const worldY = (screenY - cam.targetY) / cam.targetZoom;

      cam.targetZoom = nextZoom;
      cam.targetX = screenX - worldX * nextZoom;
      cam.targetY = screenY - worldY * nextZoom;
      clampCameraTargets();

      setZoomPercent(Math.round(nextZoom * 100));
    },
    [clampCameraTargets]
  );

  const handleZoomButton = useCallback(
    (delta: number) => {
      const { width, height } = viewportRef.current;
      zoomAtPoint(cameraRef.current.targetZoom + delta, width / 2, height / 2);
    },
    [zoomAtPoint]
  );

  const screenToTile = useCallback((sx: number, sy: number): TileCoord | null => {
    const currentPlanet = renderStateRef.current.planet;
    if (!currentPlanet) return null;
    const cam = cameraRef.current;
    const wx = (sx - cam.x) / cam.zoom;
    const wy = (sy - cam.y) / cam.zoom;
    const gx = Math.floor(wx / TILE_SIZE);
    const gy = Math.floor(wy / TILE_SIZE);
    if (gx < 0 || gy < 0 || gx >= currentPlanet.gridWidth || gy >= currentPlanet.gridHeight) {
      return null;
    }
    return { x: gx, y: gy };
  }, []);

  const hitTestUnitAtScreen = useCallback((sx: number, sy: number): CitizenUnit | null => {
    const currentPlanet = renderStateRef.current.planet;
    if (!currentPlanet) return null;
    const cam = cameraRef.current;
    const worldTileX = (sx - cam.x) / (cam.zoom * TILE_SIZE);
    const worldTileY = (sy - cam.y) / (cam.zoom * TILE_SIZE);
    const posMap = unitVisualPosRef.current;

    let closest: CitizenUnit | null = null;
    let closestDistSq = UNIT_HIT_RADIUS_TILES * UNIT_HIT_RADIUS_TILES;

    for (const unit of currentPlanet.units) {
      const vis = posMap.get(unit.id);
      const ux = vis ? vis.rx : unit.x;
      const uy = vis ? vis.ry : unit.y;
      const dx = ux - worldTileX;
      const dy = uy - worldTileY;
      const dSq = dx * dx + dy * dy;
      if (dSq <= closestDistSq) {
        closestDistSq = dSq;
        closest = unit;
      }
    }

    return closest;
  }, []);

  const hitTestEnemyUnitAtScreen = useCallback((sx: number, sy: number): EnemyUnit | null => {
    const currentPlanet = renderStateRef.current.planet;
    if (!currentPlanet) return null;
    const cam = cameraRef.current;
    const worldTileX = (sx - cam.x) / (cam.zoom * TILE_SIZE);
    const worldTileY = (sy - cam.y) / (cam.zoom * TILE_SIZE);
    const posMap = enemyVisualPosRef.current;

    let closest: EnemyUnit | null = null;
    let closestDistSq = ENEMY_HIT_RADIUS_TILES * ENEMY_HIT_RADIUS_TILES;

    for (const enemy of currentPlanet.enemyUnits) {
      const vis = posMap.get(enemy.id);
      const ex = vis ? vis.rx : enemy.x;
      const ey = vis ? vis.ry : enemy.y;
      const dx = ex - worldTileX;
      const dy = ey - worldTileY;
      const dSq = dx * dx + dy * dy;
      if (dSq <= closestDistSq) {
        closestDistSq = dSq;
        closest = enemy;
      }
    }

    return closest;
  }, []);

  const hitTestEnemyStructureAtScreen = useCallback(
    (sx: number, sy: number): EnemyStructure | null => {
      const currentPlanet = renderStateRef.current.planet;
      if (!currentPlanet) return null;
      const tile = screenToTile(sx, sy);
      if (!tile) return null;

      for (const struct of currentPlanet.enemyStructures) {
        if (Math.floor(struct.x) === tile.x && Math.floor(struct.y) === tile.y) {
          return struct;
        }
      }
      return null;
    },
    [screenToTile]
  );

  const updateCursorFromContext = useCallback(() => {
    if (dragRef.current.active && dragRef.current.isPanning) {
      setCursorMode('grabbing');
      return;
    }
    if (marqueeRef.current.active) {
      setCursorMode('crosshair');
      return;
    }
    if (shiftHeldRef.current) {
      setCursorMode('grab');
      return;
    }

    const tool = renderStateRef.current.activeTool;
    const currentPlanet = renderStateRef.current.planet;
    const hover = hoveredTileRef.current;

    if (isBuildingTool(tool)) {
      setCursorMode('crosshair');
      return;
    }

    if (tool === 'demolish') {
      if (currentPlanet && hover) {
        const tile = getTileAt(currentPlanet, hover.x, hover.y);
        if (tile && tile.building) {
          setCursorMode('pointer');
          return;
        }
      }
      setCursorMode('crosshair');
      return;
    }

    // Combat crosshair when units are selected and hovering any enemy unit or enemy structure
    if (renderStateRef.current.selectedUnitIds.length > 0 && hoveredEnemyRef.current !== null) {
      setCursorMode('crosshair');
      return;
    }

    if (hoveredUnitIdRef.current !== null) {
      setCursorMode('pointer');
      return;
    }

    if (hoveredEnemyRef.current?.kind === 'structure') {
      setCursorMode('pointer');
      return;
    }

    if (currentPlanet && hover) {
      const tile = getTileAt(currentPlanet, hover.x, hover.y);
      if (tile) {
        if (tile.building || isGatherableTerrain(tile.terrain)) {
          setCursorMode('pointer');
          return;
        }
      }
    }
    setCursorMode('default');
  }, []);

  useEffect(() => {
    updateCursorFromContext();
  }, [activeTool, selectedUnitIds, updateCursorFromContext]);

  useEffect(() => {
    unitVisualPosRef.current.clear();
    enemyVisualPosRef.current.clear();
    lastMinimapCacheDrawRef.current = 0;
    lastMinimapTilesRef.current = null;
    spaceportCoordRef.current = null;
    if (viewportRef.current.width > 0 && viewportRef.current.height > 0) {
      centerOnTownHall(false);
    }
  }, [activePlanetId, centerOnTownHall]);

  useEffect(() => {
    if (!cameraFocusTarget) return;
    const fx = Number.isInteger(cameraFocusTarget.x)
      ? cameraFocusTarget.x + 0.5
      : cameraFocusTarget.x;
    const fy = Number.isInteger(cameraFocusTarget.y)
      ? cameraFocusTarget.y + 0.5
      : cameraFocusTarget.y;
    panCameraToTilePoint(fx, fy, { instant: false });
  }, [cameraFocusTarget, panCameraToTilePoint]);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const updateCanvasSize = () => {
      const rect = container.getBoundingClientRect();
      const width = Math.max(1, Math.floor(rect.width));
      const height = Math.max(1, Math.floor(rect.height));
      const dpr = Math.min(window.devicePixelRatio || 1, 2.5);

      viewportRef.current = { width, height, dpr };
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;

      if (!cameraRef.current.initialized && renderStateRef.current.planet) {
        centerOnTownHall(true);
      } else {
        clampCameraTargets();
      }
    };

    updateCanvasSize();
    const observer = new ResizeObserver(updateCanvasSize);
    observer.observe(container);
    window.addEventListener('resize', updateCanvasSize);

    return () => {
      observer.disconnect();
      window.removeEventListener('resize', updateCanvasSize);
    };
  }, [centerOnTownHall, clampCameraTargets]);

  useEffect(() => {
    const isTypingTarget = (target: EventTarget | null): boolean => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        target.isContentEditable
      );
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target)) return;
      if (document.querySelector('[role="dialog"]')) return;

      if (e.key === 'Shift') {
        if (!shiftHeldRef.current) {
          shiftHeldRef.current = true;
          updateCursorFromContext();
        }
        return;
      }

      if (
        e.code === 'KeyW' ||
        e.code === 'KeyA' ||
        e.code === 'KeyS' ||
        e.code === 'KeyD' ||
        e.code === 'ArrowUp' ||
        e.code === 'ArrowDown' ||
        e.code === 'ArrowLeft' ||
        e.code === 'ArrowRight'
      ) {
        keysPressedRef.current.add(e.code);
        if (e.code.startsWith('Arrow')) {
          e.preventDefault();
        }
        return;
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Shift') {
        shiftHeldRef.current = false;
        updateCursorFromContext();
        return;
      }
      keysPressedRef.current.delete(e.code);
    };

    const onBlur = () => {
      keysPressedRef.current.clear();
      shiftHeldRef.current = false;
      updateCursorFromContext();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [updateCursorFromContext]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const factor = e.deltaY < 0 ? 1.13 : 1 / 1.13;
      zoomAtPoint(cameraRef.current.targetZoom * factor, sx, sy);
    };

    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      canvas.removeEventListener('wheel', onWheel);
    };
  }, [zoomAtPoint]);

  // Main 60fps requestAnimationFrame rendering, interpolation & minimap loop
  useEffect(() => {
    let rafId = 0;
    let lastFrameTime = performance.now();

    const renderFrame = (now: number) => {
      const dt = Math.min((now - lastFrameTime) / 1000, 0.05);
      lastFrameTime = now;

      const canvas = canvasRef.current;
      const currentPlanet = renderStateRef.current.planet;
      if (canvas && currentPlanet) {
        const ctx = canvas.getContext('2d');
        const { width, height, dpr } = viewportRef.current;

        if (ctx && width > 0 && height > 0) {
          const cam = cameraRef.current;
          if (!cam.initialized) {
            centerOnTownHall(true);
          }

          // Keyboard panning
          const keys = keysPressedRef.current;
          let moveX = 0;
          let moveY = 0;
          if (keys.has('KeyA') || keys.has('ArrowLeft')) moveX += 1;
          if (keys.has('KeyD') || keys.has('ArrowRight')) moveX -= 1;
          if (keys.has('KeyW') || keys.has('ArrowUp')) moveY += 1;
          if (keys.has('KeyS') || keys.has('ArrowDown')) moveY -= 1;

          if (moveX !== 0 || moveY !== 0) {
            const norm = moveX !== 0 && moveY !== 0 ? Math.SQRT1_2 : 1;
            const deltaX = moveX * norm * KEY_PAN_SPEED * dt;
            const deltaY = moveY * norm * KEY_PAN_SPEED * dt;
            cam.targetX += deltaX;
            cam.targetY += deltaY;
            clampCameraTargets();
            cam.x = cam.targetX;
            cam.y = cam.targetY;
          }

          // Smooth camera damping
          const smooth = 1 - Math.exp(-15 * dt);
          cam.zoom += (cam.targetZoom - cam.zoom) * smooth;
          cam.x += (cam.targetX - cam.x) * smooth;
          cam.y += (cam.targetY - cam.y) * smooth;

          if (Math.abs(cam.targetZoom - cam.zoom) < 0.0004) cam.zoom = cam.targetZoom;
          if (Math.abs(cam.targetX - cam.x) < 0.08) cam.x = cam.targetX;
          if (Math.abs(cam.targetY - cam.y) < 0.08) cam.y = cam.targetY;

          // Update 60fps interpolated positions for allied units
          const unitLerp = 1 - Math.exp(-14 * dt);
          const posMap = unitVisualPosRef.current;
          const activeUnitIds = new Set<string>();
          for (const unit of currentPlanet.units) {
            activeUnitIds.add(unit.id);
            const existing = posMap.get(unit.id);
            if (!existing) {
              posMap.set(unit.id, { rx: unit.x, ry: unit.y });
            } else {
              const dx = unit.x - existing.rx;
              const dy = unit.y - existing.ry;
              if (dx * dx + dy * dy > 25) {
                existing.rx = unit.x;
                existing.ry = unit.y;
              } else {
                existing.rx += dx * unitLerp;
                existing.ry += dy * unitLerp;
              }
            }
          }
          if (posMap.size > activeUnitIds.size) {
            for (const id of posMap.keys()) {
              if (!activeUnitIds.has(id)) posMap.delete(id);
            }
          }

          // Update 60fps interpolated positions for enemy units
          const enemyPosMap = enemyVisualPosRef.current;
          const activeEnemyIds = new Set<string>();
          for (const enemy of currentPlanet.enemyUnits) {
            activeEnemyIds.add(enemy.id);
            const existing = enemyPosMap.get(enemy.id);
            if (!existing) {
              enemyPosMap.set(enemy.id, { rx: enemy.x, ry: enemy.y });
            } else {
              const dx = enemy.x - existing.rx;
              const dy = enemy.y - existing.ry;
              if (dx * dx + dy * dy > 25) {
                existing.rx = enemy.x;
                existing.ry = enemy.y;
              } else {
                existing.rx += dx * unitLerp;
                existing.ry += dy * unitLerp;
              }
            }
          }
          if (enemyPosMap.size > activeEnemyIds.size) {
            for (const id of enemyPosMap.keys()) {
              if (!activeEnemyIds.has(id)) enemyPosMap.delete(id);
            }
          }

          // Begin main canvas frame
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.fillStyle = '#070b11';
          ctx.fillRect(0, 0, width, height);

          // Technical dot-grid in void background
          const bgSpacing = 32;
          const bgOffsetX = ((cam.x % bgSpacing) + bgSpacing) % bgSpacing;
          const bgOffsetY = ((cam.y % bgSpacing) + bgSpacing) % bgSpacing;
          ctx.fillStyle = 'rgba(148, 163, 184, 0.09)';
          for (let gx = bgOffsetX; gx < width; gx += bgSpacing) {
            for (let gy = bgOffsetY; gy < height; gy += bgSpacing) {
              ctx.fillRect(gx, gy, 1.2, 1.2);
            }
          }

          const mapW = currentPlanet.gridWidth * TILE_SIZE;
          const mapH = currentPlanet.gridHeight * TILE_SIZE;

          // World-space transform
          ctx.save();
          ctx.translate(cam.x, cam.y);
          ctx.scale(cam.zoom, cam.zoom);

          ctx.fillStyle = 'rgba(2, 6, 23, 0.72)';
          ctx.fillRect(-6, -4, mapW + 14, mapH + 14);

          ctx.strokeStyle = '#334155';
          ctx.lineWidth = 2;
          ctx.strokeRect(-4, -4, mapW + 8, mapH + 8);

          // Coordinate ticks along top & left perimeter
          ctx.fillStyle = '#475569';
          ctx.font = '600 9px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'bottom';
          for (let gx = 0; gx < currentPlanet.gridWidth; gx += 4) {
            ctx.fillText(String(gx).padStart(2, '0'), gx * TILE_SIZE + TILE_SIZE / 2, -8);
          }
          ctx.textAlign = 'right';
          ctx.textBaseline = 'middle';
          for (let gy = 0; gy < currentPlanet.gridHeight; gy += 4) {
            ctx.fillText(String(gy).padStart(2, '0'), -9, gy * TILE_SIZE + TILE_SIZE / 2);
          }

          // Viewport frustum culling
          const minTileX = Math.max(0, Math.floor(-cam.x / (TILE_SIZE * cam.zoom)) - 1);
          const maxTileX = Math.min(
            currentPlanet.gridWidth - 1,
            Math.ceil((width - cam.x) / (TILE_SIZE * cam.zoom)) + 1
          );
          const minTileY = Math.max(0, Math.floor(-cam.y / (TILE_SIZE * cam.zoom)) - 1);
          const maxTileY = Math.min(
            currentPlanet.gridHeight - 1,
            Math.ceil((height - cam.y) / (TILE_SIZE * cam.zoom)) + 1
          );

          // 1. Terrain tiles (frustum-culled)
          for (let gy = minTileY; gy <= maxTileY; gy += 1) {
            const row = currentPlanet.tiles[gy];
            if (!row) continue;
            for (let gx = minTileX; gx <= maxTileX; gx += 1) {
              const tile = row[gx];
              if (!tile) continue;
              drawTerrainTile(
                ctx,
                currentPlanet,
                tile,
                gx * TILE_SIZE,
                gy * TILE_SIZE,
                TILE_SIZE,
                now
              );
            }
          }

          // 2. Subtle gridlines between visible tiles
          if (cam.zoom >= 0.45) {
            ctx.strokeStyle =
              cam.zoom < 0.6 ? 'rgba(148, 163, 184, 0.08)' : 'rgba(148, 163, 184, 0.13)';
            ctx.lineWidth = 1 / cam.zoom;
            ctx.beginPath();
            const gridStartX = minTileX * TILE_SIZE;
            const gridEndX = (maxTileX + 1) * TILE_SIZE;
            const gridStartY = minTileY * TILE_SIZE;
            const gridEndY = (maxTileY + 1) * TILE_SIZE;

            for (let gx = minTileX; gx <= maxTileX + 1; gx += 1) {
              const xPos = gx * TILE_SIZE;
              ctx.moveTo(xPos, gridStartY);
              ctx.lineTo(xPos, gridEndY);
            }
            for (let gy = minTileY; gy <= maxTileY + 1; gy += 1) {
              const yPos = gy * TILE_SIZE;
              ctx.moveTo(gridStartX, yPos);
              ctx.lineTo(gridEndX, yPos);
            }
            ctx.stroke();
          }

          // 3. Player buildings, worker efficiency badges & energy deficit warnings
          const isRunning = renderStateRef.current.speed > 0;
          const era = renderStateRef.current.currentEra;
          const efficiency = currentPlanet.population.efficiency;
          const hasEnergyDeficit = currentPlanet.energy.hasDeficit;

          for (let gy = minTileY; gy <= maxTileY; gy += 1) {
            const row = currentPlanet.tiles[gy];
            if (!row) continue;
            for (let gx = minTileX; gx <= maxTileX; gx += 1) {
              const tile = row[gx];
              if (!tile || !tile.building) continue;

              const px = gx * TILE_SIZE;
              const py = gy * TILE_SIZE;
              const def = BUILDINGS[tile.building.type];
              const canAnimate = isRunning && (def.workersRequired === 0 || efficiency > 0);

              drawBuilding(
                ctx,
                tile.building.type,
                px,
                py,
                TILE_SIZE,
                now,
                canAnimate,
                false,
                era,
                {
                  level: tile.building.level,
                  wallNeighbors:
                    tile.building.type === 'wall'
                      ? getWallNeighbors(currentPlanet, gx, gy)
                      : undefined,
                }
              );

              // Crisp 2.5px HP bar above ANY damaged player building
              if (tile.building.maxHp > 0 && tile.building.hp < tile.building.maxHp) {
                const hpRatio = clamp(tile.building.hp / tile.building.maxHp, 0, 1);
                const hpColor =
                  hpRatio > 0.55 ? '#10b981' : hpRatio > 0.25 ? '#f59e0b' : '#ef4444';
                drawHpBar(
                  ctx,
                  px + TILE_SIZE * 0.5,
                  py - 3.5,
                  TILE_SIZE - 10,
                  2.5,
                  hpRatio,
                  hpColor
                );
              }

              // Worker efficiency warning badge (top-right)
              if (efficiency < 1 && def.workersRequired > 0) {
                const pulse = 0.65 + 0.35 * Math.sin(now * 0.0075);
                const badgeX = px + TILE_SIZE - 8;
                const badgeY = py + 8;
                const badgeColor = efficiency < 0.6 ? '#ef4444' : '#f59e0b';

                ctx.save();
                ctx.globalAlpha = pulse;
                ctx.beginPath();
                ctx.arc(badgeX, badgeY, 5.2, 0, Math.PI * 2);
                ctx.fillStyle = '#090d14';
                ctx.fill();
                ctx.beginPath();
                ctx.arc(badgeX, badgeY, 3.6, 0, Math.PI * 2);
                ctx.fillStyle = badgeColor;
                ctx.fill();
                ctx.fillStyle = '#fef3c7';
                ctx.fillRect(badgeX - 0.7, badgeY - 1.8, 1.4, 2.2);
                ctx.fillRect(badgeX - 0.7, badgeY + 1, 1.4, 1.1);
                ctx.restore();
              }

              // Subtle cyan/red lightning warning dot when energy deficit affects building
              if (hasEnergyDeficit && (def.energyConsumption ?? 0) > 0) {
                const ePulse = 0.55 + 0.45 * Math.sin(now * 0.011);
                const ex = px + 8;
                const ey = py + 8;
                ctx.save();
                ctx.globalAlpha = 0.8 + 0.2 * ePulse;
                ctx.beginPath();
                ctx.arc(ex, ey, 5.2, 0, Math.PI * 2);
                ctx.fillStyle = '#090d14';
                ctx.fill();
                ctx.strokeStyle = ePulse > 0.5 ? '#ef4444' : '#38bdf8';
                ctx.lineWidth = 1.3;
                ctx.stroke();

                // Tiny crisp lightning bolt
                ctx.fillStyle = ePulse > 0.5 ? '#fca5a5' : '#7dd3fc';
                ctx.beginPath();
                ctx.moveTo(ex + 0.8, ey - 3.2);
                ctx.lineTo(ex - 2.0, ey + 0.3);
                ctx.lineTo(ex - 0.1, ey + 0.3);
                ctx.lineTo(ex - 1.0, ey + 3.2);
                ctx.lineTo(ex + 2.1, ey - 0.4);
                ctx.lineTo(ex + 0.2, ey - 0.4);
                ctx.closePath();
                ctx.fill();
                ctx.restore();
              }
            }
          }

          // 4. Rival Civilizations: Enemy Structures (frustum-culled)
          const selectedEnemyStructId = renderStateRef.current.selectedEnemyStructureId;
          const hoveredEnemyInfo = hoveredEnemyRef.current;
          let structurePill: {
            worldX: number;
            worldY: number;
            text: string;
            borderColor: string;
          } | null = null;

          for (const struct of currentPlanet.enemyStructures) {
            const sx = Math.floor(struct.x);
            const sy = Math.floor(struct.y);
            if (sx < minTileX - 1 || sx > maxTileX + 1 || sy < minTileY - 1 || sy > maxTileY + 1) {
              continue;
            }
            const fColor = getFactionColor(currentPlanet, struct.factionId);
            const isSel = selectedEnemyStructId === struct.id;
            const isHov =
              hoveredEnemyInfo?.kind === 'structure' && hoveredEnemyInfo.id === struct.id;

            drawEnemyStructure(
              ctx,
              struct,
              fColor,
              sx * TILE_SIZE,
              sy * TILE_SIZE,
              TILE_SIZE,
              now,
              isRunning,
              isSel,
              isHov
            );

            if (isHov || isSel) {
              structurePill = {
                worldX: sx * TILE_SIZE + TILE_SIZE / 2,
                worldY: sy * TILE_SIZE - 8,
                text: `${struct.name} (${Math.ceil(struct.hp)}/${struct.maxHp})`,
                borderColor: fColor,
              };
            }
          }

          // 5. Command Pings (world space, 700ms)
          const wallNow = Date.now();
          let hasExpiredVisual = false;
          const pings = renderStateRef.current.commandPings;
          if (pings.length > 0) {
            for (const ping of pings) {
              const elapsed = wallNow - ping.createdAt;
              if (elapsed >= COMMAND_PING_DURATION_MS) {
                hasExpiredVisual = true;
                continue;
              }
              if (elapsed < 0) continue;
              const progress = clamp(elapsed / COMMAND_PING_DURATION_MS, 0, 1);
              drawCommandPing(ctx, ping, progress);
            }
          }

          // 6. Allied Units (frustum-culled, 60fps smooth)
          const selectedUnitSet = new Set(renderStateRef.current.selectedUnitIds);
          for (const unit of currentPlanet.units) {
            const vis = posMap.get(unit.id);
            const ux = vis ? vis.rx : unit.x;
            const uy = vis ? vis.ry : unit.y;

            if (
              ux < minTileX - 2 ||
              ux > maxTileX + 3 ||
              uy < minTileY - 2 ||
              uy > maxTileY + 3
            ) {
              continue;
            }

            drawUnit(
              ctx,
              unit,
              ux * TILE_SIZE,
              uy * TILE_SIZE,
              selectedUnitSet.has(unit.id),
              cam.zoom,
              now,
              isRunning
            );
          }

          // 7. Enemy Units (frustum-culled, 60fps smooth)
          for (const enemy of currentPlanet.enemyUnits) {
            const vis = enemyPosMap.get(enemy.id);
            const ex = vis ? vis.rx : enemy.x;
            const ey = vis ? vis.ry : enemy.y;

            if (
              ex < minTileX - 1 ||
              ex > maxTileX + 2 ||
              ey < minTileY - 1 ||
              ey > maxTileY + 2
            ) {
              continue;
            }

            const fColor = getFactionColor(currentPlanet, enemy.factionId);
            const isHov = hoveredEnemyInfo?.kind === 'unit' && hoveredEnemyInfo.id === enemy.id;

            drawEnemyUnit(
              ctx,
              enemy,
              fColor,
              ex * TILE_SIZE,
              ey * TILE_SIZE,
              now,
              isRunning,
              isHov
            );
          }

          // 8. Combat Effects (crossed-slash / spark bursts, 420ms, respects settings.showCombatEffects)
          const cEffects = renderStateRef.current.combatEffects;
          const showCombatEffects = renderStateRef.current.settings.showCombatEffects;
          if (cEffects.length > 0) {
            for (const eff of cEffects) {
              const elapsed = wallNow - eff.createdAt;
              if (elapsed >= COMBAT_EFFECT_DURATION_MS) {
                hasExpiredVisual = true;
                continue;
              }
              if (elapsed < 0 || !showCombatEffects) continue;
              const progress = clamp(elapsed / COMBAT_EFFECT_DURATION_MS, 0, 1);
              drawCombatEffect(ctx, eff, progress);
            }
          }

          // 9. Interactive hover overlay (world space)
          const hover = hoveredTileRef.current;
          const tool = renderStateRef.current.activeTool;

          // Subtle watchtower dashed range ring (5.5 tiles) when selected or hovered
          const sel = renderStateRef.current.selectedTile;
          let watchtowerRingTile: TileCoord | null = null;
          if (sel) {
            const selTile = getTileAt(currentPlanet, sel.x, sel.y);
            if (selTile?.building?.type === 'watchtower') {
              drawWatchtowerRangeRing(ctx, sel.x, sel.y, now, isRunning, true);
              watchtowerRingTile = sel;
            }
          }
          if (
            hover &&
            !marqueeRef.current.active &&
            tool === 'select' &&
            (!watchtowerRingTile ||
              watchtowerRingTile.x !== hover.x ||
              watchtowerRingTile.y !== hover.y)
          ) {
            const hovTile = getTileAt(currentPlanet, hover.x, hover.y);
            if (hovTile?.building?.type === 'watchtower') {
              drawWatchtowerRangeRing(ctx, hover.x, hover.y, now, isRunning, true);
            }
          }

          let hoverPill: {
            worldX: number;
            worldY: number;
            text: string;
            borderColor: string;
            textColor: string;
            bgColor: string;
          } | null = null;

          if (hover && !marqueeRef.current.active) {
            const hoverTile = getTileAt(currentPlanet, hover.x, hover.y);
            if (hoverTile) {
              const px = hover.x * TILE_SIZE;
              const py = hover.y * TILE_SIZE;

              if (isBuildingTool(tool)) {
                const validation = canPlaceBuilding(currentPlanet, hover.x, hover.y, tool, era);
                const buildingDef = BUILDINGS[tool];
                const ghostDrawCtx: BuildingDrawContext | undefined =
                  tool === 'wall'
                    ? { level: 1, wallNeighbors: getWallNeighbors(currentPlanet, hover.x, hover.y) }
                    : undefined;

                // Watchtower range ring preview while placing
                if (tool === 'watchtower') {
                  drawWatchtowerRangeRing(ctx, hover.x, hover.y, now, isRunning, validation.valid);
                }

                // Extractor Proximity Visual: clean dashed 8-tile reach circle centered on hovered tile
                if (buildingDef.isExtractor === true) {
                  const hcx = px + TILE_SIZE * 0.5;
                  const hcy = py + TILE_SIZE * 0.5;
                  const proxR = GAME_CONSTANTS.EXTRACTOR_PROXIMITY_RADIUS * TILE_SIZE;
                  const anchor = findNearestPlayerBuildingInRange(
                    currentPlanet,
                    hover.x,
                    hover.y,
                    GAME_CONSTANTS.EXTRACTOR_PROXIMITY_RADIUS
                  );
                  const inProximity = anchor !== null;

                  ctx.save();
                  ctx.beginPath();
                  ctx.arc(hcx, hcy, proxR, 0, Math.PI * 2);
                  ctx.fillStyle = inProximity
                    ? 'rgba(16, 185, 129, 0.055)'
                    : 'rgba(239, 68, 68, 0.06)';
                  ctx.fill();

                  ctx.strokeStyle = inProximity
                    ? 'rgba(16, 185, 129, 0.68)'
                    : 'rgba(239, 68, 68, 0.72)';
                  ctx.lineWidth = 1.75;
                  ctx.setLineDash([8, 6]);
                  ctx.lineDashOffset = isRunning ? -(now * 0.014) : 0;
                  ctx.stroke();

                  // Subtle tether line to nearest anchor building when within 8-tile reach
                  if (anchor) {
                    const acx = (anchor.x + 0.5) * TILE_SIZE;
                    const acy = (anchor.y + 0.5) * TILE_SIZE;
                    ctx.beginPath();
                    ctx.moveTo(hcx, hcy);
                    ctx.lineTo(acx, acy);
                    ctx.strokeStyle = 'rgba(16, 185, 129, 0.45)';
                    ctx.lineWidth = 1.4;
                    ctx.setLineDash([4, 4]);
                    ctx.stroke();

                    ctx.setLineDash([]);
                    ctx.beginPath();
                    ctx.arc(acx, acy, 4.5, 0, Math.PI * 2);
                    ctx.fillStyle = '#10b981';
                    ctx.fill();
                  }
                  ctx.restore();
                }

                if (validation.valid) {
                  const projected = getProjectedBuildingProduction(
                    currentPlanet,
                    hover.x,
                    hover.y,
                    tool
                  );

                  if (projected.adjacencyBonus > 0 && projected.adjacencyNeighbors > 0) {
                    const adjCoords = getAdjacencyHighlightCoords(
                      currentPlanet,
                      hover.x,
                      hover.y,
                      tool,
                      projected.adjacencyNeighbors
                    );
                    ctx.save();
                    ctx.strokeStyle = '#f59e0b';
                    ctx.fillStyle = 'rgba(245, 158, 11, 0.14)';
                    ctx.lineWidth = 1.8;
                    ctx.setLineDash([4, 3]);
                    for (const adj of adjCoords) {
                      const ax = adj.x * TILE_SIZE;
                      const ay = adj.y * TILE_SIZE;
                      ctx.fillRect(ax + 1, ay + 1, TILE_SIZE - 2, TILE_SIZE - 2);
                      ctx.strokeRect(ax + 2, ay + 2, TILE_SIZE - 4, TILE_SIZE - 4);
                    }
                    ctx.restore();
                  }

                  ctx.fillStyle = 'rgba(16, 185, 129, 0.24)';
                  ctx.fillRect(px, py, TILE_SIZE, TILE_SIZE);
                  drawBuilding(ctx, tool, px, py, TILE_SIZE, now, false, true, era, ghostDrawCtx);
                  ctx.strokeStyle = '#10b981';
                  ctx.lineWidth = 2;
                  ctx.strokeRect(px + 1, py + 1, TILE_SIZE - 2, TILE_SIZE - 2);

                  const entries = Object.entries(projected.production) as Array<
                    [ResourceId, number | undefined]
                  >;
                  const prodParts: string[] = [];
                  for (const [resId, rate] of entries) {
                    if (typeof rate === 'number' && rate > 0) {
                      const resDef = RESOURCES[resId];
                      prodParts.push(`+${rate.toFixed(1)}/s ${resDef.name}`);
                    }
                  }

                  const hasBonus =
                    projected.sameTerrainBonus > 0 || projected.adjacencyBonus > 0;

                  if (prodParts.length > 0) {
                    const pillLabel = hasBonus
                      ? `★ ${prodParts.join(' · ')}`
                      : prodParts.join(' · ');
                    hoverPill = {
                      worldX: px + TILE_SIZE / 2,
                      worldY: py - 4,
                      text: pillLabel,
                      borderColor: hasBonus ? '#f59e0b' : '#10b981',
                      textColor: hasBonus ? '#fde68a' : '#a7f3d0',
                      bgColor: 'rgba(9, 13, 20, 0.92)',
                    };
                  } else if (buildingDef.scienceOutput && buildingDef.scienceOutput > 0) {
                    const energySuffix = buildingDef.energyConsumption
                      ? ` · -${buildingDef.energyConsumption} MW`
                      : '';
                    hoverPill = {
                      worldX: px + TILE_SIZE / 2,
                      worldY: py - 4,
                      text: `+${buildingDef.scienceOutput.toFixed(1)}/s Pesquisa${energySuffix}`,
                      borderColor: tool === 'spaceport' ? '#22d3ee' : '#c084fc',
                      textColor: tool === 'spaceport' ? '#a5f3fc' : '#e9d5ff',
                      bgColor: 'rgba(9, 13, 20, 0.92)',
                    };
                  } else if (buildingDef.energyOutput && buildingDef.energyOutput > 0) {
                    hoverPill = {
                      worldX: px + TILE_SIZE / 2,
                      worldY: py - 4,
                      text: `+${buildingDef.energyOutput} MW Energia`,
                      borderColor: '#38bdf8',
                      textColor: '#bae6fd',
                      bgColor: 'rgba(9, 13, 20, 0.92)',
                    };
                  } else if (tool === 'watchtower') {
                    hoverPill = {
                      worldX: px + TILE_SIZE / 2,
                      worldY: py - 4,
                      text: `Torre · Alcance ${GAME_CONSTANTS.WATCHTOWER_RANGE} tiles`,
                      borderColor: '#f97316',
                      textColor: '#fed7aa',
                      bgColor: 'rgba(9, 13, 20, 0.92)',
                    };
                  } else if (tool === 'wall') {
                    const wallHp = getWallMaxHp(1, currentPlanet.nation.unlockedTechs);
                    hoverPill = {
                      worldX: px + TILE_SIZE / 2,
                      worldY: py - 4,
                      text: `Paliçada · ${wallHp} HP`,
                      borderColor: '#a8a29e',
                      textColor: '#e7e5e4',
                      bgColor: 'rgba(9, 13, 20, 0.92)',
                    };
                  } else if (buildingDef.housingBonus > 0) {
                    const energySuffix = buildingDef.energyConsumption
                      ? ` · -${buildingDef.energyConsumption} MW`
                      : '';
                    hoverPill = {
                      worldX: px + TILE_SIZE / 2,
                      worldY: py - 4,
                      text: `+${buildingDef.housingBonus} Hab.${energySuffix}`,
                      borderColor: '#10b981',
                      textColor: '#a7f3d0',
                      bgColor: 'rgba(9, 13, 20, 0.92)',
                    };
                  }
                } else {
                  ctx.fillStyle = 'rgba(239, 68, 68, 0.28)';
                  ctx.fillRect(px, py, TILE_SIZE, TILE_SIZE);
                  ctx.save();
                  ctx.globalAlpha = 0.45;
                  drawBuilding(ctx, tool, px, py, TILE_SIZE, now, false, true, era, ghostDrawCtx);
                  ctx.restore();
                  ctx.strokeStyle = '#ef4444';
                  ctx.lineWidth = 2;
                  ctx.strokeRect(px + 1, py + 1, TILE_SIZE - 2, TILE_SIZE - 2);

                  if (validation.reason) {
                    hoverPill = {
                      worldX: px + TILE_SIZE / 2,
                      worldY: py - 4,
                      text: validation.reason,
                      borderColor: '#ef4444',
                      textColor: '#fecaca',
                      bgColor: 'rgba(24, 9, 12, 0.94)',
                    };
                  }
                }
              } else if (tool === 'demolish') {
                if (hoverTile.building && hoverTile.building.type !== 'town_hall') {
                  ctx.fillStyle = 'rgba(239, 68, 68, 0.34)';
                  ctx.fillRect(px, py, TILE_SIZE, TILE_SIZE);
                  ctx.strokeStyle = '#ef4444';
                  ctx.lineWidth = 2.2;
                  ctx.strokeRect(px + 1, py + 1, TILE_SIZE - 2, TILE_SIZE - 2);

                  ctx.strokeStyle = 'rgba(254, 202, 202, 0.85)';
                  ctx.lineWidth = 1.6;
                  ctx.beginPath();
                  ctx.moveTo(px + 12, py + 12);
                  ctx.lineTo(px + TILE_SIZE - 12, py + TILE_SIZE - 12);
                  ctx.moveTo(px + TILE_SIZE - 12, py + 12);
                  ctx.lineTo(px + 12, py + TILE_SIZE - 12);
                  ctx.stroke();

                  hoverPill = {
                    worldX: px + TILE_SIZE / 2,
                    worldY: py - 4,
                    text: `Demolir ${BUILDINGS[hoverTile.building.type].name}`,
                    borderColor: '#ef4444',
                    textColor: '#fecaca',
                    bgColor: 'rgba(24, 9, 12, 0.94)',
                  };
                } else {
                  ctx.save();
                  ctx.strokeStyle = 'rgba(239, 68, 68, 0.45)';
                  ctx.lineWidth = 1.5;
                  ctx.setLineDash([4, 3]);
                  ctx.strokeRect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4);
                  ctx.restore();
                }
              } else {
                const isGatherable = !hoverTile.building && isGatherableTerrain(hoverTile.terrain);

                if (hoveredEnemyInfo && selectedUnitSet.size > 0) {
                  // Crimson combat reticle around hovered enemy tile
                  drawSelectionBrackets(ctx, px, py, TILE_SIZE, '#ef4444', 9, 2.0);
                } else if (isGatherable) {
                  const gatherColor =
                    hoverTile.terrain === 'forest'
                      ? '#f59e0b'
                      : hoverTile.terrain === 'copper_ore'
                        ? '#ea580c'
                        : hoverTile.terrain === 'gold_ore'
                          ? '#facc15'
                          : hoverTile.terrain === 'diamond_ore'
                            ? '#22d3ee'
                            : '#cbd5e1';
                  ctx.fillStyle =
                    hoverTile.terrain === 'forest'
                      ? 'rgba(245, 158, 11, 0.12)'
                      : hoverTile.terrain === 'copper_ore'
                        ? 'rgba(234, 88, 12, 0.14)'
                        : hoverTile.terrain === 'gold_ore'
                          ? 'rgba(250, 204, 21, 0.15)'
                          : hoverTile.terrain === 'diamond_ore'
                            ? 'rgba(34, 211, 238, 0.16)'
                            : 'rgba(203, 213, 225, 0.12)';
                  ctx.fillRect(px, py, TILE_SIZE, TILE_SIZE);

                  drawSelectionBrackets(ctx, px, py, TILE_SIZE, gatherColor, 8, 1.8);

                  const cx = px + TILE_SIZE / 2;
                  const cy = py + TILE_SIZE / 2;
                  ctx.strokeStyle = gatherColor;
                  ctx.lineWidth = 1.3;
                  ctx.beginPath();
                  ctx.moveTo(cx - 5, cy);
                  ctx.lineTo(cx - 2, cy);
                  ctx.moveTo(cx + 2, cy);
                  ctx.lineTo(cx + 5, cy);
                  ctx.moveTo(cx, cy - 5);
                  ctx.lineTo(cx, cy - 2);
                  ctx.moveTo(cx, cy + 2);
                  ctx.lineTo(cx, cy + 5);
                  ctx.stroke();
                } else {
                  ctx.strokeStyle =
                    selectedUnitSet.size > 0 && hoverTile.terrain !== 'water'
                      ? 'rgba(16, 185, 129, 0.55)'
                      : 'rgba(226, 232, 240, 0.42)';
                  ctx.lineWidth = 1.5;
                  ctx.strokeRect(px + 1, py + 1, TILE_SIZE - 2, TILE_SIZE - 2);
                }
              }
            }
          }

          // 10. Selected tile sharp amber-400 corner-bracket frame
          if (sel && getTileAt(currentPlanet, sel.x, sel.y)) {
            const spx = sel.x * TILE_SIZE;
            const spy = sel.y * TILE_SIZE;
            const pulse = 0.85 + 0.15 * Math.sin(now * 0.005);
            ctx.save();
            ctx.globalAlpha = pulse;
            drawSelectionBrackets(ctx, spx, spy, TILE_SIZE, '#fbbf24', 11, 2.5);
            ctx.restore();
          }

          ctx.restore(); // End world-space transform

          // 11. RTS Marquee Selection Box (screen space)
          const marquee = marqueeRef.current;
          if (marquee.active) {
            const mx = Math.min(marquee.startX, marquee.curX);
            const my = Math.min(marquee.startY, marquee.curY);
            const mw = Math.abs(marquee.curX - marquee.startX);
            const mh = Math.abs(marquee.curY - marquee.startY);
            ctx.save();
            ctx.fillStyle = 'rgba(16, 185, 129, 0.16)';
            ctx.fillRect(mx, my, mw, mh);
            ctx.strokeStyle = '#10b981';
            ctx.lineWidth = 1.5;
            ctx.strokeRect(mx + 0.5, my + 0.5, mw, mh);
            ctx.restore();
          }

          // 12. Screen-space crisp pills (placement pill or enemy structure label)
          if (hoverPill) {
            drawScreenPill(
              ctx,
              hoverPill.worldX * cam.zoom + cam.x,
              hoverPill.worldY * cam.zoom + cam.y,
              hoverPill.text,
              hoverPill.borderColor,
              hoverPill.textColor,
              hoverPill.bgColor
            );
          } else if (structurePill) {
            drawScreenPill(
              ctx,
              structurePill.worldX * cam.zoom + cam.x,
              structurePill.worldY * cam.zoom + cam.y,
              structurePill.text,
              structurePill.borderColor,
              '#f8fafc',
              'rgba(15, 10, 18, 0.92)'
            );
          }

          // 13. Floating feedback animations (screen space, 1000ms)
          const feedbacks = renderStateRef.current.floatingFeedback;
          if (feedbacks.length > 0) {
            ctx.save();
            ctx.font =
              '700 12px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';

            for (const item of feedbacks) {
              const elapsed = wallNow - item.createdAt;
              if (elapsed >= FEEDBACK_DURATION_MS) {
                hasExpiredVisual = true;
                continue;
              }
              if (elapsed < 0) continue;

              const progress = clamp(elapsed / FEEDBACK_DURATION_MS, 0, 1);
              const easeOut = 1 - (1 - progress) * (1 - progress);
              const alpha =
                progress < 0.55 ? 1 : clamp(1 - (progress - 0.55) / 0.45, 0, 1);

              const anchorWorldX = (Number.isInteger(item.x) ? item.x + 0.5 : item.x) * TILE_SIZE;
              const anchorWorldY = (Number.isInteger(item.y) ? item.y + 0.2 : item.y) * TILE_SIZE;
              const sx = anchorWorldX * cam.zoom + cam.x;
              const sy = anchorWorldY * cam.zoom + cam.y - easeOut * 38;

              ctx.globalAlpha = alpha;
              ctx.lineWidth = 3.5;
              ctx.strokeStyle = 'rgba(2, 6, 23, 0.92)';
              ctx.strokeText(item.text, sx, sy);
              ctx.fillStyle = item.color;
              ctx.fillText(item.text, sx, sy);
            }
            ctx.restore();
          }

          // Prune expired floatingFeedback, commandPings, or combatEffects
          if (
            (feedbacks.length > 0 || pings.length > 0 || cEffects.length > 0) &&
            hasExpiredVisual &&
            wallNow - lastPruneRef.current > 180
          ) {
            lastPruneRef.current = wallNow;
            pruneVisualEffects(wallNow);
          }

          // 14. Interactive 96×66 Minimap (192×132, exact 2px per tile)
          const minimapCanvas = minimapCanvasRef.current;
          if (minimapCanvas) {
            if (!offscreenMinimapRef.current) {
              const off = document.createElement('canvas');
              off.width = MINIMAP_WIDTH;
              off.height = MINIMAP_HEIGHT;
              offscreenMinimapRef.current = off;
            }
            const cacheCanvas = offscreenMinimapRef.current;
            if (
              lastMinimapPlanetIdRef.current !== currentPlanet.id ||
              lastMinimapTilesRef.current !== currentPlanet.tiles ||
              now - lastMinimapCacheDrawRef.current >= MINIMAP_TERRAIN_REFRESH_MS
            ) {
              spaceportCoordRef.current = renderMinimapTerrainCache(cacheCanvas, currentPlanet);
              lastMinimapCacheDrawRef.current = now;
              lastMinimapPlanetIdRef.current = currentPlanet.id;
              lastMinimapTilesRef.current = currentPlanet.tiles;
            }

            const mCtx = minimapCanvas.getContext('2d');
            if (mCtx) {
              const scaleX = MINIMAP_WIDTH / currentPlanet.gridWidth;
              const scaleY = MINIMAP_HEIGHT / currentPlanet.gridHeight;

              mCtx.drawImage(cacheCanvas, 0, 0);

              // Rival structures (all expanding rival nations) as bright faction-colored squares
              for (const struct of currentPlanet.enemyStructures) {
                const mx = (struct.x + 0.5) * scaleX;
                const my = (struct.y + 0.5) * scaleY;
                const sSize =
                  struct.kind === 'citadel' ? 4.4 : struct.kind === 'outpost' ? 3.4 : 2.8;
                mCtx.fillStyle = '#020617';
                mCtx.fillRect(mx - sSize / 2 - 0.8, my - sSize / 2 - 0.8, sSize + 1.6, sSize + 1.6);
                mCtx.fillStyle = getFactionColor(currentPlanet, struct.factionId);
                mCtx.fillRect(mx - sSize / 2, my - sSize / 2, sSize, sSize);
              }

              // Enemy units as crimson dots
              for (const enemy of currentPlanet.enemyUnits) {
                const vis = enemyPosMap.get(enemy.id);
                const ex = (vis ? vis.rx : enemy.x) * scaleX;
                const ey = (vis ? vis.ry : enemy.y) * scaleY;
                const dot = enemy.role === 'warlord' ? 3.0 : 2.0;
                mCtx.fillStyle = '#ef4444';
                mCtx.fillRect(ex - dot / 2, ey - dot / 2, dot, dot);
              }

              // Pulsing gold marker for Prefeitura (Town Hall)
              const th = currentPlanet.townHallCoord;
              const thPulse = 0.55 + 0.45 * Math.sin(now * 0.007);
              const thMx = (th.x + 0.5) * scaleX;
              const thMy = (th.y + 0.5) * scaleY;
              mCtx.beginPath();
              mCtx.arc(thMx, thMy, 3.0 + thPulse * 1.5, 0, Math.PI * 2);
              mCtx.fillStyle = `rgba(251, 191, 36, ${(0.3 + 0.35 * thPulse).toFixed(2)})`;
              mCtx.fill();
              mCtx.fillStyle = '#fef08a';
              mCtx.fillRect(thMx - 1.5, thMy - 1.5, 3, 3);

              // Pulsing cyan orbital beacon for Porto Espacial (Spaceport)
              const sp = spaceportCoordRef.current;
              if (sp) {
                const spPulse = 0.5 + 0.5 * Math.sin(now * 0.0085);
                const spMx = (sp.x + 0.5) * scaleX;
                const spMy = (sp.y + 0.5) * scaleY;
                mCtx.beginPath();
                mCtx.arc(spMx, spMy, 3.2 + spPulse * 2.0, 0, Math.PI * 2);
                mCtx.fillStyle = `rgba(34, 211, 238, ${(0.28 + 0.4 * spPulse).toFixed(2)})`;
                mCtx.fill();
                mCtx.fillStyle = '#a5f3fc';
                mCtx.fillRect(spMx - 1.5, spMy - 1.5, 3, 3);
              }

              // Allied units (cyan villagers, emerald/amber military, bright gold Captain)
              let captainMinimapPos: { x: number; y: number } | null = null;
              for (const unit of currentPlanet.units) {
                const vis = posMap.get(unit.id);
                const ux = (vis ? vis.rx : unit.x) * scaleX;
                const uy = (vis ? vis.ry : unit.y) * scaleY;

                if (unit.isCaptain) {
                  captainMinimapPos = { x: ux, y: uy };
                  continue;
                }

                const isUnitSelected = selectedUnitSet.has(unit.id);
                if (isUnitSelected) {
                  mCtx.fillStyle = '#34d399';
                  mCtx.fillRect(ux - 1.4, uy - 1.4, 2.8, 2.8);
                } else if (unit.role === 'villager') {
                  mCtx.fillStyle = '#38bdf8';
                  mCtx.fillRect(ux - 0.9, uy - 0.9, 1.8, 1.8);
                } else if (unit.role === 'militia' || unit.role === 'cavalry') {
                  mCtx.fillStyle = '#f59e0b';
                  mCtx.fillRect(ux - 1.1, uy - 1.1, 2.2, 2.2);
                } else {
                  mCtx.fillStyle = '#10b981';
                  mCtx.fillRect(ux - 1.2, uy - 1.2, 2.4, 2.4);
                }
              }

              // Draw Captain bright gold dot on top so it never gets obscured
              if (captainMinimapPos) {
                mCtx.beginPath();
                mCtx.arc(captainMinimapPos.x, captainMinimapPos.y, 3.2, 0, Math.PI * 2);
                mCtx.fillStyle = 'rgba(253, 224, 71, 0.35)';
                mCtx.fill();
                mCtx.fillStyle = '#fde047';
                mCtx.fillRect(captainMinimapPos.x - 1.6, captainMinimapPos.y - 1.6, 3.2, 3.2);
              }

              // White camera viewport rectangle
              const vx = (-cam.x / (cam.zoom * TILE_SIZE)) * scaleX;
              const vy = (-cam.y / (cam.zoom * TILE_SIZE)) * scaleY;
              const vw = (width / (cam.zoom * TILE_SIZE)) * scaleX;
              const vh = (height / (cam.zoom * TILE_SIZE)) * scaleY;

              mCtx.strokeStyle = 'rgba(2, 6, 23, 0.85)';
              mCtx.lineWidth = 2.4;
              mCtx.strokeRect(vx, vy, vw, vh);
              mCtx.strokeStyle = '#f8fafc';
              mCtx.lineWidth = 1.25;
              mCtx.strokeRect(vx, vy, vw, vh);
            }
          }
        }
      }

      rafId = window.requestAnimationFrame(renderFrame);
    };

    rafId = window.requestAnimationFrame(renderFrame);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [centerOnTownHall, clampCameraTargets, pruneVisualEffects]);

  // Pointer handlers
  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      const canvas = canvasRef.current;
      if (!canvas) return;

      const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;

      const shiftOnDown = e.shiftKey || shiftHeldRef.current;
      const immediatePan = e.button === 1;

      dragRef.current = {
        active: true,
        isPanning: immediatePan,
        shiftOnDown,
        button: e.button,
        startClientX: e.clientX,
        startClientY: e.clientY,
        startScreenX: sx,
        startScreenY: sy,
        lastClientX: e.clientX,
        lastClientY: e.clientY,
        movedDistance: 0,
        pointerId: e.pointerId,
      };

      marqueeRef.current = {
        active: false,
        startX: sx,
        startY: sy,
        curX: sx,
        curY: sy,
      };

      canvas.setPointerCapture(e.pointerId);
      updateCursorFromContext();
    },
    [updateCursorFromContext]
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      const canvas = canvasRef.current;
      if (!canvas) return;

      const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;

      const drag = dragRef.current;
      if (drag.active) {
        const dx = e.clientX - drag.lastClientX;
        const dy = e.clientY - drag.lastClientY;
        drag.movedDistance += Math.hypot(dx, dy);
        drag.lastClientX = e.clientX;
        drag.lastClientY = e.clientY;

        if (drag.button === 2 && !drag.isPanning && drag.movedDistance > RIGHT_DRAG_THRESHOLD) {
          drag.isPanning = true;
          updateCursorFromContext();
        }

        if (
          drag.button === 0 &&
          drag.shiftOnDown &&
          !drag.isPanning &&
          drag.movedDistance > LEFT_DRAG_THRESHOLD
        ) {
          drag.isPanning = true;
          updateCursorFromContext();
        }

        if (drag.isPanning) {
          const cam = cameraRef.current;
          cam.targetX += dx;
          cam.targetY += dy;
          clampCameraTargets();
          cam.x = cam.targetX;
          cam.y = cam.targetY;
        } else if (
          drag.button === 0 &&
          !drag.shiftOnDown &&
          renderStateRef.current.activeTool === 'select' &&
          drag.movedDistance > LEFT_DRAG_THRESHOLD
        ) {
          const wasActive = marqueeRef.current.active;
          marqueeRef.current.active = true;
          marqueeRef.current.startX = drag.startScreenX;
          marqueeRef.current.startY = drag.startScreenY;
          marqueeRef.current.curX = sx;
          marqueeRef.current.curY = sy;
          if (!wasActive) {
            updateCursorFromContext();
          }
        }
      }

      const nextTile = screenToTile(sx, sy);
      const prevTile = hoveredTileRef.current;

      const isSelectIdle = renderStateRef.current.activeTool === 'select' && !drag.active;
      const hitUnit = isSelectIdle ? hitTestUnitAtScreen(sx, sy) : null;
      const nextUnitId = hitUnit ? hitUnit.id : null;
      const unitChanged = hoveredUnitIdRef.current !== nextUnitId;
      hoveredUnitIdRef.current = nextUnitId;

      // Hit-test enemy units and enemy structures for hover highlights & combat hints
      let nextEnemy: HoveredEnemyInfo | null = null;
      if (isSelectIdle) {
        const hitEnemyUnit = hitTestEnemyUnitAtScreen(sx, sy);
        if (hitEnemyUnit) {
          nextEnemy = {
            kind: 'unit',
            id: hitEnemyUnit.id,
            name: hitEnemyUnit.name,
            x: Math.floor(hitEnemyUnit.x),
            y: Math.floor(hitEnemyUnit.y),
          };
        } else {
          const hitEnemyStruct = hitTestEnemyStructureAtScreen(sx, sy);
          if (hitEnemyStruct) {
            nextEnemy = {
              kind: 'structure',
              id: hitEnemyStruct.id,
              name: hitEnemyStruct.name,
              x: Math.floor(hitEnemyStruct.x),
              y: Math.floor(hitEnemyStruct.y),
            };
          }
        }
      }

      const prevEnemy = hoveredEnemyRef.current;
      const enemyChanged =
        prevEnemy?.id !== nextEnemy?.id || prevEnemy?.kind !== nextEnemy?.kind;
      hoveredEnemyRef.current = nextEnemy;
      if (enemyChanged) {
        setHoveredEnemy(nextEnemy);
      }

      if (
        prevTile?.x !== nextTile?.x ||
        prevTile?.y !== nextTile?.y ||
        unitChanged ||
        enemyChanged
      ) {
        hoveredTileRef.current = nextTile;
        if (prevTile?.x !== nextTile?.x || prevTile?.y !== nextTile?.y) {
          setHoveredTile(nextTile);
        }
        updateCursorFromContext();
      }
    },
    [
      clampCameraTargets,
      hitTestEnemyStructureAtScreen,
      hitTestEnemyUnitAtScreen,
      hitTestUnitAtScreen,
      screenToTile,
      updateCursorFromContext,
    ]
  );

  const handlePointerUp = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      const canvas = canvasRef.current;
      const drag = dragRef.current;
      const marquee = marqueeRef.current;

      if (canvas && drag.pointerId !== null && canvas.hasPointerCapture(drag.pointerId)) {
        canvas.releasePointerCapture(drag.pointerId);
      }

      const wasActive = drag.active;
      const movedDistance = drag.movedDistance;
      const button = drag.button;
      const wasMarquee = marquee.active;
      const mStartX = marquee.startX;
      const mStartY = marquee.startY;
      const mEndX = marquee.curX;
      const mEndY = marquee.curY;

      dragRef.current = {
        active: false,
        isPanning: false,
        shiftOnDown: false,
        button: -1,
        startClientX: 0,
        startClientY: 0,
        startScreenX: 0,
        startScreenY: 0,
        lastClientX: 0,
        lastClientY: 0,
        movedDistance: 0,
        pointerId: null,
      };

      marqueeRef.current = {
        active: false,
        startX: 0,
        startY: 0,
        curX: 0,
        curY: 0,
      };

      updateCursorFromContext();

      if (!wasActive || !canvas) return;

      const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;

      // 1. Marquee box selection completion
      if (wasMarquee) {
        const currentPlanet = renderStateRef.current.planet;
        if (!currentPlanet) return;
        const cam = cameraRef.current;
        const posMap = unitVisualPosRef.current;
        const minX = Math.min(mStartX, mEndX) - 6;
        const maxX = Math.max(mStartX, mEndX) + 6;
        const minY = Math.min(mStartY, mEndY) - 6;
        const maxY = Math.max(mStartY, mEndY) + 6;

        const hitIds: string[] = [];
        for (const unit of currentPlanet.units) {
          const vis = posMap.get(unit.id);
          const ux = (vis ? vis.rx : unit.x) * TILE_SIZE * cam.zoom + cam.x;
          const uy = (vis ? vis.ry : unit.y) * TILE_SIZE * cam.zoom + cam.y;
          if (ux >= minX && ux <= maxX && uy >= minY && uy <= maxY) {
            hitIds.push(unit.id);
          }
        }

        if (hitIds.length > 0) {
          selectUnits(hitIds, e.shiftKey);
        }
        return;
      }

      // 2. Right-click tap (moved <= 6px)
      if (button === 2 && movedDistance <= RIGHT_DRAG_THRESHOLD) {
        if (renderStateRef.current.activeTool !== 'select') {
          setActiveTool('select');
          return;
        }
        if (renderStateRef.current.selectedUnitIds.length > 0) {
          const hitEnemyUnit = hitTestEnemyUnitAtScreen(sx, sy);
          if (hitEnemyUnit) {
            commandUnitsToTile(Math.floor(hitEnemyUnit.x), Math.floor(hitEnemyUnit.y));
            return;
          }
          const hitEnemyStruct = hitTestEnemyStructureAtScreen(sx, sy);
          if (hitEnemyStruct) {
            commandUnitsToTile(Math.floor(hitEnemyStruct.x), Math.floor(hitEnemyStruct.y));
            return;
          }
          const tileCoord = screenToTile(sx, sy);
          if (tileCoord) {
            commandUnitsToTile(tileCoord.x, tileCoord.y);
          }
        }
        return;
      }

      // 3. Left-click tap (moved <= 5px)
      if (button === 0 && movedDistance <= LEFT_DRAG_THRESHOLD) {
        if (renderStateRef.current.activeTool === 'select') {
          // Hit-test allied units first
          const hitUnit = hitTestUnitAtScreen(sx, sy);
          if (hitUnit) {
            selectUnits([hitUnit.id], e.shiftKey);
            return;
          }

          // Hit-test enemy structures to inspect them
          const hitEnemyStruct = hitTestEnemyStructureAtScreen(sx, sy);
          if (hitEnemyStruct) {
            selectEnemyStructure(hitEnemyStruct.id);
            return;
          }
        }

        const tileCoord = screenToTile(sx, sy);
        if (tileCoord) {
          interactTile(tileCoord.x, tileCoord.y);
        } else if (renderStateRef.current.activeTool === 'select') {
          selectTile(null);
          selectEnemyStructure(null);
        }
      }
    },
    [
      commandUnitsToTile,
      hitTestEnemyStructureAtScreen,
      hitTestEnemyUnitAtScreen,
      hitTestUnitAtScreen,
      interactTile,
      screenToTile,
      selectEnemyStructure,
      selectTile,
      selectUnits,
      setActiveTool,
      updateCursorFromContext,
    ]
  );

  const handlePointerCancel = useCallback(() => {
    const canvas = canvasRef.current;
    const drag = dragRef.current;

    if (canvas && drag.pointerId !== null && canvas.hasPointerCapture(drag.pointerId)) {
      canvas.releasePointerCapture(drag.pointerId);
    }

    dragRef.current = {
      active: false,
      isPanning: false,
      shiftOnDown: false,
      button: -1,
      startClientX: 0,
      startClientY: 0,
      startScreenX: 0,
      startScreenY: 0,
      lastClientX: 0,
      lastClientY: 0,
      movedDistance: 0,
      pointerId: null,
    };

    marqueeRef.current = {
      active: false,
      startX: 0,
      startY: 0,
      curX: 0,
      curY: 0,
    };

    updateCursorFromContext();
  }, [updateCursorFromContext]);

  const handlePointerLeave = useCallback(() => {
    if (!dragRef.current.active) {
      hoveredTileRef.current = null;
      hoveredUnitIdRef.current = null;
      hoveredEnemyRef.current = null;
      setHoveredTile(null);
      setHoveredEnemy(null);
      updateCursorFromContext();
    }
  }, [updateCursorFromContext]);

  const handleContextMenu = useCallback((e: React.MouseEvent<HTMLCanvasElement>) => {
    e.preventDefault();
  }, []);

  // Minimap pointer interaction handlers
  const panFromMinimapEvent = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      const mCanvas = minimapCanvasRef.current;
      const currentPlanet = renderStateRef.current.planet;
      if (!mCanvas || !currentPlanet) return;

      const rect = mCanvas.getBoundingClientRect();
      const nx = clamp((e.clientX - rect.left) / rect.width, 0, 1);
      const ny = clamp((e.clientY - rect.top) / rect.height, 0, 1);

      panCameraToTilePoint(nx * currentPlanet.gridWidth, ny * currentPlanet.gridHeight, {
        instant: true,
      });
    },
    [panCameraToTilePoint]
  );

  const handleMinimapPointerDown = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      e.stopPropagation();
      minimapDraggingRef.current = true;
      e.currentTarget.setPointerCapture(e.pointerId);
      panFromMinimapEvent(e);
    },
    [panFromMinimapEvent]
  );

  const handleMinimapPointerMove = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      e.stopPropagation();
      if (!minimapDraggingRef.current) return;
      panFromMinimapEvent(e);
    },
    [panFromMinimapEvent]
  );

  const handleMinimapPointerUp = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    e.stopPropagation();
    minimapDraggingRef.current = false;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  }, []);

  const handleMinimapContextMenu = useCallback((e: React.MouseEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    e.stopPropagation();
  }, []);

  // Derive top-left HUD readout text & contextual RTS/Combat command hint
  const hoveredTileState =
    planet && hoveredTile ? getTileAt(planet, hoveredTile.x, hoveredTile.y) : null;

  const coordReadout = hoveredTileState
    ? `X: ${String(hoveredTileState.x).padStart(2, '0')}  Y: ${String(
        hoveredTileState.y
      ).padStart(2, '0')} // ${TERRAIN_METADATA[hoveredTileState.terrain].name.toUpperCase()}${
        hoveredTileState.building
          ? ` // ${BUILDINGS[hoveredTileState.building.type].name.toUpperCase()}`
          : hoveredEnemy?.kind === 'structure'
            ? ` // ${hoveredEnemy.name.toUpperCase()}`
            : hoveredTileState.maxResourceAmount > 0 &&
                isGatherableTerrain(hoveredTileState.terrain)
              ? ` (${Math.ceil(hoveredTileState.resourceAmount)}/${hoveredTileState.maxResourceAmount})`
              : ''
      }`
    : planet
      ? `${planet.name.toUpperCase()} (${planet.gridWidth}×${planet.gridHeight}) // PRONTO`
      : 'CARREGANDO SETOR...';

  let commandHintLabel: string | null = null;
  let commandHintTone: 'normal' | 'invalid' | 'combat' = 'normal';

  if (activeTool === 'select' && selectedUnitIds.length > 0 && planet) {
    const selectedSet = new Set(selectedUnitIds);
    const hasVillager = planet.units.some(
      (u) => selectedSet.has(u.id) && u.role === 'villager'
    );
    const count = selectedUnitIds.length;
    const unitWord = count === 1 ? 'UNIDADE' : 'UNIDADES';

    if (hoveredEnemy) {
      commandHintLabel = `BOTÃO DIR.: ATACAR ${hoveredEnemy.name.toUpperCase()}`;
      commandHintTone = 'combat';
    } else if (hoveredTileState) {
      if (hoveredTileState.terrain === 'water') {
        commandHintLabel = 'TERRENO INACESSÍVEL (ÁGUA)';
        commandHintTone = 'invalid';
      } else if (
        hasVillager &&
        hoveredTileState.terrain === 'forest' &&
        !hoveredTileState.building
      ) {
        commandHintLabel = `BOTÃO DIR.: COLETAR MADEIRA (${count})`;
      } else if (
        hasVillager &&
        hoveredTileState.terrain === 'rock' &&
        !hoveredTileState.building
      ) {
        commandHintLabel = `BOTÃO DIR.: MINERAR PEDRA (${count})`;
      } else if (
        hasVillager &&
        hoveredTileState.terrain === 'copper_ore' &&
        !hoveredTileState.building
      ) {
        commandHintLabel = `BOTÃO DIR.: MINERAR COBRE (${count})`;
      } else if (
        hasVillager &&
        hoveredTileState.terrain === 'iron_ore' &&
        !hoveredTileState.building
      ) {
        commandHintLabel = `BOTÃO DIR.: MINERAR FERRO (${count})`;
      } else if (
        hasVillager &&
        hoveredTileState.terrain === 'gold_ore' &&
        !hoveredTileState.building
      ) {
        commandHintLabel = `BOTÃO DIR.: MINERAR OURO (${count})`;
      } else if (
        hasVillager &&
        hoveredTileState.terrain === 'diamond_ore' &&
        !hoveredTileState.building
      ) {
        commandHintLabel = `BOTÃO DIR.: MINERAR DIAMANTE (${count})`;
      } else if (hasVillager && hoveredTileState.building?.type === 'farm') {
        commandHintLabel = `BOTÃO DIR.: COLHER FAZENDA (${count})`;
      } else {
        commandHintLabel = `BOTÃO DIR.: MOVER ${count} ${unitWord}`;
      }
    } else {
      commandHintLabel = `${count} ${unitWord} • BOTÃO DIR. COMANDA`;
    }
  }

  const cursorClass =
    cursorMode === 'grabbing'
      ? 'cursor-grabbing'
      : cursorMode === 'grab'
        ? 'cursor-grab'
        : cursorMode === 'pointer'
          ? 'cursor-pointer'
          : cursorMode === 'crosshair'
            ? 'cursor-crosshair'
            : 'cursor-default';

  return (
    <div
      ref={containerRef}
      className="relative h-full w-full overflow-hidden bg-[#070b11] select-none"
    >
      <canvas
        ref={canvasRef}
        className={`block h-full w-full touch-none ${cursorClass}`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onPointerLeave={handlePointerLeave}
        onContextMenu={handleContextMenu}
      />

      {/* Top-left coordinate & contextual RTS/Combat command hint readout */}
      <div className="pointer-events-none absolute left-3 top-3 flex flex-wrap items-center gap-2">
        <div className="hud-panel flex items-center gap-2 rounded-sm px-2.5 py-1.5">
          <span className="h-1.5 w-1.5 rounded-full bg-[#d4a359]" />
          <span className="font-mono text-[10.5px] font-semibold tracking-wider text-slate-200 tabular-nums">
            {coordReadout}
          </span>
        </div>

        {commandHintLabel && (
          <div
            className={`flex items-center gap-2 rounded-sm border px-2.5 py-1.5 font-mono text-[10.5px] font-semibold tracking-wider shadow-lg backdrop-blur-md ${
              commandHintTone === 'combat'
                ? 'border-rose-500/80 bg-rose-950/90 text-rose-100'
                : commandHintTone === 'invalid'
                  ? 'border-red-500/60 bg-red-950/85 text-red-200'
                  : 'border-emerald-500/60 bg-emerald-950/90 text-emerald-200'
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                commandHintTone === 'combat'
                  ? 'bg-rose-400 animate-pulse'
                  : commandHintTone === 'invalid'
                    ? 'bg-red-400'
                    : 'bg-emerald-400'
              }`}
            />
            <span>{commandHintLabel}</span>
          </div>
        )}
      </div>

      {/* Bottom-left Interactive Minimap (192x132 for 96x66 world) */}
      <div
        className="hud-panel absolute bottom-3 left-3 overflow-hidden rounded-sm"
        onPointerDown={(e) => e.stopPropagation()}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
      >
        <div className="flex items-center justify-between border-b border-[#1c2535] bg-[#0d131d]/90 px-2 py-1 font-mono text-[9px] font-semibold tracking-widest text-slate-400">
          <span className="flex items-center gap-1.5">
            <span className="h-1.5 w-1.5 rounded-full bg-[#d4a359]" />
            <span>MINIMAPA</span>
          </span>
          <span className="text-slate-500 tabular-nums">
            {planet ? `${planet.gridWidth}×${planet.gridHeight}` : '96×66'}
          </span>
        </div>
        <canvas
          ref={minimapCanvasRef}
          width={MINIMAP_WIDTH}
          height={MINIMAP_HEIGHT}
          className="block cursor-crosshair touch-none"
          style={{ width: `${MINIMAP_WIDTH}px`, height: `${MINIMAP_HEIGHT}px` }}
          onPointerDown={handleMinimapPointerDown}
          onPointerMove={handleMinimapPointerMove}
          onPointerUp={handleMinimapPointerUp}
          onPointerCancel={handleMinimapPointerUp}
          onContextMenu={handleMinimapContextMenu}
        />
      </div>

      {/* Bottom-right Tactical Camera Overlay Controls */}
      <div className="hud-panel absolute bottom-3 right-3 flex items-center overflow-hidden rounded-sm">
        <span className="border-r border-[#1c2535] px-2.5 py-1.5 font-mono text-[10.5px] font-semibold tabular-nums text-slate-300">
          {zoomPercent}%
        </span>
        <button
          type="button"
          onClick={() => handleZoomButton(-ZOOM_STEP)}
          title="Afastar zoom"
          aria-label="Afastar zoom"
          className="flex h-8 w-8 items-center justify-center border-r border-[#1c2535] text-slate-300 transition-colors hover:bg-[#141d2b] hover:text-[#e8c27d] active:bg-[#1c283b]"
        >
          <ZoomOut className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => handleZoomButton(ZOOM_STEP)}
          title="Aproximar zoom"
          aria-label="Aproximar zoom"
          className="flex h-8 w-8 items-center justify-center border-r border-[#1c2535] text-slate-300 transition-colors hover:bg-[#141d2b] hover:text-[#e8c27d] active:bg-[#1c283b]"
        >
          <ZoomIn className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => centerOnTownHall(false)}
          title="Centralizar na Prefeitura [H]"
          className="flex h-8 items-center gap-1.5 px-2.5 font-mono text-[10.5px] font-semibold tracking-wide text-slate-200 transition-colors hover:bg-[#141d2b] hover:text-[#e8c27d] active:bg-[#1c283b]"
        >
          <Crosshair className="h-3.5 w-3.5 text-[#d4a359]" />
          <span>Centralizar</span>
        </button>
      </div>
    </div>
  );
};
