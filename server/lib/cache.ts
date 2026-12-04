/**
 * Read-through feed cache with outage fallback, in two layers:
 *
 *   1. Memory (per serverless instance): don't refetch within the TTL.
 *   2. Supabase (shared, durable, optional): the latest result per feed and
 *      every observation for the 7-day history.
 *
 * Lookup order for a feed:
 *   memory fresh → Supabase fresh → live fetch (then saved to both)
 *   live fetch failed → memory last good → Supabase last good → unavailable
 *
 * A value served because the live fetch failed is marked status "cached",
 * keeps its original observedAt, and carries the error, so the app can show
 * it as old data instead of pretending it's current.
 *
 * Supabase errors never break a response: they are logged and skipped.
 */
import type { FeedResult } from './types.js';
import { getStore, type FeedCacheRow, type Store } from './store.js';

interface Entry {
  result: FeedResult<unknown>;
  storedAt: number;
}

const fresh = new Map<string, Entry>();
/** Fetches in progress, so concurrent requests for one feed share a single call. */
const inflight = new Map<string, Promise<FeedResult<unknown>>>();
const lastGood = new Map<string, FeedResult<unknown>>();

export interface CacheOptions<T> {
  /** Defaults to the configured Supabase store (or none). */
  store?: Store | null;
  /** The observation time of a result, if it should go into the history. */
  observedAt?: (data: T) => string | null;
}

function warn(what: string, e: unknown) {
  console.warn(`[store] ${what} failed: ${(e as Error).message}`);
}

export async function cachedFeed<T>(
  key: string,
  ttlMs: number,
  load: () => Promise<FeedResult<T>>,
  now = Date.now(),
  opts: CacheOptions<T> = {},
): Promise<FeedResult<T>> {
  // Seven spots are often built at once and share statewide feeds (alerts,
  // tides, backup buoys): one upstream request instead of seven. TTL 0
  // callers (ingest) always fetch their own.
  if (ttlMs > 0) {
    const pending = inflight.get(key);
    if (pending) return pending as Promise<FeedResult<T>>;
    const p = readThrough(key, ttlMs, load, now, opts).finally(() => inflight.delete(key));
    inflight.set(key, p as Promise<FeedResult<unknown>>);
    return p;
  }
  return readThrough(key, ttlMs, load, now, opts);
}

async function readThrough<T>(
  key: string,
  ttlMs: number,
  load: () => Promise<FeedResult<T>>,
  now: number,
  opts: CacheOptions<T>,
): Promise<FeedResult<T>> {
  const hit = fresh.get(key);
  if (hit && now - hit.storedAt < ttlMs) return hit.result as FeedResult<T>;

  const store = opts.store === undefined ? getStore() : opts.store;
  let row: FeedCacheRow | null = null;
  if (store) {
    row = await store.getFeed(key).catch((e) => (warn(`read ${key}`, e), null));
    const goodAt = row?.last_good_at ? Date.parse(row.last_good_at) : NaN;
    if (row?.last_good && now - goodAt < ttlMs) {
      const result = row.last_good as FeedResult<T>;
      fresh.set(key, { result, storedAt: goodAt });
      lastGood.set(key, result);
      return result;
    }
  }

  const result = await load();
  if (store) await persist(store, key, result, opts.observedAt);

  if (result.status === 'unavailable') {
    const prev = (lastGood.get(key) ?? row?.last_good ?? null) as FeedResult<T> | null;
    if (prev) return { ...prev, status: 'cached', error: result.error };
    return result;
  }
  fresh.set(key, { result, storedAt: now });
  lastGood.set(key, result);
  return result;
}

async function persist<T>(store: Store, key: string, result: FeedResult<T>, observedAt?: (d: T) => string | null) {
  const writes: Promise<void>[] = [store.saveFeed(key, result as FeedResult<unknown>)];
  const at = result.data && observedAt ? observedAt(result.data) : null;
  if (at) writes.push(store.addReadings([{ feed: key, observed_at: at, payload: result.data }]));
  const done = await Promise.allSettled(writes);
  for (const d of done) if (d.status === 'rejected') warn(`write ${key}`, d.reason);
}

export function clearCache() {
  inflight.clear();
  fresh.clear();
  lastGood.clear();
}
