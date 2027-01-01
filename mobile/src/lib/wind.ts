/** Reading and coloring the NWS wind grid for the Map's wind view. */
import type { WindGrid } from './api';
import { dayTimeHST } from './format';
import { toX, toY } from './mapView';

export interface WindField {
  time: string;
  cols: number;
  rows: number;
  /** Map units of the south-west and north-east cells. */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  bytes: Uint8Array;
}

export interface Wind {
  kt: number;
  gustKt: number | null;
  /** Compass direction it comes from, in degrees. */
  from: number;
  /** The way it blows, as a unit step east and north. */
  e: number;
  n: number;
}

const NONE = 255;

export function readWind(g: WindGrid): WindField {
  const raw = atob(g.data);
  const bytes = Uint8Array.from(raw, (c) => c.charCodeAt(0));
  if (bytes.length !== g.cols * g.rows * 3) throw new Error('Wind grid has the wrong size');
  return { time: g.time, cols: g.cols, rows: g.rows, x0: toX(g.west), y0: toY(g.south), x1: toX(g.east), y1: toY(g.north), bytes };
}

const EAST = Float32Array.from({ length: 180 }, (_, i) => -Math.sin((i * 2 * Math.PI) / 180));
const NORTH = Float32Array.from({ length: 180 }, (_, i) => -Math.cos((i * 2 * Math.PI) / 180));

/** Wind at a place on the map (map units), smoothed between the four cells around it. */
export function windAt(f: WindField, x: number, y: number): Wind | null {
  const r = ((y - f.y0) / (f.y1 - f.y0)) * (f.rows - 1);
  const c = ((x - f.x0) / (f.x1 - f.x0)) * (f.cols - 1);
  if (!(r >= 0 && c >= 0 && r <= f.rows - 1 && c <= f.cols - 1)) return null;
  const r0 = Math.min(f.rows - 2, Math.floor(r));
  const c0 = Math.min(f.cols - 2, Math.floor(c));
  const size = f.rows * f.cols;
  let [kt, gust, e, n] = [0, 0, 0, 0];
  let gusts = true;
  for (let k = 0; k < 4; k++) {
    const w = (k & 1 ? c - c0 : 1 - c + c0) * (k & 2 ? r - r0 : 1 - r + r0);
    const i = (r0 + (k >> 1)) * f.cols + c0 + (k & 1);
    const s = f.bytes[i];
    if (s === NONE) return null;
    const d = f.bytes[2 * size + i];
    kt += s * w;
    gust += f.bytes[size + i] * w;
    gusts &&= f.bytes[size + i] !== NONE;
    e += EAST[d] * w;
    n += NORTH[d] * w;
  }
  const len = Math.hypot(e, n) || 1;
  return { kt, gustKt: gusts ? gust : null, e: e / len, n: n / len, from: Math.round((Math.atan2(-e, -n) * 180) / Math.PI + 360) % 360 };
}

/** 0 at the edge of the forecast area, 1 a little inside it, so the colors fade out instead of stopping at a line. */
export function edgeFade(f: WindField, x: number, y: number): number {
  const d = Math.min(x - f.x0, f.x1 - x, f.y0 - y, y - f.y1);
  return Math.max(0, Math.min(1, d / 50));
}

export type WindUnit = 'kt' | 'mph';
export const inUnit = (kt: number, unit: WindUnit) => Math.round(unit === 'kt' ? kt : kt * 1.150779);
export const unitWord = (unit: WindUnit) => (unit === 'kt' ? 'knots' : 'mph');

/** Speed colors, in knots. No pink: that is kept for official warnings. Always shown with the key. */
export const WIND_STOPS: [kt: number, rgb: [number, number, number]][] = [
  [0, [62, 92, 122]],
  [5, [45, 124, 150]],
  [10, [38, 150, 140]],
  [15, [96, 158, 82]],
  [20, [196, 158, 58]],
  [25, [204, 108, 50]],
  [30, [160, 60, 44]],
  [35, [92, 34, 52]],
];
export function windColor(kt: number): [number, number, number] {
  const i = WIND_STOPS.findIndex(([m]) => m > kt);
  if (i === -1) return WIND_STOPS[WIND_STOPS.length - 1][1];
  if (i === 0) return WIND_STOPS[0][1];
  const [[m0, a], [m1, b]] = [WIND_STOPS[i - 1], WIND_STOPS[i]];
  const t = (kt - m0) / (m1 - m0);
  return [0, 1, 2].map((j) => Math.round(a[j] + (b[j] - a[j]) * t)) as [number, number, number];
}

export const windTimeLabel = (t: string) => (t === 'now' ? 'Now' : dayTimeHST(t).replace(':00', '').replace('am', 'AM').replace('pm', 'PM'));
