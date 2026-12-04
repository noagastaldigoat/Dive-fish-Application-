import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cachedFeed, clearCache } from '../lib/cache.js';
import type { FeedResult } from '../lib/types.js';
import { memoryStore } from './helpers/memoryStore.js';

const src = { name: 's', url: '' };
const ok = (data: { observedAt: string; v: number }, fetchedAt: string): FeedResult<typeof data> => ({
  status: 'ok', data, source: src, fetchedAt,
});
const down = (fetchedAt: string): FeedResult<{ observedAt: string; v: number }> => ({
  status: 'unavailable', data: null, source: src, fetchedAt, error: 'HTTP 503',
});
const observedAt = (d: { observedAt: string }) => d.observedAt;
const T0 = Date.parse('2026-11-29T20:00:00Z');
const MIN = 60_000;

beforeEach(() => {
  clearCache();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('cache with Supabase store', () => {
  it('saves a live result as last good and as a history reading', async () => {
    const store = memoryStore();
    await cachedFeed('buoy:1', 10 * MIN, async () => ok({ observedAt: '2026-11-29T19:56:00Z', v: 1 }, 'f1'), T0, { store, observedAt });
    expect(store.feeds.get('buoy:1')).toMatchObject({ last_status: 'ok', last_good_at: 'f1' });
    expect([...store.rows.values()]).toEqual([{ feed: 'buoy:1', observed_at: '2026-11-29T19:56:00Z', payload: { observedAt: '2026-11-29T19:56:00Z', v: 1 } }]);
  });

  it('serves a fresh database value without calling the source (cold start)', async () => {
    const store = memoryStore();
    await store.saveFeed('buoy:1', ok({ observedAt: 'o', v: 7 }, new Date(T0 - 2 * MIN).toISOString()));
    const load = vi.fn(async () => ok({ observedAt: 'o2', v: 8 }, 'x'));
    const r = await cachedFeed('buoy:1', 10 * MIN, load, T0, { store });
    expect(load).not.toHaveBeenCalled();
    expect(r.data!.v).toBe(7);
  });

  it('refetches when the database value is older than the TTL', async () => {
    const store = memoryStore();
    await store.saveFeed('buoy:1', ok({ observedAt: 'o', v: 7 }, new Date(T0 - 30 * MIN).toISOString()));
    const r = await cachedFeed('buoy:1', 10 * MIN, async () => ok({ observedAt: 'o2', v: 8 }, 'x'), T0, { store });
    expect(r.data!.v).toBe(8);
  });

  it('falls back to the database last good value on a new instance when the source is down', async () => {
    const store = memoryStore();
    await store.saveFeed('buoy:1', ok({ observedAt: 'old', v: 5 }, new Date(T0 - 5 * 3_600_000).toISOString()));
    const r = await cachedFeed('buoy:1', 10 * MIN, async () => down('now'), T0, { store });
    expect(r).toMatchObject({ status: 'cached', data: { v: 5, observedAt: 'old' }, error: 'HTTP 503' });
    // The failed attempt is recorded but does not erase last good.
    expect(store.feeds.get('buoy:1')).toMatchObject({ last_status: 'unavailable', last_error: 'HTTP 503' });
    expect(store.feeds.get('buoy:1')!.last_good).not.toBeNull();
  });

  it('keeps answering from live data when Supabase itself is down', async () => {
    const store = memoryStore();
    store.fail(true);
    const r = await cachedFeed('buoy:1', 10 * MIN, async () => ok({ observedAt: 'o', v: 3 }, 'x'), T0, { store, observedAt });
    expect(r).toMatchObject({ status: 'ok', data: { v: 3 } });
    expect(console.warn).toHaveBeenCalled();
  });

  it('returns unavailable when there is no copy anywhere', async () => {
    const r = await cachedFeed('buoy:9', 10 * MIN, async () => down('now'), T0, { store: memoryStore() });
    expect(r.status).toBe('unavailable');
  });

  it('does not duplicate history rows for the same observation', async () => {
    const store = memoryStore();
    const obs = { observedAt: '2026-11-29T19:56:00Z', v: 1 };
    await cachedFeed('buoy:1', 0, async () => ok(obs, 'a'), T0, { store, observedAt });
    await cachedFeed('buoy:1', 0, async () => ok(obs, 'b'), T0 + MIN, { store, observedAt });
    expect(store.rows.size).toBe(1);
  });
});

describe('concurrent requests', () => {
  it('share one upstream fetch per feed', async () => {
    clearCache();
    let calls = 0;
    const load = async () => {
      calls++;
      await new Promise((r) => setTimeout(r, 10));
      return { status: 'ok' as const, data: 1, source: { name: 's', url: '' }, fetchedAt: '' };
    };
    const results = await Promise.all(Array.from({ length: 7 }, () => cachedFeed('alerts:hawaii', 60_000, load, Date.now(), { store: null })));
    expect(calls).toBe(1);
    expect(results.every((r) => r.data === 1)).toBe(true);
  });
});
