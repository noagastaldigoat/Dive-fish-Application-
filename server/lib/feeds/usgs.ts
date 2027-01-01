/**
 * USGS stream gauges (new Water Data OGC API; the legacy WaterServices API is
 * being retired Nov 2026 - early 2027, so we don't use it).
 *
 *   collections/continuous/items  15-min discharge (parameter 00060, ft³/s)
 *
 * Brown water after rain is the biggest clarity killer at Maui reefs near
 * stream mouths. We don't need absolute flow, only "is this stream running
 * well above its normal base flow right now, or in the last two days?", so we
 * compare the recent peak with the lowest flow of the past week.
 */
import type { FeedResult, Source } from '../types.js';
import { fetchText } from '../util.js';

const API = 'https://api.waterdata.usgs.gov/ogcapi/v0/collections/continuous/items';

export const STREAM_GAUGES: Record<string, { name: string }> = {
  '16620000': { name: 'Honokōhau Stream, West Maui' },
  '16604500': { name: 'ʻĪao Stream at Kepaniwai Park' },
  '16614000': { name: 'Waiheʻe River' },
  // Kauaʻi
  '16108000': { name: 'Wainiha River' },
  '16103000': { name: 'Hanalei River' },
  '16097500': { name: 'Halaulani Stream near Kīlauea' },
  '16071500': { name: 'Left Branch ʻŌpaekaʻa Stream' },
  '16060000': { name: 'South Fork Wailua River' },
  '16031000': { name: 'Waimea River, Kauaʻi' },
  // Oʻahu
  '16247100': { name: 'Mānoa-Pālolo Canal' },
  '16238000': { name: 'Makiki Stream' },
  '16211800': { name: 'Kaupuni Stream near Waiʻanae' },
  '16211600': { name: 'Mākaha Stream' },
  '16210500': { name: 'Kaukonahua Stream at Waialua' },
  '16330000': { name: 'Kamananui Stream at Waimea' },
  '16296500': { name: 'Kahana Stream' },
  '16254000': { name: 'Makawao Stream near Kailua' },
  '16249000': { name: 'Waimānalo Stream' },
  // Molokaʻi
  '16400000': { name: 'Hālawa Stream, Molokaʻi' },
  '16414200': { name: 'Kaunakakai Gulch' },
  // Hawaiʻi Island
  '16759600': { name: 'Waiʻaha Stream at Hōlualoa' },
  '16770500': { name: 'Pāʻauʻau Gulch at Pāhala' },
  '16704000': { name: 'Wailuku River at Piʻihonua, Hilo' },
  '16717700': { name: 'Hakalau Stream' },
};

/** Gauges post every 15 min, but upload hourly or slower. */
export const STREAM_STALE_HOURS = 6;
/** How far back a flood still counts: runoff plumes linger 1-3 days. */
export const RUNOFF_LOOKBACK_HOURS = 48;
/** Peak ÷ weekly low. First guesses, to be calibrated against Hui O Ka Wai Ola turbidity samples. */
export const RUNOFF_ELEVATED_RATIO = 3;
export const RUNOFF_HIGH_RATIO = 10;

export function gaugeSource(id: string): Source {
  const g = STREAM_GAUGES[id];
  return {
    name: `USGS ${id}${g ? ` · ${g.name}` : ''}`,
    url: `https://waterdata.usgs.gov/monitoring-location/USGS-${id}/`,
  };
}

export interface FlowPoint {
  time: string;
  cfs: number;
}

export interface StreamFlow {
  latest: FlowPoint;
  /** Highest flow in the last RUNOFF_LOOKBACK_HOURS. */
  recentPeak: FlowPoint;
  /** Lowest flow of the week: a stand-in for base flow. */
  weekLow: number;
}

export type RunoffLevel = 'normal' | 'elevated' | 'high';

export function runoffLevel(f: StreamFlow): { level: RunoffLevel; ratio: number } {
  // Some streams go dry; treat anything under 0.5 cfs as 0.5 so ratios stay finite.
  const ratio = f.recentPeak.cfs / Math.max(0.5, f.weekLow);
  const level = ratio >= RUNOFF_HIGH_RATIO ? 'high' : ratio >= RUNOFF_ELEVATED_RATIO ? 'elevated' : 'normal';
  return { level, ratio: Math.round(ratio * 10) / 10 };
}

interface Feature {
  properties?: { time?: string; value?: string | number | null };
}

export function parseFlow(json: string, now: Date): StreamFlow | null {
  const body = JSON.parse(json) as { features?: Feature[] };
  const pts: FlowPoint[] = [];
  for (const f of body.features ?? []) {
    const t = f.properties?.time;
    const v = f.properties?.value;
    const n = v === null || v === undefined || v === '' ? NaN : Number(v);
    if (t && Number.isFinite(n) && n >= 0) pts.push({ time: new Date(t).toISOString(), cfs: n });
  }
  if (!pts.length) return null;
  pts.sort((a, b) => a.time.localeCompare(b.time));
  const since = new Date(now.getTime() - RUNOFF_LOOKBACK_HOURS * 3_600_000).toISOString();
  const recent = pts.filter((p) => p.time >= since);
  const latest = pts[pts.length - 1];
  const recentPeak = (recent.length ? recent : [latest]).reduce((a, b) => (b.cfs > a.cfs ? b : a));
  return { latest, recentPeak, weekLow: Math.min(...pts.map((p) => p.cfs)) };
}

export function flowUrl(id: string, now: Date): string {
  const end = now.toISOString().replace(/\.\d+Z$/, 'Z');
  const start = new Date(now.getTime() - 7 * 86_400_000).toISOString().replace(/\.\d+Z$/, 'Z');
  return (
    `${API}?f=json&monitoring_location_id=USGS-${id}&parameter_code=00060` +
    `&time=${start}/${end}&limit=2000`
  );
}

/** USGS gives keyed clients a higher rate limit; key is free (api.waterdata.usgs.gov/signup). */
export function usgsHeaders(key = process.env.USGS_API_KEY?.trim()): Record<string, string> {
  return key ? { accept: 'application/geo+json', 'X-Api-Key': key } : { accept: 'application/geo+json' };
}

export async function fetchStreamFlow(id: string, now = new Date()): Promise<FeedResult<StreamFlow>> {
  const source = gaugeSource(id);
  const fetchedAt = now.toISOString();
  try {
    const flow = parseFlow(await fetchText(flowUrl(id, now), 10_000, usgsHeaders()), now);
    if (!flow) return { status: 'unavailable', data: null, source, fetchedAt, error: 'No discharge readings this week' };
    const age = (now.getTime() - Date.parse(flow.latest.time)) / 3_600_000;
    return { status: age > STREAM_STALE_HOURS ? 'stale' : 'ok', data: flow, source, fetchedAt };
  } catch (e) {
    return { status: 'unavailable', data: null, source, fetchedAt, error: (e as Error).message };
  }
}
