/**
 * Wind over the whole island chain, for the Map's wind view: one hour of the
 * University of Hawaiʻi WRF model, served by PacIOOS. Re-run daily, hourly,
 * about 7 days ahead.
 *
 *   hi  wrf_hi  every island, about 6 km
 *   mo  wrf_mo  Maui County to Oʻahu, about 2 km: shows the calm behind each island
 *
 * Uwind and Vwind are m/s at 10 m, blowing toward east and north. The model
 * has no gusts; those come from the NWS forecast (see windPointHandler).
 */
import type { FeedResult, Source } from '../types.js';
import { fetchText } from '../util.js';

const ERDDAP = 'https://pae-paha.pacioos.hawaii.edu/erddap/griddap';
const MPS_TO_MPH = 2.236936;
const MAX_GAP_MS = 90 * 60_000;

export const WIND_GRIDS = {
  hi: { dataset: 'wrf_hi', box: { south: 17, north: 24.2, west: -162.5, east: -153 } },
  mo: { dataset: 'wrf_mo', box: { south: 20.25, north: 21.85, west: -159.05, east: -155.7 } },
} as const;
export type WindGridId = keyof typeof WIND_GRIDS;
/** Where the wind view has data, and so where a point can be asked for. */
export const WIND_BOX = WIND_GRIDS.hi.box;

export const WIND_GRID_SOURCE: Source = {
  name: 'University of Hawaiʻi WRF wind model (PacIOOS)',
  url: 'https://www.pacioos.hawaii.edu/weather/model-wind-hawaii/',
};

export interface WindGrid {
  time: string; // ISO UTC
  /** South-west corner and spacing in degrees. Rows run south to north, columns west to east. */
  lat0: number;
  lon0: number;
  dLat: number;
  dLon: number;
  rows: number;
  cols: number;
  /** Tenths of a mph toward east (u) and north (v); null where the model has none. */
  u: (number | null)[];
  v: (number | null)[];
}

export function windGridUrl(id: WindGridId, time: string): string {
  const { dataset, box: b } = WIND_GRIDS[id];
  const at = `[(${time.replace('.000', '')})][(${b.south}):1:(${b.north})][(${b.west}):1:(${b.east})]`;
  return `${ERDDAP}/${dataset}.csv?${encodeURI(['Uwind', 'Vwind'].map((v) => v + at).join(','))}`;
}

export function parseWindGrid(csv: string): WindGrid | null {
  const lines = csv.trim().split(/\r?\n/);
  const cols = lines[0].split(',');
  const [it, ila, ilo, iu, iv] = ['time', 'latitude', 'longitude', 'Uwind', 'Vwind'].map((c) => {
    const i = cols.indexOf(c);
    if (i === -1) throw new Error(`WRF CSV missing column ${c}`);
    return i;
  });
  const cells = lines.slice(2).map((l) => l.split(','));
  if (!cells.length) return null;
  const axis = (i: number) => [...new Set(cells.map((c) => Number(c[i])))].sort((a, b) => a - b);
  const [lats, lons] = [axis(ila), axis(ilo)];
  if (lats.length < 2 || lons.length < 2) return null;
  const row = new Map(lats.map((v, i) => [v, i]));
  const col = new Map(lons.map((v, i) => [v, i]));
  const u: (number | null)[] = Array(lats.length * lons.length).fill(null);
  const v = [...u];
  const mph = (s: string) => Math.round(Number(s) * MPS_TO_MPH * 10);
  let wind = false;
  for (const c of cells) {
    const [a, b] = [mph(c[iu]), mph(c[iv])];
    if (c[iu] === '' || c[iv] === '' || !Number.isFinite(a) || !Number.isFinite(b)) continue;
    const i = row.get(Number(c[ila]))! * lons.length + col.get(Number(c[ilo]))!;
    [u[i], v[i]] = [a, b];
    wind = true;
  }
  if (!wind) return null;
  const step = (a: number[]) => (a[a.length - 1] - a[0]) / (a.length - 1);
  const lon0 = lons[0] > 180 ? lons[0] - 360 : lons[0];
  return { time: new Date(cells[0][it]).toISOString(), lat0: lats[0], lon0, dLat: step(lats), dLon: step(lons), rows: lats.length, cols: lons.length, u, v };
}

export async function fetchWindGrid(id: WindGridId, time: string, now = new Date()): Promise<FeedResult<WindGrid>> {
  const base = { source: WIND_GRID_SOURCE, fetchedAt: now.toISOString() };
  try {
    const grid = parseWindGrid(await fetchText(windGridUrl(id, time), 20_000));
    if (!grid) throw new Error('No wind in the model grid');
    if (Math.abs(Date.parse(grid.time) - Date.parse(time)) > MAX_GAP_MS) throw new Error(`Model has no hour near ${time}`);
    return { status: 'ok', data: grid, ...base };
  } catch (e) {
    return { status: 'unavailable', data: null, ...base, error: (e as Error).message };
  }
}
