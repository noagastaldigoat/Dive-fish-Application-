import { beforeEach, describe, expect, it, vi } from 'vitest';
import { conditionsHandler, historyHandler, ingestHandler } from '../lib/handlers.js';
import { clearCache } from '../lib/cache.js';
import type { FeedResult } from '../lib/types.js';
import { memoryStore } from './helpers/memoryStore.js';

const TOKEN = 'a'.repeat(64);
const src = { name: 's', url: '' };
const fakeFeeds = {
  fetchBuoy: async (id: string, now = new Date()) =>
    (id === '51213'
      ? { status: 'unavailable', data: null, source: src, fetchedAt: now.toISOString(), error: 'HTTP 404' }
      : {
          status: 'ok',
          data: {
            observedAt: '2026-11-29T21:56:00.000Z', waveHeightM: 1, dominantPeriodS: 12, meanDirectionDeg: 315,
            swell: null, windWave: null, waterTempC: 25,
          },
          source: src,
          fetchedAt: now.toISOString(),
        }) as unknown as FeedResult<never>,
  fetchTidePredictions: async (now = new Date()) => ({ status: 'ok', data: [], source: src, fetchedAt: now.toISOString() }) as unknown as FeedResult<never>,
  fetchWaterLevel: async (now = new Date()) =>
    ({ status: 'ok', data: { observedAt: '2026-11-29T21:54:00.000Z', heightFt: 1.2 }, source: src, fetchedAt: now.toISOString() }) as unknown as FeedResult<never>,
  fetchStationWind: async (id: string, now = new Date()) =>
    (id === 'P36'
      ? { status: 'unavailable', data: null, source: src, fetchedAt: now.toISOString(), error: 'HTTP 404' }
      : { status: 'ok', data: { observedAt: '2026-11-29T21:50:00.000Z', speedMph: 12, gustMph: 18, directionDeg: 70 }, source: src, fetchedAt: now.toISOString() }) as unknown as FeedResult<never>,
  fetchStreamFlow: async (_id: string, now = new Date()) =>
    ({
      status: 'ok',
      data: { latest: { time: '2026-11-29T21:45:00.000Z', cfs: 30 }, recentPeak: { time: '2026-11-29T21:45:00.000Z', cfs: 30 }, weekLow: 20 },
      source: src,
      fetchedAt: now.toISOString(),
    }) as unknown as FeedResult<never>,
};
const req = (path: string, auth?: string) =>
  new Request(`http://x${path}`, { headers: auth ? { authorization: auth } : {} });

beforeEach(() => {
  clearCache();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('/api/ingest', () => {
  it('rejects calls without the Vault token', async () => {
    const store = memoryStore(TOKEN);
    expect((await ingestHandler(req('/api/ingest'), store, fakeFeeds)).status).toBe(401);
    expect((await ingestHandler(req('/api/ingest', `Bearer ${'b'.repeat(64)}`), store, fakeFeeds)).status).toBe(401);
    expect(store.feeds.size).toBe(0);
  });

  it('returns 503 when the database is not configured', async () => {
    expect((await ingestHandler(req('/api/ingest', `Bearer ${TOKEN}`), null, fakeFeeds)).status).toBe(503);
  });

  it('fetches every feed, records failures, and stores readings', async () => {
    const store = memoryStore(TOKEN);
    const res = await ingestHandler(req('/api/ingest', `Bearer ${TOKEN}`), store, fakeFeeds);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const body = await res.json();
    expect(body.feeds['buoy:51205']).toBe('ok');
    expect(body.feeds['buoy:51213']).toBe('unavailable');
    expect(body.feeds['tides:kahului']).toBe('ok');
    expect(body.feeds['tides:TPT2799']).toBe('ok');
    expect(body.feeds['tides:1615202']).toBe('ok');
    expect(store.feeds.get('buoy:51213')).toMatchObject({ last_status: 'unavailable', last_error: 'HTTP 404' });
    expect(body.feeds['wind:PHOG']).toBe('ok');
    expect(body.feeds['wind:P36']).toBe('unavailable');
    expect(body.feeds['stream:16620000']).toBe('ok');
    // Other islands' wind and streams are fetched on demand, not every 15 min.
    expect(body.feeds['tides:1617760']).toBe('ok');
    expect(body.feeds['wind:PHTO']).toBeUndefined();
    expect(body.feeds['stream:16103000']).toBeUndefined();
    // 7 working buoys + 6 water levels + 5 working wind stations + 3 streams; tide predictions are not history.
    expect(store.rows.size).toBe(21);
  });

  it('fails closed with 503 (not 401) if the database is unreachable', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const store = memoryStore(TOKEN);
    store.fail(true);
    const res = await ingestHandler(req('/api/ingest', `Bearer ${TOKEN}`), store, fakeFeeds);
    expect(res.status).toBe(503);
    expect(store.feeds.size).toBe(0);
  });
});

describe('/api/history', () => {
  it('404s an unknown spot', async () => {
    expect((await historyHandler(req('/api/history?spot=nope'), memoryStore())).status).toBe(404);
  });
  it('503s without a database, never cached by the CDN', async () => {
    const res = await historyHandler(req('/api/history?spot=olowalu'), null);
    expect(res.status).toBe(503);
    expect(res.headers.get('cache-control')).toBe('no-store');
  });
  it('503s when the database errors', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const store = memoryStore();
    store.fail(true);
    expect((await historyHandler(req('/api/history?spot=olowalu'), store)).status).toBe(503);
  });
  it('returns 7 days with a disclaimer', async () => {
    const body = await (await historyHandler(req('/api/history?spot=olowalu'), memoryStore())).json();
    expect(body.days).toHaveLength(7);
    expect(body.disclaimer).toMatch(/not a guarantee/);
  });
});

describe('/api/conditions', () => {
  it('404s an unknown spot', async () => {
    expect((await conditionsHandler(req('/api/conditions?spot=nope'))).status).toBe(404);
  });
});

describe('/api/health', () => {
  it('reports not configured, ok, rejected key and unreachable URL', async () => {
    const { healthHandler } = await import('../lib/handlers.js');
    expect((await (await healthHandler(null)).json()).database).toBe('not configured');
    const store = memoryStore();
    // Reachable but ingest never ran: 503 so the monitor alerts.
    let res = await healthHandler(store);
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ database: 'ok', ingest: 'never ran' });
    await store.saveFeed('buoy:1', { status: 'ok', data: 1, source: { name: '', url: '' }, fetchedAt: new Date().toISOString() });
    res = await healthHandler(store);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ database: 'ok', ingest: 'ok' });
    await store.saveFeed('buoy:1', { status: 'ok', data: 1, source: { name: '', url: '' }, fetchedAt: new Date(Date.now() - 3_600_000).toISOString() });
    expect((await (await healthHandler(store)).json()).ingest).toMatch(/^stale \(last run 60 min ago\)/);
    store.lastAttemptAt = async () => { throw new Error('Supabase 401: Invalid API key'); };
    expect((await (await healthHandler(store)).json()).database).toMatch(/rejected \(HTTP 401\)/);
    store.lastAttemptAt = async () => { throw new TypeError('fetch failed'); };
    res = await healthHandler(store);
    expect(res.status).toBe(503);
    expect((await res.json()).database).toMatch(/unreachable/);
  });
});
