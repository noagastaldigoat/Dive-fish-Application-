/**
 * NWS (api.weather.gov) wind: measured at airport stations + hourly forecast.
 *
 *   /stations/<id>/observations/latest   measured wind, gust, direction (km/h)
 *   /points/<lat>,<lon>                  which 2.5 km forecast grid cell a spot is in
 *   /gridpoints/<office>/<x>,<y>         hourly windSpeed / windGust / windDirection
 *
 * Grid values come as ISO "start/duration" runs ("2026-11-29T21:00:00+00:00/PT3H"),
 * so one value can cover several hours; we expand them to hourly.
 *
 * Maui has only two NWS (ASOS) wind stations, both at airports. Kahului
 * (PHOG) sits in the central valley and tracks the trades that funnel through
 * to Māʻalaea and Kīhei; Kapalua (PHJH) covers West Maui. Every reading says
 * which station it is and how far it is from the spot.
 */
import type { FeedResult, Source } from '../types.js';
import { fetchText } from '../util.js';

const API = 'https://api.weather.gov';
export const KMH_TO_MPH = 0.621371;
export const KT_TO_MPH = 1.15078;
/** ASOS reports hourly (plus specials); older than this is stale. */
export const WIND_STALE_HOURS = 2;

export const WIND_STATIONS: Record<string, { name: string; lat: number; lon: number }> = {
  PHOG: { name: 'Kahului Airport', lat: 20.8986, lon: -156.4305 },
  PHJH: { name: 'Kapalua Airport', lat: 20.9629, lon: -156.6731 },
};

export function stationSource(id: string): Source {
  const s = WIND_STATIONS[id];
  return {
    name: `NWS ${id}${s ? ` · ${s.name}` : ''}`,
    url: `https://forecast.weather.gov/data/obhistory/${id}.html`,
  };
}

export function gridSource(lat: number, lon: number): Source {
  return {
    name: 'NWS Honolulu forecast',
    url: `https://forecast.weather.gov/MapClick.php?lat=${lat}&lon=${lon}`,
  };
}

export interface WindObservation {
  observedAt: string;
  speedMph: number | null;
  gustMph: number | null;
  directionDeg: number | null;
}

export interface WindHour {
  time: string; // ISO UTC, start of the hour
  speedMph: number | null;
  gustMph: number | null;
  directionDeg: number | null;
}

interface Quantity {
  value: number | null;
  unitCode?: string;
  uom?: string;
}

/** NWS mixes km/h, m/s and knots depending on product; normalise to mph. */
export function toMph(q: Quantity | undefined): number | null {
  if (!q || q.value === null || q.value === undefined) return null;
  const unit = q.unitCode ?? q.uom ?? '';
  if (unit.endsWith('km_h-1')) return q.value * KMH_TO_MPH;
  if (unit.endsWith('m_s-1')) return q.value * 2.23694;
  if (unit.endsWith('kt')) return q.value * KT_TO_MPH;
  throw new Error(`Unknown wind unit "${unit}"`);
}

const round = (n: number | null) => (n === null ? null : Math.round(n));

function parseObservationProps(p: Record<string, unknown> | undefined): WindObservation | null {
  if (!p || typeof p.timestamp !== 'string') return null;
  const speed = toMph(p.windSpeed as Quantity);
  const dir = (p.windDirection as Quantity | undefined)?.value ?? null;
  // A station that lost its wind sensor (or a special report) still posts
  // temperature etc. with windSpeed null.
  if (speed === null) return null;
  return {
    observedAt: new Date(p.timestamp).toISOString(),
    speedMph: round(speed),
    gustMph: round(toMph(p.windGust as Quantity)),
    // Calm winds come with direction 0; that isn't "from the north".
    directionDeg: speed === 0 ? null : dir,
  };
}

/** /stations/<id>/observations/latest */
export function parseLatestObservation(json: string): WindObservation | null {
  return parseObservationProps((JSON.parse(json) as { properties?: Record<string, unknown> }).properties);
}

/** /stations/<id>/observations?limit=N : the newest observation that has wind. */
export function parseObservationList(json: string): WindObservation | null {
  const feats = (JSON.parse(json) as { features?: { properties?: Record<string, unknown> }[] }).features ?? [];
  const all = feats.map((f) => parseObservationProps(f.properties)).filter((o): o is WindObservation => o !== null);
  all.sort((a, b) => b.observedAt.localeCompare(a.observedAt));
  return all[0] ?? null;
}

