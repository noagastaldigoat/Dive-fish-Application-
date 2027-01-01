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
 * Maui has one NWS airport station left on the API (PHOG Kahului; Kapalua
 * PHJH returns nothing). We prefer the nearest coastal station that is
 * reporting and fall back to PHOG. Every reading says which station it is and
 * how far it is from the spot.
 */
import type { FeedResult, Source } from '../types.js';
import type { IslandId } from '../islands.js';
import { fetchText } from '../util.js';

const API = 'https://api.weather.gov';
export const KMH_TO_MPH = 0.621371;
export const KT_TO_MPH = 1.15078;
/** Stations report hourly or faster, but api.weather.gov can lag ~1 h. */
export const WIND_STALE_HOURS = 3;

export interface WindStation {
  name: string;
  island: IslandId;
  lat: number;
  lon: number;
  /** Airport (ASOS/AWOS): the last resort on its island, whatever the distance. */
  airport?: boolean;
}

/**
 * Stations run by agencies, universities and utilities that api.weather.gov
 * also serves. Hobby stations and ridge-top ones are left out on purpose.
 */
export const WIND_STATIONS: Record<string, WindStation> = {
  // Maui
  PHOG: { name: 'Kahului Airport', island: 'maui', lat: 20.8925, lon: -156.43694, airport: true },
  '055HI': { name: 'Olowalu (Hawaii Mesonet)', island: 'maui', lat: 20.8208, lon: -156.6152 },
  '059HI': { name: 'Honolua (Hawaii Mesonet)', island: 'maui', lat: 21.0012, lon: -156.6227 },
  KPDH1: { name: 'Keālia Pond NWR', island: 'maui', lat: 20.79492, lon: -156.4668 },
  P36: { name: 'Māʻalaea Bay', island: 'maui', lat: 20.7903, lon: -156.5139 },
  KLIH1: { name: 'Kahului Harbor', island: 'maui', lat: 20.895, lon: -156.47667 },
  // Kauaʻi
  PHLI: { name: 'Līhuʻe Airport', island: 'kauai', lat: 21.9839, lon: -159.3411, airport: true },
  PHBK: { name: 'Barking Sands', island: 'kauai', lat: 22.0364, lon: -159.7864, airport: true },
  '024HI': { name: 'Limahuli (Hawaii Mesonet)', island: 'kauai', lat: 22.2198, lon: -159.5752 },
  '014HI': { name: 'Waipā (Hawaii Mesonet)', island: 'kauai', lat: 22.2026, lon: -159.5188 },
  HLIH1: { name: 'Hanalei NWR', island: 'kauai', lat: 22.2042, lon: -159.4744 },
  '065HI': { name: 'Keālia (Hawaii Mesonet)', island: 'kauai', lat: 22.128, lon: -159.3364 },
  NWWH1: { name: 'Nāwiliwili Harbor', island: 'kauai', lat: 21.9544, lon: -159.3561 },
  '044HI': { name: 'Lāwaʻi (Hawaii Mesonet)', island: 'kauai', lat: 21.9053, lon: -159.5104 },
  PAKH1: { name: 'Port Allen', island: 'kauai', lat: 21.8961, lon: -159.6028 },
  // Oʻahu
  PHNL: { name: 'Honolulu Airport', island: 'oahu', lat: 21.3275, lon: -157.9431, airport: true },
  PHJR: { name: 'Kalaeloa Airport', island: 'oahu', lat: 21.3083, lon: -158.0681, airport: true },
  PHNG: { name: 'Kāneʻohe Marine Base', island: 'oahu', lat: 21.4539, lon: -157.7656, airport: true },
  '071HE': { name: 'Kalanianaʻole Hwy, Hanauma (Hawaiian Electric)', island: 'oahu', lat: 21.2748, lon: -157.6996 },
  '065HE': { name: 'Makapuʻu (Hawaiian Electric)', island: 'oahu', lat: 21.2963, lon: -157.668 },
  '082HI': { name: 'Diamond Head side (Hawaii Mesonet)', island: 'oahu', lat: 21.2722, lon: -157.7999 },
  OOUH1: { name: 'Honolulu Harbor', island: 'oahu', lat: 21.3067, lon: -157.867 },
  '127HE': { name: 'Nānākuli (Hawaiian Electric)', island: 'oahu', lat: 21.3832, lon: -158.1317 },
  '017HE': { name: 'Waiʻanae (Hawaiian Electric)', island: 'oahu', lat: 21.4524, lon: -158.1886 },
  '020HE': { name: 'Mākaha (Hawaiian Electric)', island: 'oahu', lat: 21.4742, lon: -158.2048 },
  DLGH1: { name: 'Dillingham Airfield', island: 'oahu', lat: 21.5719, lon: -158.1986 },
  '121HE': { name: 'Waialua (Hawaiian Electric)', island: 'oahu', lat: 21.5687, lon: -158.1286 },
  '080HI': { name: 'Lāʻie (Hawaii Mesonet)', island: 'oahu', lat: 21.6457, lon: -157.9307 },
  MOKH1: { name: 'Mokuoloʻe, Kāneʻohe Bay', island: 'oahu', lat: 21.4331, lon: -157.79 },
  BELH1: { name: 'Bellows, Waimānalo', island: 'oahu', lat: 21.3667, lon: -157.7167 },
  // Molokaʻi
  PHMK: { name: 'Molokaʻi Airport', island: 'molokai', lat: 21.15, lon: -157.1, airport: true },
  '030HI': { name: 'Keōpukaloa (Hawaii Mesonet)', island: 'molokai', lat: 21.1453, lon: -156.7295 },
  '031HI': { name: 'Honoulimaloʻo (Hawaii Mesonet)', island: 'molokai', lat: 21.1314, lon: -156.7586 },
  '101HE': { name: 'Kaunakakai (Hawaiian Electric)', island: 'molokai', lat: 21.0839, lon: -157.0097 },
  '104HE': { name: 'Kaluakoʻi (Hawaiian Electric)', island: 'molokai', lat: 21.1867, lon: -157.2392 },
  // Lānaʻi
  PHNY: { name: 'Lānaʻi Airport', island: 'lanai', lat: 20.7856, lon: -156.9514, airport: true },
  '122HE': { name: 'Kaumālapaʻu Hwy (Hawaiian Electric)', island: 'lanai', lat: 20.8096, lon: -156.9281 },
  // Hawaiʻi Island
  PHKO: { name: 'Kona Airport', island: 'hawaii', lat: 19.7408, lon: -156.0506, airport: true },
  PHTO: { name: 'Hilo Airport', island: 'hawaii', lat: 19.7222, lon: -155.0558, airport: true },
  '118HE': { name: 'North Kohala (Hawaiian Electric)', island: 'hawaii', lat: 20.194, lon: -155.8826 },
  KWHH1: { name: 'Kawaihae Harbor', island: 'hawaii', lat: 20.0366, lon: -155.8294 },
  '058HE': { name: 'Puakō (Hawaiian Electric)', island: 'hawaii', lat: 19.9776, lon: -155.8268 },
  KHOH1: { name: 'Kaloko-Honokōhau', island: 'hawaii', lat: 19.6728, lon: -156.0203 },
  '042HE': { name: 'Kailua-Kona (Hawaiian Electric)', island: 'hawaii', lat: 19.6285, lon: -155.9725 },
  '109HE': { name: 'Kainaliu (Hawaiian Electric)', island: 'hawaii', lat: 19.512, lon: -155.9265 },
  PHRH1: { name: 'Puʻuhonua o Hōnaunau', island: 'hawaii', lat: 19.4219, lon: -155.9074 },
  SOPH1: { name: 'South Point', island: 'hawaii', lat: 18.9928, lon: -155.6683 },
  '018HI': { name: 'Kaiholena (Hawaii Mesonet)', island: 'hawaii', lat: 19.1689, lon: -155.5704 },
  '047HI': { name: 'Pāhoa (Hawaii Mesonet)', island: 'hawaii', lat: 19.5012, lon: -154.9437 },
  ILOH1: { name: 'Hilo Harbor', island: 'hawaii', lat: 19.7303, lon: -155.0558 },
  '006HI': { name: 'Laupāhoehoe (Hawaii Mesonet)', island: 'hawaii', lat: 19.964, lon: -155.25 },
};

