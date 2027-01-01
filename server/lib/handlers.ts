/**
 * Request handlers shared by the Vercel functions (api/*.ts) and the local
 * dev server (dev-server.ts). Plain Web Request/Response, no framework.
 */
import { SPOTS, getSpot } from './spots.js';
import { ISLANDS } from './islands.js';
import type { Spot, SpotConditions, FeedResult } from './types.js';
import { DISCLAIMER, buildConditions, feedKey, liveFeeds, type Feeds } from './conditions.js';
import { fixtureFeeds } from './fixtureFeeds.js';
import { getStore, type Store } from './store.js';
import { historyFeeds, summarizeHistory } from './history.js';
import { cachedFeed } from './cache.js';
import { BUOYS, fetchBuoy } from './feeds/ndbc.js';
import { fetchSurf } from './feeds/surf.js';
import { LEVEL_STATIONS, TIDE_STATIONS, fetchTidePredictions, fetchWaterLevel } from './feeds/tides.js';
import { WIND_STATIONS, fetchStationWind } from './feeds/nws.js';
import { fetchStreamFlow } from './feeds/usgs.js';
import { fetchAlerts } from './feeds/alerts.js';
import { SWELL_AREAS, fetchSwellGrid } from './feeds/swellGrid.js';
import { SLOT_MS, blendWind, fetchWindFile, type WindGrid } from './feeds/windGrid.js';
import { slotTimes } from './outlook.js';
import { buildSnapshot, type SnapshotRow } from './snapshot.js';

/** Predictions cover the next 48 h and never change, so a few fetches a day are plenty. */
const TIDE_TTL = 3 * 3_600_000;
/** Gauges kept in the 7-day history (the original Maui set). */
const MAUI_GAUGES = ['16620000', '16604500', '16614000'];

const headers = {
  'content-type': 'application/json; charset=utf-8',
  'access-control-allow-origin': '*',
  // Let Vercel's CDN absorb repeat requests for a couple of minutes.
  'cache-control': 'public, s-maxage=120, stale-while-revalidate=600',
};

function feeds(): Feeds {
  return process.env.DATA_MODE === 'fixtures' ? fixtureFeeds : liveFeeds;
}

export function spotsHandler(): Response {
  return new Response(JSON.stringify({ islands: ISLANDS.map(({ id, name }) => ({ id, name })), spots: SPOTS }), { headers });
}

export async function conditionsHandler(req: Request): Promise<Response> {
  const id = new URL(req.url).searchParams.get('spot') ?? '';
  const spot = getSpot(id);
  if (!spot) return new Response(JSON.stringify({ error: `Unknown spot "${id}"` }), { status: 404, headers });
  const body = await buildConditions(spot, new Date(), feeds());
  return new Response(JSON.stringify(body), { headers });
}

const json = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { ...headers, ...extra } });
const noStore = { 'cache-control': 'no-store' };

const HOUR = 3_600_000;
/** The model is re-run once a day, so an hour's picture rarely changes. */
const SWELL_GRID_TTL = HOUR;

/**
 * GET /api/map?area=maui&t=2027-01-02T02:00:00.000Z
 * Swell over the water around an island, now (no `t`) or at a planning hour.
 */
export async function mapHandler(req: Request, load: typeof fetchSwellGrid = fetchSwellGrid, now = new Date()): Promise<Response> {
  const q = new URL(req.url).searchParams;
  const area = SWELL_AREAS.find((a) => a === q.get('area'));
  if (!area) return json({ error: 'Unknown area' }, 400);
  const slots = slotTimes(now);
  const t = q.get('t');
  // Only hours the app offers, so nobody can use this to walk the model archive.
  // A page left open may still ask for one that has just passed.
  const at = t === null ? Math.floor(now.getTime() / HOUR) * HOUR : Date.parse(t);
  if (!Number.isFinite(at) || at % HOUR !== 0 || at < now.getTime() - 6 * HOUR || at > Date.parse(slots[slots.length - 1]))
    return json({ error: 'Time is out of range' }, 400);
  const time = new Date(at).toISOString();
  // Memory and CDN only: a database row per hour and area would pile up.
  const r = await cachedFeed(`swellgrid:${area}:${time}`, SWELL_GRID_TTL, () => load(area, time, now), now.getTime(), { store: null });
  return json(
    { area, slots: [{ time: now.toISOString(), now: true }, ...slots.map((s) => ({ time: s, now: false }))], swell: { status: r.status, source: r.source, time: r.data?.time ?? null, points: r.data?.points ?? [] } },
    200,
    { 'cache-control': r.data ? 'public, s-maxage=600, stale-while-revalidate=600' : 'public, s-maxage=30' },
  );
}

