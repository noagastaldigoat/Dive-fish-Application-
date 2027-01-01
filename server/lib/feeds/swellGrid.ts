/**
 * Swell across a whole stretch of water, for the arrows on the Map page: one
 * hour of a PacIOOS SWAN grid, thinned to a point every 2 km or so.
 *
 * Same models and same variables as feeds/swan.ts (height, PEAK period and
 * direction), so an arrow beside a spot agrees with the spot's own page.
 */
import type { FeedResult } from '../types.js';
import { ISLANDS, type IslandId } from '../islands.js';
import { swanSource } from './swan.js';
import { M_TO_FT, fetchText } from '../util.js';

const ERDDAP = 'https://pae-paha.pacioos.hawaii.edu/erddap/griddap';
/** Every 4th cell of a 0.005° grid: 0.02°. */
export const GRID_STRIDE = 4;
/** The server answers with its nearest hour; further off than this is not the hour asked for. */
const MAX_GAP_MS = 90 * 60_000;

/** One area per model grid. Maui's also covers Molokaʻi and Lānaʻi. */
export const SWELL_AREAS = ['kauai', 'oahu', 'maui', 'hawaii'] as const satisfies readonly IslandId[];
export type SwellArea = (typeof SWELL_AREAS)[number];

export interface SwellGrid {
  time: string; // ISO UTC
  /** [lat, lon, height ft, peak period s, direction it comes from in degrees]. Water only. */
  points: [number, number, number, number | null, number][];
}

export function swellGridUrl(area: SwellArea, time: string): string {
  const { dataset } = ISLANDS.find((i) => i.id === area)!.swan;
  const at = `[(${time.replace('.000', '')})][0][0:${GRID_STRIDE}:last][0:${GRID_STRIDE}:last]`;
  return `${ERDDAP}/${dataset}.csv?${encodeURI(['shgt', 'pper', 'pdir'].map((v) => v + at).join(','))}`;
}

export function parseSwellGrid(csv: string): SwellGrid | null {
  const lines = csv.trim().split(/\r?\n/);
  const cols = lines[0].split(',');
  const [it, ila, ilo, ih, ip, id] = ['time', 'latitude', 'longitude', 'shgt', 'pper', 'pdir'].map((c) => {
    const i = cols.indexOf(c);
    if (i === -1) throw new Error(`SWAN CSV missing column ${c}`);
    return i;
  });
  const points: SwellGrid['points'] = [];
  let time: string | null = null;
  const n = (v: string | undefined) => (v === undefined || v === '' ? NaN : Number(v));
  for (const line of lines.slice(2)) {
    const p = line.split(',');
    time ??= new Date(p[it]).toISOString();
    const [h, period, dir, lon] = [n(p[ih]), n(p[ip]), n(p[id]), Number(p[ilo])];
    if (!Number.isFinite(h) || !Number.isFinite(dir)) continue; // land
    points.push([
      Math.round(Number(p[ila]) * 1000) / 1000,
      Math.round((lon > 180 ? lon - 360 : lon) * 1000) / 1000,
      Math.round(h * M_TO_FT * 10) / 10,
      Number.isFinite(period) ? Math.round(period) : null,
      Math.round(dir),
    ]);
  }
  return time && points.length ? { time, points } : null;
}

export async function fetchSwellGrid(area: SwellArea, time: string, now = new Date()): Promise<FeedResult<SwellGrid>> {
  const base = { source: swanSource(area), fetchedAt: now.toISOString() };
  try {
    const grid = parseSwellGrid(await fetchText(swellGridUrl(area, time), 15_000));
    if (!grid) throw new Error('No water in the model grid');
    if (Math.abs(Date.parse(grid.time) - Date.parse(time)) > MAX_GAP_MS) throw new Error(`Model has no hour near ${time}`);
    return { status: 'ok', data: grid, ...base };
  } catch (e) {
    return { status: 'unavailable', data: null, ...base, error: (e as Error).message };
  }
}
