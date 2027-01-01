/**
 * NOAA CO-OPS tides: predictions at the station nearest each spot, and the
 * measured level at the nearest gauge on the same island. Maui's only gauge is
 * Kahului Harbor (1615680); Molokaʻi and Lānaʻi have none.
 *
 *   predictions (interval=hilo)  forecast high/low times and heights
 *   water_level (date=latest)    measured level, updated every 6 min
 *
 * All requests use time_zone=gmt so times are unambiguous; the app converts
 * to Hawaii time for display. Heights are feet above MLLW.
 */
import type { FeedResult, Source, TideEvent } from '../types.js';
import type { IslandId } from '../islands.js';
import { distanceKm, fetchText, noaaGmtToIso } from '../util.js';

export const KAHULUI = '1615680';

/**
 * NOAA tide PREDICTION stations. Some measure the water too (LEVEL_STATIONS);
 * the others are "subordinate" stations: NOAA's own time and height offsets
 * from a reference gauge. Checked against the CO-OPS metadata API on
 * 2026-12-08: highs at Lahaina and Mākena come 1 h 15 min to 1 h 20 min after
 * Kahului's, so using Kahului everywhere put West and South Maui tide times
 * more than an hour early.
 */
export const TIDE_STATIONS: Record<string, { name: string }> = {
  [KAHULUI]: { name: 'Kahului Harbor' },
  TPT2799: { name: 'Lahaina' },
  '1615202': { name: 'Mākena' },
  TPT2797: { name: 'Kīhei, Māʻalaea Bay' },
  // Kauaʻi
  '1611683': { name: 'Hanalei Bay' },
  '1611443': { name: 'Hanamāʻulu Bay' },
  '1611400': { name: 'Nāwiliwili Harbor' },
  '1611347': { name: 'Port Allen, Hanapēpē Bay' },
  '1611401': { name: 'Waimea Bay, Kauaʻi' },
  // Oʻahu
  '1612301': { name: 'Hanauma Bay' },
  '1612340': { name: 'Honolulu Harbor' },
  '1612482': { name: 'Waiʻanae' },
  '1612668': { name: 'Haleʻiwa, Waialua Bay' },
  TPT2777: { name: 'Waikāne, Kāneʻohe Bay' },
  '1612376': { name: 'Waimānalo' },
  // Molokaʻi and Lānaʻi
  '1613155': { name: 'Pūkoʻo Harbor' },
  '1613077': { name: 'Kamalō Harbor' },
  '1613198': { name: 'Kaunakakai' },
  '1613226': { name: 'Kolo' },
  '1614465': { name: 'Kaumālapaʻu, Lānaʻi' },
  // Hawaiʻi Island
  '1617277': { name: 'Māhukona' },
  '1617433': { name: 'Kawaihae' },
  '1617846': { name: 'Kailua-Kona' },
  '1618021': { name: 'Nāpōʻopoʻo, Kealakekua Bay' },
  '1618578': { name: 'Honuʻapo' },
  '1617760': { name: 'Hilo' },
};

/** Gauges that measure the water level, one or more per island. */
export const LEVEL_STATIONS: Record<string, { name: string; island: IslandId; lat: number; lon: number }> = {
  [KAHULUI]: { name: 'Kahului', island: 'maui', lat: 20.8949, lon: -156.469 },
  '1611400': { name: 'Nāwiliwili', island: 'kauai', lat: 21.9544, lon: -159.3561 },
  '1612340': { name: 'Honolulu', island: 'oahu', lat: 21.3033, lon: -157.8645 },
  '1612480': { name: 'Mokuoloʻe', island: 'oahu', lat: 21.4331, lon: -157.79 },
  '1617433': { name: 'Kawaihae', island: 'hawaii', lat: 20.0366, lon: -155.8294 },
  '1617760': { name: 'Hilo', island: 'hawaii', lat: 19.7303, lon: -155.0556 },
};