/** "PT1H", "PT3H", "P1DT6H" → hours. */
export function durationHours(d: string): number {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?)?$/.exec(d);
  if (!m) throw new Error(`Bad duration "${d}"`);
  return Number(m[1] ?? 0) * 24 + Number(m[2] ?? 0);
}

interface Layer {
  uom?: string;
  values?: { validTime: string; value: number | null }[];
}

function expand(layer: Layer | undefined, toValue: (v: number) => number | null): Map<string, number | null> {
  const out = new Map<string, number | null>();
  for (const { validTime, value } of layer?.values ?? []) {
    const [start, dur] = validTime.split('/');
    const t0 = Date.parse(start);
    const hours = Math.max(1, durationHours(dur));
    for (let h = 0; h < hours; h++) {
      out.set(new Date(t0 + h * 3_600_000).toISOString(), value === null ? null : toValue(value));
    }
  }
  return out;
}

export interface WindForecast {
  updatedAt: string | null;
  hours: WindHour[];
}

export function parseGridWind(json: string): WindForecast {
  const p = (JSON.parse(json) as { properties?: Record<string, unknown> }).properties;
  if (!p) throw new Error('NWS grid response has no properties');
  const speedLayer = p.windSpeed as Layer | undefined;
  const gustLayer = p.windGust as Layer | undefined;
  const speed = expand(speedLayer, (v) => round(toMph({ value: v, uom: speedLayer?.uom })));
  const gust = expand(gustLayer, (v) => round(toMph({ value: v, uom: gustLayer?.uom })));
  const dir = expand(p.windDirection as Layer | undefined, (v) => v);
  const hours = [...speed.keys()].sort().map((time) => ({
    time,
    speedMph: speed.get(time) ?? null,
    gustMph: gust.get(time) ?? null,
    directionDeg: dir.get(time) ?? null,
  }));
  return { updatedAt: typeof p.updateTime === 'string' ? new Date(p.updateTime).toISOString() : null, hours };
}

export function parsePoint(json: string): { forecastGridData: string } {
  const p = (JSON.parse(json) as { properties?: { forecastGridData?: string } }).properties;
  if (!p?.forecastGridData) throw new Error('NWS points response has no forecastGridData');
  return { forecastGridData: p.forecastGridData };
}

const geoJson = { accept: 'application/geo+json' };

export async function fetchStationWind(id: string, now = new Date()): Promise<FeedResult<WindObservation>> {
  const source = stationSource(id);
  const fetchedAt = now.toISOString();
  try {
    // "latest" can be a special report without wind; the recent list
    // always has the hourly reports.
    const obs = parseObservationList(await fetchText(`${API}/stations/${id}/observations?limit=12`, 8000, geoJson));
    if (!obs) return { status: 'unavailable', data: null, source, fetchedAt, error: 'Station has no wind reading' };
    const age = (now.getTime() - Date.parse(obs.observedAt)) / 3_600_000;
    return { status: age > WIND_STALE_HOURS ? 'stale' : 'ok', data: obs, source, fetchedAt };
  } catch (e) {
    return { status: 'unavailable', data: null, source, fetchedAt, error: (e as Error).message };
  }
}

/** Two calls: /points (which grid cell) then the grid itself. Cache the result. */
export async function fetchWindForecast(lat: number, lon: number, now = new Date()): Promise<FeedResult<WindForecast>> {
  const source = gridSource(lat, lon);
  const fetchedAt = now.toISOString();
  try {
    const point = parsePoint(await fetchText(`${API}/points/${lat.toFixed(4)},${lon.toFixed(4)}`, 6000, geoJson));
    const fc = parseGridWind(await fetchText(point.forecastGridData, 8000, geoJson));
    if (!fc.hours.length) return { status: 'unavailable', data: null, source, fetchedAt, error: 'Forecast has no wind' };
    return { status: 'ok', data: fc, source, fetchedAt };
  } catch (e) {
    return { status: 'unavailable', data: null, source, fetchedAt, error: (e as Error).message };
  }
}
