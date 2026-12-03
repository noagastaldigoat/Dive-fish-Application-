import type { FeedCacheRow, ReadingRow, Store } from '../../lib/store.js';

/** In-memory Store with the same semantics as the Supabase tables. */
export function memoryStore(token = 'x'.repeat(64)) {
  const feeds = new Map<string, FeedCacheRow>();
  const rows = new Map<string, ReadingRow>();
  let failing = false;
  const guard = () => {
    if (failing) throw new Error('Supabase 503: down');
  };
  const store: Store & { feeds: typeof feeds; rows: typeof rows; fail(v: boolean): void } = {
    feeds,
    rows,
    fail: (v) => (failing = v),
    async getFeed(feed) {
      guard();
      return feeds.get(feed) ?? null;
    },
    async saveFeed(feed, result) {
      guard();
      const prev = feeds.get(feed);
      const ok = result.status !== 'unavailable';
      feeds.set(feed, {
        feed,
        last_good: ok ? result : (prev?.last_good ?? null),
        last_good_at: ok ? result.fetchedAt : (prev?.last_good_at ?? null),
        last_attempt_at: result.fetchedAt,
        last_status: result.status === 'cached' ? 'unavailable' : result.status,
        last_error: result.error ?? null,
      });
    },
    async addReadings(list) {
      guard();
      for (const r of list) {
        const k = `${r.feed}|${r.observed_at}`;
        if (!rows.has(k)) rows.set(k, r);
      }
    },
    async readings(list, since) {
      guard();
      return [...rows.values()]
        .filter((r) => list.includes(r.feed) && r.observed_at >= since.toISOString())
        .sort((a, b) => a.observed_at.localeCompare(b.observed_at));
    },
    async lastAttemptAt() {
      guard();
      const all = [...feeds.values()].map((f) => f.last_attempt_at).sort();
      return all.at(-1) ?? null;
    },
    async verifyIngestToken(t) {
      guard();
      return t === token;
    },
  };
  return store;
}