const WIND_FILE_TTL = 20 * 60_000;
/** One database row per clock hour of the day, so old hours are written over. */
const windSlotKey = (ms: number) => `windmap:${new Date(ms).toISOString().slice(11, 13)}z`;
const windFile = (load: typeof fetchWindFile, now: Date) => cachedFeed('windfile', WIND_FILE_TTL, () => load(now), now.getTime(), { store: null });

/**
 * NWS drops each forecast hour once it has passed, so by 2:10 PM the file
 * starts at 5 PM. The ingest job keeps the coming hour, which is then the
 * earlier side of "now" for the next three hours.
 */
export async function nextWindSlot(load: typeof fetchWindFile, now: Date): Promise<FeedResult<WindGrid>> {
  const r = await windFile(load, now);
  const time = r.data?.times.find((t) => Date.parse(t) >= now.getTime());
  const base = { source: r.source, fetchedAt: now.toISOString() };
  return time ? { status: 'ok', data: r.data!.at(time), ...base } : { status: 'unavailable', data: null, ...base, error: r.error ?? 'No coming hour' };
}

/**
 * GET /api/wind                             ->  wind over the islands now
 * GET /api/wind?t=2027-01-02T03:00:00.000Z  ->  at one of the forecast hours in `times`
 */
export async function windHandler(req: Request, load: typeof fetchWindFile = fetchWindFile, store: Store | null = getStore(), now = new Date()): Promise<Response> {
  const t = new URL(req.url).searchParams.get('t');
  const nowMs = now.getTime();
  const at = t === null ? nowMs : Date.parse(t);
  if (!Number.isFinite(at) || (t !== null && at % HOUR !== 0) || at < nowMs - SLOT_MS || at > nowMs + 80 * HOUR) return json({ error: 'Time is out of range' }, 400);
  const r = await windFile(load, now);
  const times = (r.data?.times ?? []).filter((x) => Date.parse(x) > nowMs);
  let grid: WindGrid | null = null;
  if (t !== null) {
    const time = new Date(at).toISOString();
    if (r.data && !r.data.times.includes(time)) return json({ error: 'No forecast for that hour' }, 400);
    grid = r.data?.at(time) ?? null;
  } else if (times.length) {
    const next = r.data!.at(times[0]);
    const before = Math.floor(nowMs / SLOT_MS) * SLOT_MS;
    const inFile = r.data!.times.find((x) => Date.parse(x) === before);
    const kept = inFile ? r.data!.at(inFile) : ((await store?.getFeed(windSlotKey(before)).catch(() => null))?.last_good?.data as WindGrid | undefined);
    grid = kept && Date.parse(kept.time) === before ? blendWind(kept, next, nowMs) : next;
  }
  return json({ status: grid ? r.status : 'unavailable', source: r.source, times, grid }, 200, {
    'cache-control': grid ? 'public, s-maxage=600, stale-while-revalidate=300' : 'public, s-maxage=30',
  });
}

// GET /api/history?spot=olowalu  ->  last 7 Hawaii days for that spot
export async function historyHandler(req: Request, store: Store | null = getStore()): Promise<Response> {
  const id = new URL(req.url).searchParams.get('spot') ?? '';
  const spot = getSpot(id);
  if (!spot) return json({ error: `Unknown spot "${id}"` }, 404);
  if (!store) return json({ error: 'History is not available: the database is not configured.' }, 503, noStore);
  const now = new Date();
  const since = new Date(now.getTime() - 8 * 86_400_000);
  try {
    const rows = await store.readings(historyFeeds(spot), since);
    return json({
      spot,
      generatedAt: now.toISOString(),
      days: summarizeHistory(spot, rows, now, 7),
      disclaimer: DISCLAIMER,
    });
  } catch (e) {
    console.error('[history]', (e as Error).message);
    return json({ error: 'History is temporarily unavailable.' }, 503, noStore);
  }
}

