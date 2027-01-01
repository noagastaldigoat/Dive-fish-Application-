/** Geometry for the Map page: map units, zoom limits, grouping and label placement. */
import type { SwellArea } from './api';
import { COAST } from './coast';
import type { IslandId, Spot } from './types';

/**
 * Web Mercator, so satellite tiles line up, scaled so that one unit is about
 * 1.1 km around Hawaiʻi.
 */
const LON = Math.cos((20.7 * Math.PI) / 180) * 100;
const mercator = (lat: number) => (Math.log(Math.tan(((45 + lat / 2) * Math.PI) / 180)) * 180) / Math.PI;
const TOP_LAT = mercator(23);
export const toX = (lon: number) => (lon + 161) * LON;
export const toY = (lat: number) => (TOP_LAT - mercator(lat)) * LON;

export const toLon = (x: number) => x / LON - 161;
export const toLat = (y: number) => (Math.atan(Math.exp(((TOP_LAT - y / LON) * Math.PI) / 180)) * 360) / Math.PI - 90;

/** What is on screen: the unit at the center, and pixels per unit. */
export interface View {
  x: number;
  y: number;
  k: number;
}
export type Box = readonly [x0: number, y0: number, x1: number, y1: number];
export interface Size {
  w: number;
  h: number;
}
/** Space covered by the controls on top and the panel at the bottom. */
export interface Inset {
  top: number;
  bottom: number;
}

const around = (w: number, s: number, e: number, n: number): Box => [toX(w), toY(n), toX(e), toY(s)];
export const CHAIN = around(-160.3, 18.85, -154.75, 22.3);
export const ISLAND_BOX: Record<IslandId, Box> = {
  kauai: around(-159.84, 21.82, -159.24, 22.28),
  oahu: around(-158.34, 21.2, -157.6, 21.76),
  molokai: around(-157.36, 21.0, -156.66, 21.26),
  lanai: around(-157.11, 20.69, -156.76, 20.98),
  maui: around(-156.76, 20.53, -155.93, 21.08),
  hawaii: around(-156.13, 18.86, -154.75, 20.32),
};
/** Water covered by each wave model grid. */
const AREA_BOX: Record<SwellArea, Box> = {
  kauai: around(-160.35, 21.7, -159.2, 22.35),
  oahu: around(-158.35, 21.2, -157.6, 21.75),
  maui: around(-157.4, 20.4, -155.9, 21.3),
  hawaii: around(-156.2, 18.85, -154.7, 20.35),
};

/** Closest zoom: about 1 km across a phone, where roads and beaches show. */
export const MAX_K = 400;
/** From here the swell grid is too wide to put an arrow on every screen, so spots show their own. */
export const CLOSE_K = 50;
/** From here each spot shows its number and its own wind arrow. */
export const DETAIL_K = 9;

export const middle = (b: Box) => ({ x: (b[0] + b[2]) / 2, y: (b[1] + b[3]) / 2 });

export function fit(b: Box, size: Size, inset: Inset): View {
  const h = Math.max(120, size.h - inset.top - inset.bottom);
  const k = Math.min((size.w - 24) / (b[2] - b[0]), h / (b[3] - b[1]), MAX_K);
  const m = middle(b);
  // Center in the part that isn't covered.
  return { x: m.x, y: m.y + (inset.bottom - inset.top) / 2 / k, k };
}

/** Keeps the islands within reach however far someone drags or zooms. */
export function clamp(v: View, size: Size, inset: Inset): View {
  const k = Math.min(MAX_K, Math.max(fit(CHAIN, size, inset).k * 0.9, v.k));
  return { k, x: Math.min(CHAIN[2], Math.max(CHAIN[0], v.x)), y: Math.min(CHAIN[3], Math.max(CHAIN[1], v.y)) };
}

/** Zoom by `f` keeping the point under (px, py) where it is. */
export function zoomAt(v: View, f: number, px: number, py: number, size: Size): View {
  const k = Math.min(MAX_K, v.k * f);
  const dx = px - size.w / 2;
  const dy = py - size.h / 2;
  return { k, x: v.x + dx / v.k - dx / k, y: v.y + dy / v.k - dy / k };
}

export function visible(v: View, size: Size, pad = 0): Box {
  const w = size.w / 2 / v.k + pad;
  const h = size.h / 2 / v.k + pad;
  return [v.x - w, v.y - h, v.x + w, v.y + h];
}
export const overlaps = (a: Box, b: Box) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
export const areasIn = (b: Box) => (Object.keys(AREA_BOX) as SwellArea[]).filter((a) => overlaps(AREA_BOX[a], b));

/** The island being looked at, or null when the whole chain is in view. */
export function islandInView(v: View, size: Size, inset: Inset): IslandId | null {
  if (v.k < fit(CHAIN, size, inset).k * 2.2) return null;
  const at = { x: v.x, y: v.y - (inset.bottom - inset.top) / 2 / v.k };
  const gap = (b: Box) => Math.hypot(Math.max(b[0] - at.x, 0, at.x - b[2]), Math.max(b[1] - at.y, 0, at.y - b[3]));
  const mid = (b: Box) => Math.hypot(middle(b).x - at.x, middle(b).y - at.y);
  return (Object.keys(ISLAND_BOX) as IslandId[]).sort(
    (a, b) => gap(ISLAND_BOX[a]) - gap(ISLAND_BOX[b]) || mid(ISLAND_BOX[a]) - mid(ISLAND_BOX[b]),
  )[0];
}

