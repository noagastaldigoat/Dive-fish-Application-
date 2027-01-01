/** Reading and coloring the wind grids for the Map's wind view. */
import type { WindGrid } from './api';
import { dayTimeHST } from './format';

export interface Wind {
  mph: number;
  /** Direction it blows toward, as a unit step east and north. */
  e: number;
  n: number;
}

function sampleOne(g: WindGrid, lat: number, lon: number): [number, number] | null {
  const r = (lat - g.lat0) / g.dLat;
  const c = (lon - g.lon0) / g.dLon;
  if (r < 0 || c < 0 || r > g.rows - 1 || c > g.cols - 1) return null;
  const r0 = Math.min(g.rows - 2, Math.floor(r));
  const c0 = Math.min(g.cols - 2, Math.floor(c));
  const [fr, fc] = [r - r0, c - c0];
  const i = r0 * g.cols + c0;
  const at = (a: (number | null)[]) => {
    const [p, q, s, t] = [a[i], a[i + 1], a[i + g.cols], a[i + g.cols + 1]];
    if (p === null || q === null || s === null || t === null) return null;
    return ((p * (1 - fc) + q * fc) * (1 - fr) + (s * (1 - fc) + t * fc) * fr) / 10;
  };
  const u = at(g.u);
  const v = at(g.v);
  return u === null || v === null ? null : [u, v];
}

/** How far inside the fine grid's edge it takes over fully, in degrees, so no seam shows. */
const BLEND = 0.15;

/** Wind at a point: the fine grid where there is one, easing into the coarse grid at its edge. */
export function windAt(coarse: WindGrid | null, fine: WindGrid | null, lat: number, lon: number): Wind | null {
  const a = coarse && sampleOne(coarse, lat, lon);
  const b = fine && sampleOne(fine, lat, lon);
  let uv = a ?? b;
  if (a && b && fine) {
    const edge = Math.min(lat - fine.lat0, fine.lat0 + fine.dLat * (fine.rows - 1) - lat, lon - fine.lon0, fine.lon0 + fine.dLon * (fine.cols - 1) - lon);
    const w = Math.min(1, edge / BLEND);
    uv = [a[0] + (b[0] - a[0]) * w, a[1] + (b[1] - a[1]) * w];
  }
  if (!uv) return null;
  const mph = Math.hypot(uv[0], uv[1]);
  return { mph, e: mph ? uv[0] / mph : 0, n: mph ? uv[1] / mph : 0 };
}

/** 0 at the edge of the model, 1 from half a degree inside it, so the colors fade out instead of stopping at a line. */
export function edgeFade(g: WindGrid, lat: number, lon: number): number {
  const d = Math.min(lat - g.lat0, g.lat0 + g.dLat * (g.rows - 1) - lat, lon - g.lon0, g.lon0 + g.dLon * (g.cols - 1) - lon);
  return Math.max(0, Math.min(1, d / 0.5));
}

/** Compass direction it comes from, in degrees. */
export const windFrom = (w: Wind) => Math.round((Math.atan2(-w.e, -w.n) * 180) / Math.PI + 360) % 360;
export const toKnots = (mph: number) => Math.round(mph * 0.868976);

/** Speed colors. No pink: that is kept for official warnings. Always shown with the key. */
export const WIND_STOPS: [mph: number, rgb: [number, number, number]][] = [
  [0, [62, 92, 122]],
  [5, [45, 124, 150]],
  [10, [38, 150, 140]],
  [15, [96, 158, 82]],
  [20, [196, 158, 58]],
  [25, [204, 108, 50]],
  [30, [160, 60, 44]],
  [40, [92, 34, 52]],
];
export function windColor(mph: number): [number, number, number] {
  const i = WIND_STOPS.findIndex(([m]) => m > mph);
  if (i === -1) return WIND_STOPS[WIND_STOPS.length - 1][1];
  if (i === 0) return WIND_STOPS[0][1];
  const [[m0, a], [m1, b]] = [WIND_STOPS[i - 1], WIND_STOPS[i]];
  const t = (mph - m0) / (m1 - m0);
  return [0, 1, 2].map((j) => Math.round(a[j] + (b[j] - a[j]) * t)) as [number, number, number];
}

const HOUR = 3_600_000;
/** Now, then every three hours on the same clock as the rest of the app (1, 4, 7, 10), three days out. */
export function windTimes(now: number): string[] {
  const first = Math.ceil((now / HOUR - 2) / 3) * 3 + 2;
  const out = ['now'];
  for (let h = first - now / HOUR < 1 ? first + 3 : first; h <= now / HOUR + 72; h += 3) out.push(new Date(h * HOUR).toISOString());
  return out;
}
export const windTimeLabel = (t: string) => (t === 'now' ? 'Now' : dayTimeHST(t).replace(':00', '').replace('am', 'AM').replace('pm', 'PM'));