interface IngestFeeds {
  fetchBuoy: typeof fetchBuoy;
  fetchTidePredictions: typeof fetchTidePredictions;
  fetchWaterLevel: typeof fetchWaterLevel;
  fetchStationWind: typeof fetchStationWind;
  fetchStreamFlow: typeof fetchStreamFlow;
  fetchAlerts?: typeof fetchAlerts;
  fetchSurf?: typeof fetchSurf;
  fetchWindFile?: typeof fetchWindFile;
}

/**
 * Scheduled jobs (ingest, snapshot) carry the Vault token as a Bearer.
 * Returns an error response, or null when the caller may proceed.
 */
async function checkToken(req: Request, store: Store, what: string): Promise<Response | null> {
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (token.length < 32) return json({ error: 'Unauthorized' }, 401, noStore);
  let ok: boolean;
  try {
    ok = await store.verifyIngestToken(token);
  } catch (e) {
    // Fail closed, but say it's the database, not the token (see /api/health).
    console.error(`[${what}] token check failed:`, (e as Error).message);
    return json({ error: 'Database unreachable; see /api/health' }, 503, noStore);
  }
  return ok ? null : json({ error: 'Unauthorized' }, 401, noStore);
}

/**
 * GET /api/ingest  (called every 15 min by pg_cron in Supabase)
 * Fetches every feed and stores it. Requires the Vault token as a Bearer.
 */
export async function ingestHandler(
  req: Request,
  store: Store | null = getStore(),
  feeds: IngestFeeds = { fetchBuoy, fetchTidePredictions, fetchWaterLevel, fetchStationWind, fetchStreamFlow, fetchAlerts, fetchSurf, fetchWindFile },
): Promise<Response> {
  if (!store) return json({ error: 'Database not configured' }, 503, noStore);
  const denied = await checkToken(req, store, 'ingest');
  if (denied) return denied;

  const now = new Date();
  const t = now.getTime();
  const observed = (d: { observedAt: string }) => d.observedAt;
  const windSlotJob = (load: typeof fetchWindFile): [string, Promise<{ status: string }>] => {
    const key = windSlotKey(Math.ceil(t / SLOT_MS) * SLOT_MS);
    return [key, cachedFeed(key, 0, () => nextWindSlot(load, now), t, { store })];
  };
  // TTL 0: always fetch live, but still fall back and persist like normal.
  const jobs: [string, Promise<{ status: string }>][] = [
    ...Object.keys(BUOYS).map(
      (id) => [feedKey.buoy(id), cachedFeed(feedKey.buoy(id), 0, () => feeds.fetchBuoy(id, now), t, { store, observedAt: observed })] as [string, Promise<{ status: string }>],
    ),
    ...Object.keys(TIDE_STATIONS).map(
      (id) => [feedKey.tides(id), cachedFeed(feedKey.tides(id), TIDE_TTL, () => feeds.fetchTidePredictions(now, id), t, { store })] as [string, Promise<{ status: string }>],
    ),
    ...Object.keys(LEVEL_STATIONS).map(
      (id) => [feedKey.level(id), cachedFeed(feedKey.level(id), 0, () => feeds.fetchWaterLevel(now, id), t, { store, observedAt: observed })] as [string, Promise<{ status: string }>],
    ),
    // Wind and streams: Maui only. The other islands' are fetched when someone
    // opens a spot there and cached; polling all ~70 every 15 min would
    // multiply the load on NWS/USGS and fill the free database.
    ...Object.keys(WIND_STATIONS).filter((id) => WIND_STATIONS[id].island === 'maui').map(
      (id) => [feedKey.wind(id), cachedFeed(feedKey.wind(id), 0, () => feeds.fetchStationWind(id, now), t, { store, observedAt: observed })] as [string, Promise<{ status: string }>],
    ),
    ...MAUI_GAUGES.map(
      (id) =>
        [
          feedKey.stream(id),
          cachedFeed(feedKey.stream(id), 0, () => feeds.fetchStreamFlow(id, now), t, { store, observedAt: (d) => d.latest.time }),
        ] as [string, Promise<{ status: string }>],
    ),
    // Statewide alert list: keeps the last good copy warm for NWS outages.
    ...(feeds.fetchAlerts
      ? [[feedKey.alerts, cachedFeed(feedKey.alerts, 0, () => feeds.fetchAlerts!(now), t, { store })] as [string, Promise<{ status: string }>]]
      : []),
    ...(feeds.fetchSurf
      ? [[feedKey.surf, cachedFeed(feedKey.surf, 0, () => feeds.fetchSurf!(now), t, { store })] as [string, Promise<{ status: string }>]]
      : []),
    ...(feeds.fetchWindFile ? [windSlotJob(feeds.fetchWindFile)] : []),
    // SWAN and the NWS forecast are per-spot forecasts, fetched on demand and cached for an hour.
  ];
  const results = await Promise.all(jobs.map(async ([k, p]) => [k, (await p).status] as const));
  return json({ ranAt: now.toISOString(), feeds: Object.fromEntries(results) }, 200, noStore);
}