/** Past this distance a station says little about wind at the spot; skip it. */
export const WIND_STATION_MAX_KM = 25;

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

/**
 * api.weather.gov now and then answers 5xx for a grid that works a moment
 * later (14 of 67 spots had no wind forecast in the 2027-01-01 backtest, all
 * fine ten minutes before). Try those once more; a timeout is not retried,
 * so a slow NWS can't double the wait.
 */
async function fetchNws(url: string, timeoutMs: number): Promise<string> {
  try {
    return await fetchText(url, timeoutMs, geoJson);
  } catch (e) {
    if (!/^HTTP 5\d\d/.test((e as Error).message)) throw e;
    await new Promise((r) => setTimeout(r, 500));
    return fetchText(url, timeoutMs, geoJson);
  }
}

/** Two calls: /points (which grid cell) then the grid itself. Cache the result. */
export async function fetchWindForecast(lat: number, lon: number, now = new Date()): Promise<FeedResult<WindForecast>> {
  const source = gridSource(lat, lon);
  const fetchedAt = now.toISOString();
  try {
    const point = parsePoint(await fetchNws(`${API}/points/${lat.toFixed(4)},${lon.toFixed(4)}`, 6000));
    const fc = parseGridWind(await fetchNws(point.forecastGridData, 8000));
    if (!fc.hours.length) return { status: 'unavailable', data: null, source, fetchedAt, error: 'Forecast has no wind' };
    return { status: 'ok', data: fc, source, fetchedAt };
  } catch (e) {
    return { status: 'unavailable', data: null, source, fetchedAt, error: (e as Error).message };
  }
}
