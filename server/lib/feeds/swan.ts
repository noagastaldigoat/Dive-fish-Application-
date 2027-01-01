/**
 * PacIOOS SWAN wave models: hourly, ~6-day forecasts on 500 m grids. One each
 * for Kauaʻi, Oʻahu, Maui County (with Molokaʻi and Lānaʻi) and Hawaiʻi Island. Unlike a buoy it gives a value AT the spot,
 * including the sheltering of each bay, and it keeps working when the Maui
 * buoys are down (both were offline in Nov 2026).
 *
 * ERDDAP datasets swan_kauai, swan_oahu, swan_maui, swan_bigi, grids shaped [time][depth][latitude][longitude]:
 *   shgt  significant wave height (m)     mper  mean period (s)
 *   pper  peak period (s)                 mdir/pdir  mean/peak direction (deg, from)
 * Longitude is 0-360 (-156.63 → 203.37). Land cells are NaN.
 *
 * SWAN has no swell/wind-wave split, so the "primary" swell we show is the
 * total height with the PEAK period and direction (the dominant swell train).
 */
import type { FeedResult, Source } from '../types.js';
import { island, type IslandId } from '../islands.js';
import { distanceKm, fetchText } from '../util.js';

const ERDDAP = 'https://pae-paha.pacioos.hawaii.edu/erddap/griddap';
/** Half-width of the box we pull around a spot to find the nearest water cell (deg ≈ 1.1 km). */
const BOX = 0.01;
/** The model is re-run daily; if its first hour ahead of now is this far off, the run is missing. */
export const SWAN_MAX_GAP_HOURS = 6;
/** Cells whose waves never reach this height are enclosed basins (harbors). */
const MIN_WAVE_M = 0.05;

export function swanSource(on: IslandId = 'maui'): Source {
  const { name, url } = island(on).swan;
  return { name, url };
}

export interface SwanHour {
  time: string; // ISO UTC
  heightM: number | null;
  meanPeriodS: number | null;
  peakPeriodS: number | null;
  peakDirectionDeg: number | null;
  meanDirectionDeg: number | null;
}

export interface SwanForecast {
  /** The grid cell actually used (the nearest one with water). */
  lat: number;
  lon: number;
  distanceKm: number;
  hours: SwanHour[];
}

const toLon360 = (lon: number) => (lon < 0 ? lon + 360 : lon);
const toLon180 = (lon: number) => (lon > 180 ? lon - 360 : lon);

function num(v: string | undefined): number | null {
  if (v === undefined || v === '' || v === 'NaN') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export function swanUrl(lat: number, lon: number, now: Date, on: IslandId = 'maui'): string {
  // Start one hour back so "now" is always covered; end at the last model hour.
  const start = new Date(Math.floor(now.getTime() / 3_600_000) * 3_600_000 - 3_600_000).toISOString().replace('.000', '');
  const la = `[(${(lat - BOX).toFixed(3)}):1:(${(lat + BOX).toFixed(3)})]`;
  const x = toLon360(lon);
  const lo = `[(${(x - BOX).toFixed(3)}):1:(${(x + BOX).toFixed(3)})]`;
  const t = `[(${start}):1:(last)]`;
  const q = ['shgt', 'mper', 'pper', 'pdir', 'mdir'].map((v) => `${v}${t}[0]${la}${lo}`).join(',');
  return `${ERDDAP}/${island(on).swan.dataset}.csv?${encodeURI(q)}`;
}

/**
 * Parse ERDDAP griddap CSV (row 1 = names, row 2 = units) for a small box and
 * keep the time series of the water cell nearest the spot.
 */
export function parseSwanCsv(csv: string, spotLat: number, spotLon: number): SwanForecast | null {
  const lines = csv.trim().split(/\r?\n/);
  if (lines.length < 3) return null;
  const cols = lines[0].split(',');
  const idx = (c: string) => {
    const i = cols.indexOf(c);
    if (i === -1) throw new Error(`SWAN CSV missing column ${c}`);
    return i;
  };
  const [it, ila, ilo, ih, imp, ipp, ipd, imd] = ['time', 'latitude', 'longitude', 'shgt', 'mper', 'pper', 'pdir', 'mdir'].map(idx);

  const cells = new Map<string, { lat: number; lon: number; hours: SwanHour[]; wet: number }>();
  for (const line of lines.slice(2)) {
    const p = line.split(',');
    const lat = Number(p[ila]);
    const lon = toLon180(Number(p[ilo]));
    const key = `${lat},${lon}`;
    const cell = cells.get(key) ?? { lat, lon, hours: [], wet: 0 };
    const h: SwanHour = {
      time: new Date(p[it]).toISOString(),
      heightM: num(p[ih]),
      meanPeriodS: num(p[imp]),
      peakPeriodS: num(p[ipp]),
      peakDirectionDeg: num(p[ipd]),
      meanDirectionDeg: num(p[imd]),
    };
    if (h.heightM !== null) cell.wet++;
    cell.hours.push(h);
    cells.set(key, cell);
  }

  let best: { lat: number; lon: number; hours: SwanHour[]; d: number } | null = null;
  for (const c of cells.values()) {
    // A cell that is dry most of the time is land or a wetting/drying edge.
    if (c.wet < c.hours.length / 2) continue;
    // A cell that never sees waves is inside a harbor or behind a breakwall,
    // which is not where anyone dives or casts from.
    if (Math.max(...c.hours.map((h) => h.heightM ?? 0)) < MIN_WAVE_M) continue;
    const d = distanceKm(spotLat, spotLon, c.lat, c.lon);
    if (!best || d < best.d) best = { ...c, d };
  }
  if (!best) return null;
  best.hours.sort((a, b) => a.time.localeCompare(b.time));
  return { lat: best.lat, lon: best.lon, distanceKm: Math.round(best.d * 10) / 10, hours: best.hours };
}

/** The model hour that covers `now` (the latest one not after it). */
export function swanNow(fc: SwanForecast, now: Date): SwanHour | null {
  const t = now.getTime();
  let pick: SwanHour | null = null;
  for (const h of fc.hours) {
    const ht = Date.parse(h.time);
    if (ht <= t && h.heightM !== null) pick = h;
  }
  if (!pick) return null;
  return t - Date.parse(pick.time) <= SWAN_MAX_GAP_HOURS * 3_600_000 ? pick : null;
}

export async function fetchSwan(lat: number, lon: number, now = new Date(), on: IslandId = 'maui'): Promise<FeedResult<SwanForecast>> {
  const source = swanSource(on);
  const fetchedAt = now.toISOString();
  try {
    const fc = parseSwanCsv(await fetchText(swanUrl(lat, lon, now, on), 12_000), lat, lon);
    if (!fc) return { status: 'unavailable', data: null, source, fetchedAt, error: 'No model water cell near this spot' };
    // If the newest model run doesn't reach now, it hasn't been updated.
    return { status: swanNow(fc, now) ? 'ok' : 'stale', data: fc, source, fetchedAt };
  } catch (e) {
    return { status: 'unavailable', data: null, source, fetchedAt, error: (e as Error).message };
  }
}