/** Spots built at once by the snapshot job: enough to finish fast, gentle on SWAN and NWS. */
const SNAPSHOT_CONCURRENCY = 4;

/**
 * GET /api/snapshot  (called hourly by pg_cron in Supabase, Vault token)
 * Builds every spot's conditions exactly as the app would show them now and
 * saves them with their inputs, for backtesting. Spots that fail are listed
 * and skipped; the rest are still saved.
 */
export async function snapshotHandler(
  req: Request,
  store: Store | null = getStore(),
  build: (spot: Spot, now: Date) => Promise<SpotConditions> = (spot, now) => buildConditions(spot, now, feeds()),
  now = new Date(),
): Promise<Response> {
  if (!store) return json({ error: 'Database not configured' }, 503, noStore);
  const denied = await checkToken(req, store, 'snapshot');
  if (denied) return denied;

  // ?island=oahu limits the run to one island, so each fits the time limit.
  const only = new URL(req.url).searchParams.get('island');
  if (only !== null && !ISLANDS.some((i) => i.id === only)) return json({ error: 'Unknown island' }, 400, noStore);

  const rows: SnapshotRow[] = [];
  const failed: string[] = [];
  const queue = SPOTS.filter((s) => only === null || s.island === only);
  await Promise.all(
    Array.from({ length: SNAPSHOT_CONCURRENCY }, async () => {
      for (let spot = queue.shift(); spot; spot = queue.shift()) {
        try {
          rows.push(buildSnapshot(await build(spot, now)));
        } catch (e) {
          console.error(`[snapshot] ${spot.id}:`, (e as Error).message);
          failed.push(spot.id);
        }
      }
    }),
  );
  try {
    await store.addSnapshots(rows);
  } catch (e) {
    console.error('[snapshot] save failed:', (e as Error).message);
    return json({ error: 'Could not save snapshots', spots: rows.length }, 503, noStore);
  }
  return json({ ranAt: now.toISOString(), saved: rows.length, failed }, failed.length && !rows.length ? 503 : 200, noStore);
}

/**
 * GET /api/health  ->  is the database reachable from this deployment?
 * Says which part is wrong without revealing any secret.
 */
export async function healthHandler(store: Store | null = getStore()): Promise<Response> {
  if (!store) return json({ database: 'not configured', hint: 'Set SUPABASE_URL and SUPABASE_SECRET_KEY in Vercel, then redeploy.' }, 503, noStore);
  try {
    const last = await store.lastAttemptAt();
    const ageMin = last ? Math.round((Date.now() - Date.parse(last)) / 60_000) : null;
    // Ingest runs every 15 min; two missed runs means the scheduler or the
    // ingest endpoint is broken even though the database is reachable.
    const ingest = ageMin === null ? 'never ran' : ageMin > 35 ? `stale (last run ${ageMin} min ago)` : 'ok';
    // Informational only: the hourly backtest snapshot never fails the health check.
    const snapAt = await store.lastSnapshotAt().catch(() => null);
    const snapMin = snapAt ? Math.round((Date.now() - Date.parse(snapAt)) / 60_000) : null;
    const snapshot = snapMin === null ? 'none yet' : snapMin > 130 ? `stale (last ${snapMin} min ago)` : 'ok';
    return json(
      { database: 'ok', host: store.host, ingest, lastIngestAt: last, snapshot, lastSnapshotAt: snapAt },
      ingest === 'ok' ? 200 : 503,
      noStore,
    );
  } catch (e) {
    const msg = (e as Error).message;
    const m = /^Supabase (\d{3})/.exec(msg);
    const database = m
      ? m[1] === '401' || m[1] === '403'
        ? `rejected (HTTP ${m[1]}): check SUPABASE_SECRET_KEY`
        : `error (HTTP ${m[1]})`
      : 'unreachable: check SUPABASE_URL';
    return json({ database, host: store.host }, 503, noStore);
  }
}