export interface Group {
  spots: Spot[];
  /** Screen position. */
  x: number;
  y: number;
}

/** Spots too close to tap apart become one group. The picked spot always stands alone. */
export function groupSpots(spots: Spot[], v: View, size: Size, picked: string | null, reach = 38): Group[] {
  const out: Group[] = [];
  for (const s of spots) {
    const x = (toX(s.lon) - v.x) * v.k + size.w / 2;
    const y = (toY(s.lat) - v.y) * v.k + size.h / 2;
    const near = s.id === picked ? undefined : out.find((g) => g.spots[0].id !== picked && Math.hypot(g.x - x, g.y - y) < reach);
    if (near) {
      near.x = (near.x * near.spots.length + x) / (near.spots.length + 1);
      near.y = (near.y * near.spots.length + y) / (near.spots.length + 1);
      near.spots.push(s);
    } else out.push({ spots: [s], x, y });
  }
  return out;
}

/** A box big enough to pull a group of spots apart. */
export function groupBox(spots: Spot[]): Box {
  const xs = spots.map((s) => toX(s.lon));
  const ys = spots.map((s) => toY(s.lat));
  const pad = Math.max(0.8, (Math.max(...xs) - Math.min(...xs)) * 0.25, (Math.max(...ys) - Math.min(...ys)) * 0.25);
  return [Math.min(...xs) - pad, Math.min(...ys) - pad, Math.max(...xs) + pad, Math.max(...ys) + pad];
}

/** Marks already on screen, so arrows and labels don't land on them. */
export class Taken {
  private list: Box[] = [];
  free(b: Box) {
    return !this.list.some((t) => overlaps(t, b));
  }
  add(b: Box) {
    this.list.push(b);
  }
  /** Takes the box if it is free. */
  claim(b: Box) {
    const ok = this.free(b);
    if (ok) this.add(b);
    return ok;
  }
}

/** The most detailed level USGS serves. */
const MAX_TILE_ZOOM = 16;
/** The whole world's width, and its left and top edges, in map units. */
const WORLD = 360 * LON;
const WORLD_X = toX(-180);
const WORLD_Y = (TOP_LAT - 180) * LON;

export interface TileSet {
  z: number;
  /** First column and row, and how many of each. */
  x: number;
  y: number;
  cols: number;
  rows: number;
}
/** The photo or road map tiles that cover the screen. `coarser` picks a wider, blurrier level. */
export function tilesFor(v: View, size: Size, coarser = 0): TileSet {
  const z = Math.max(3, Math.min(MAX_TILE_ZOOM, Math.ceil(Math.log2((v.k * WORLD) / 256))) - coarser);
  const unit = WORLD / 2 ** z;
  const b = visible(v, size);
  const x = Math.floor((b[0] - WORLD_X) / unit);
  const y = Math.floor((b[1] - WORLD_Y) / unit);
  return { z, x, y, cols: Math.floor((b[2] - WORLD_X) / unit) - x + 1, rows: Math.floor((b[3] - WORLD_Y) / unit) - y + 1 };
}
/** Where a tile set's corner sits on screen, and how much its 256 px tiles are scaled. */
export function placeTiles(t: TileSet, v: View, size: Size) {
  const unit = WORLD / 2 ** t.z;
  return {
    left: (WORLD_X + t.x * unit - v.x) * v.k + size.w / 2,
    top: (WORLD_Y + t.y * unit - v.y) * v.k + size.h / 2,
    scale: (unit * v.k) / 256,
  };
}

/** Land outlines as points, for asking whether a mark would sit on land. */
const outlines = (detail: 1 | 2) => COAST.flatMap(({ box, d }) => {
  const path = d[detail];
  if (!path) return [];
  const n = (path.match(/-?\d+/g) ?? []).map(Number);
  const pts: [number, number][] = [[n[0], n[1]]];
  for (let i = 2; i + 1 < n.length; i += 2) pts.push([pts[pts.length - 1][0] + n[i], pts[pts.length - 1][1] + n[i + 1]]);
  return [{ box, pts: pts.map(([x, y]) => [x / 100, y / 100] as const) }];
});
const LAND = outlines(1);
let fineLand: typeof LAND | null = null;
/** `fine` uses the full outline: slower, for close zooms with few marks. */
export function onLand(x: number, y: number, fine = false): boolean {
  return (fine ? (fineLand ??= outlines(2)) : LAND).some(({ box, pts }) => {
    if (x < box[0] || x > box[2] || y < box[1] || y > box[3]) return false;
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [[ax, ay], [bx, by]] = [pts[i], pts[j]];
      if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
    }
    return inside;
  });
}

/** Every nth point of the 0.02° swell grid, so arrows stay `px` apart at any zoom. */
export function gridStep(k: number, px = 66): number {
  let n = 1;
  while (n * 2 * k < px) n *= 2;
  return n;
}