/** Nearest gauge on the spot's own island, or null where the island has none. */
export function levelStationFor(spot: { island: IslandId; lat: number; lon: number }): string | null {
  const ids = Object.entries(LEVEL_STATIONS)
    .filter(([, s]) => s.island === spot.island)
    .map(([id, s]) => ({ id, km: distanceKm(spot.lat, spot.lon, s.lat, s.lon) }))
    .sort((a, b) => a.km - b.km);
  return ids[0]?.id ?? null;
}

export function levelSource(station = KAHULUI): Source {
  return {
    name: `NOAA CO-OPS · ${LEVEL_STATIONS[station]?.name ?? station} water level (${station})`,
    url: `https://tidesandcurrents.noaa.gov/stationhome.html?id=${station}`,
  };
}
const API = 'https://api.tidesandcurrents.noaa.gov/api/prod/datagetter';
/** Water level posts every 6 min; an hour without one is stale. */
export const TIDE_STALE_HOURS = 1;

export function tideSource(station = KAHULUI): Source {
  return {
    name: `NOAA CO-OPS · ${TIDE_STATIONS[station]?.name ?? station} (${station})`,
    url:
      station === KAHULUI
        ? `https://tidesandcurrents.noaa.gov/stationhome.html?id=${station}`
        : `https://tidesandcurrents.noaa.gov/noaatidepredictions.html?id=${station}`,
  };
}

export function parseHiLo(json: string): TideEvent[] {
  const body = JSON.parse(json) as { predictions?: { t: string; v: string; type: 'H' | 'L' }[]; error?: { message: string } };
  if (body.error) throw new Error(body.error.message);
  return (body.predictions ?? []).map((p) => ({
    time: noaaGmtToIso(p.t),
    heightFt: Number(p.v),
    type: p.type === 'H' ? 'high' : 'low',
  }));
}

export interface WaterLevel {
  observedAt: string;
  heightFt: number;
}

export function parseLatestLevel(json: string): WaterLevel | null {
  const body = JSON.parse(json) as { data?: { t: string; v: string }[]; error?: { message: string } };
  if (body.error) throw new Error(body.error.message);
  const d = body.data?.[0];
  if (!d || d.v === '') return null;
  return { observedAt: noaaGmtToIso(d.t), heightFt: Number(d.v) };
}

function ymd(d: Date) {
  return d.toISOString().slice(0, 10).replace(/-/g, '');
}

export async function fetchTidePredictions(now = new Date(), station = KAHULUI): Promise<FeedResult<TideEvent[]>> {
  const source = tideSource(station);
  const begin = new Date(now.getTime() - 24 * 3_600_000);
  const end = new Date(now.getTime() + 48 * 3_600_000);
  const url =
    `${API}?station=${station}&product=predictions&datum=MLLW&units=english&time_zone=gmt` +
    `&interval=hilo&format=json&application=maui_conditions&begin_date=${ymd(begin)}&end_date=${ymd(end)}`;
  try {
    return { status: 'ok', data: parseHiLo(await fetchText(url)), source, fetchedAt: now.toISOString() };
  } catch (e) {
    return { status: 'unavailable', data: null, source, fetchedAt: now.toISOString(), error: (e as Error).message };
  }
}

export async function fetchWaterLevel(now = new Date(), station = KAHULUI): Promise<FeedResult<WaterLevel>> {
  const source = levelSource(station);
  const url =
    `${API}?station=${station}&product=water_level&datum=MLLW&units=english&time_zone=gmt` +
    `&format=json&application=maui_conditions&date=latest`;
  try {
    const level = parseLatestLevel(await fetchText(url));
    if (!level) return { status: 'unavailable', data: null, source, fetchedAt: now.toISOString(), error: 'No latest reading' };
    const age = (now.getTime() - new Date(level.observedAt).getTime()) / 3_600_000;
    return { status: age > TIDE_STALE_HOURS ? 'stale' : 'ok', data: level, source, fetchedAt: now.toISOString() };
  } catch (e) {
    return { status: 'unavailable', data: null, source, fetchedAt: now.toISOString(), error: (e as Error).message };
  }
}
