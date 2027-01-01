/**
 * Wind over the whole island chain, for the Map's wind view: the National
 * Weather Service's own gridded forecast for Hawaiʻi (NDFD), about 2.5 km,
 * every 3 hours for 3 days, with gusts. Updated through the day by the
 * forecasters in Honolulu.
 *
 * It replaced the University of Hawaiʻi WRF model on Jan 1 2027: that one ran
 * about 20% too strong over open water, and blew 22 mph into Māʻalaea while the
 * station there measured calm.
 */
import type { FeedResult, Source } from '../types.js';
import { readGrib, type GribField } from '../grib2.js';
import { userAgent } from '../util.js';

const DIR = 'https://tgftp.nws.noaa.gov/SL.us008001/ST.opnl/DF.gr2/DC.ndfd/AR.hawaii/VP.001-003';
const MPS_TO_KT = 1.943844;
/** GRIB category 2 (momentum) parameter numbers. */
const FILES = { speed: ['wspd', 1], from: ['wdir', 0], gust: ['wgust', 22] } as const;
type Part = keyof typeof FILES;
const PARTS = Object.keys(FILES) as Part[];
export const SLOT_MS = 3 * 3_600_000;
const NONE = 255;

export const WIND_GRID_SOURCE: Source = {
  name: 'National Weather Service gridded forecast (NDFD)',
  url: 'https://digital.weather.gov/?zoom=7&lat=20.7&lon=-157.5&element=windspd&region=hi',
};

export interface WindGrid {
  /** ISO UTC the forecast is for. */
  time: string;
  cols: number;
  rows: number;
  /** Mercator grid: columns are even in longitude, rows even in Mercator y, south to north. */
  south: number;
  north: number;
  west: number;
  east: number;
  /**
   * Base64, one byte per cell, three blocks: speed in knots, gust in knots,
   * and the direction the wind comes from in steps of 2°. 255 = no value.
   */
  data: string;
}

/** The forecast as downloaded. Hours are unpacked only when asked for. */
export interface WindFile {
  times: string[];
  at: (time: string) => WindGrid;
}

export const windFileUrl = (p: Part) => `${DIR}/ds.${FILES[p][0]}.bin`;

export function parseWindFiles(files: Record<Part, Uint8Array>): WindFile {
  const fields = {} as Record<Part, Map<string, GribField>>;
  for (const p of PARTS) {
    const all = readGrib(files[p]);
    if (all.some((f) => f.category !== 2 || f.parameter !== FILES[p][1])) throw new Error(`NDFD ${FILES[p][0]} holds something else`);
    fields[p] = new Map(all.map((f) => [f.time, f]));
  }
  // The three files are replaced one after another, so keep only hours they share.
  const times = [...fields.speed.keys()].filter((t) => PARTS.every((p) => fields[p].has(t))).sort();
  return {
    times,
    at: (time) => {
      const [s, g, f] = (['speed', 'gust', 'from'] as const).map((p) => fields[p].get(time));
      if (!s || !g || !f) throw new Error(`NDFD has no hour ${time}`);
      const n = s.cols * s.rows;
      if (g.cols !== s.cols || f.cols !== s.cols || g.rows !== s.rows || f.rows !== s.rows) throw new Error('NDFD grids differ in size');
      const b = Buffer.alloc(n * 3, NONE);
      const [sv, gv, fv] = [s.values(), g.values(), f.values()];
      for (let i = 0; i < n; i++) {
        const [speed, from] = [sv[i], fv[i]];
        if (speed === null || from === null) continue;
        if (speed < 0 || speed > 120 || from < 0 || from > 360) throw new Error('NDFD wind is out of range');
        b[i] = Math.round(speed * MPS_TO_KT);
        b[2 * n + i] = Math.round((from % 360) / 2) % 180;
        const gust = gv[i];
        if (gust !== null && gust <= 120) b[n + i] = Math.max(b[i], Math.round(gust * MPS_TO_KT));
      }
      const { cols, rows, south, north, west, east } = s;
      return { time, cols, rows, south, north, west, east, data: b.toString('base64') };
    },
  };
}

export async function fetchWindFile(now = new Date()): Promise<FeedResult<WindFile>> {
  const base = { source: WIND_GRID_SOURCE, fetchedAt: now.toISOString() };
  try {
    const got = await Promise.all(
      PARTS.map(async (p) => {
        const res = await fetch(windFileUrl(p), { signal: AbortSignal.timeout(12_000), headers: { 'User-Agent': userAgent() } });
        if (!res.ok) throw new Error(`HTTP ${res.status} from tgftp.nws.noaa.gov`);
        return [p, new Uint8Array(await res.arrayBuffer())] as const;
      }),
    );
    const data = parseWindFiles(Object.fromEntries(got) as Record<Part, Uint8Array>);
    if (!data.times.length) throw new Error('NDFD has no hours');
    return { status: 'ok', data, ...base };
  } catch (e) {
    return { status: 'unavailable', data: null, ...base, error: (e as Error).message };
  }
}

const mercY = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
/** The nearest cell to a point: [mph, gust mph, from], for checking the map against stations. */
export function windCell(g: WindGrid, lat: number, lon: number): [number, number, number] | null {
  const r = Math.round(((mercY(lat) - mercY(g.south)) / (mercY(g.north) - mercY(g.south))) * (g.rows - 1));
  const c = Math.round(((lon - g.west) / (g.east - g.west)) * (g.cols - 1));
  if (!(r >= 0 && c >= 0 && r < g.rows && c < g.cols)) return null;
  const b = Buffer.from(g.data, 'base64');
  const n = g.rows * g.cols;
  const i = r * g.cols + c;
  const mph = (kt: number) => Math.round(kt * 1.150779);
  return b[i] === NONE ? null : [mph(b[i]), mph(b[n + i]), b[2 * n + i] * 2];
}

/** Wind partway between two forecast hours. */
export function blendWind(a: WindGrid, b: WindGrid, at: number): WindGrid {
  const [ta, tb] = [Date.parse(a.time), Date.parse(b.time)];
  if (a.cols !== b.cols || a.rows !== b.rows || at <= ta) return at <= ta ? a : b;
  const w = Math.min(1, (at - ta) / (tb - ta));
  const [x, y] = [Buffer.from(a.data, 'base64'), Buffer.from(b.data, 'base64')];
  const n = a.cols * a.rows;
  const out = Buffer.alloc(n * 3, NONE);
  for (let i = 0; i < n * 2; i++) if (x[i] !== NONE && y[i] !== NONE) out[i] = Math.round(x[i] + (y[i] - x[i]) * w);
  for (let i = 2 * n; i < 3 * n; i++) {
    if (x[i] === NONE || y[i] === NONE) continue;
    const turn = ((y[i] - x[i] + 270) % 180) - 90; // the short way round, in 2° steps
    out[i] = (Math.round(x[i] + turn * w) + 180) % 180;
  }
  return { ...a, time: new Date(at).toISOString(), data: out.toString('base64') };
}
