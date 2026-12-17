/**
 * Durable store for the feed cache and observation history (Supabase).
 *
 * Talks to Supabase's REST API (PostgREST) with plain fetch, so there is no
 * extra dependency in the serverless bundle. Uses the SECRET key, which only
 * ever exists on the server (Vercel env vars). The app never sees it.
 *
 * Every call is best-effort with a short timeout: if Supabase is slow or
 * down, the API still answers from live data or its in-memory cache.
 */
import type { FeedResult } from './types.js';
import type { SnapshotRow } from './snapshot.js';

export interface FeedCacheRow {
  feed: string;
  last_good: FeedResult<unknown> | null;
  last_good_at: string | null;
  last_attempt_at: string;
  last_status: 'ok' | 'stale' | 'unavailable';
  last_error: string | null;
}

export interface ReadingRow {
  feed: string;
  observed_at: string;
  payload: unknown;
}

export interface Store {
  /** Supabase host, for the health check (not secret). */
  host?: string;
  getFeed(feed: string): Promise<FeedCacheRow | null>;
  /** Record a fetch attempt. Successful results also become last_good. */
  saveFeed(feed: string, result: FeedResult<unknown>): Promise<void>;
  /** Insert observations; duplicates (same feed + observed_at) are ignored. */
  addReadings(rows: ReadingRow[]): Promise<void>;
  readings(feeds: string[], since: Date): Promise<ReadingRow[]>;
  verifyIngestToken(token: string): Promise<boolean>;
  /** When the most recent fetch attempt for any feed happened (null if never). */
  lastAttemptAt(): Promise<string | null>;
  /** Save hourly spot snapshots; a second snapshot for the same spot and hour is ignored. */
  addSnapshots(rows: SnapshotRow[]): Promise<void>;
  /** Hour of the newest snapshot (null if none yet). */
  lastSnapshotAt(): Promise<string | null>;
}

const TIMEOUT_MS = 2500;

export function supabaseStore(url: string, key: string, fetchImpl: typeof fetch = fetch): Store {
  const base = url.replace(/\/+$/, '') + '/rest/v1';
  const headers: Record<string, string> = { apikey: key, 'content-type': 'application/json' };
  // Legacy service_role keys are JWTs and go in Authorization too. New
  // sb_secret_ keys must only be sent as apikey.
  if (key.startsWith('eyJ')) headers.authorization = `Bearer ${key}`;

  async function call(path: string, init: RequestInit = {}): Promise<Response> {
    const res = await fetchImpl(base + path, {
      ...init,
      headers: { ...headers, ...(init.headers as Record<string, string> | undefined) },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`Supabase ${res.status}: ${(await res.text()).slice(0, 200)}`);
    return res;
  }

  return {
    host: new URL(url).host,
    async getFeed(feed) {
      const res = await call(`/feed_cache?feed=eq.${encodeURIComponent(feed)}&select=*`);
      const rows = (await res.json()) as FeedCacheRow[];
      return rows[0] ?? null;
    },

    async saveFeed(feed, result) {
      const ok = result.status !== 'unavailable';
      // Upsert only touches the columns we send, so a failed attempt keeps
      // the previous last_good.
      const row: Partial<FeedCacheRow> = {
        feed,
        last_attempt_at: result.fetchedAt,
        last_status: result.status === 'cached' ? 'unavailable' : result.status,
        last_error: result.error ?? null,
      };
      if (ok) {
        row.last_good = result;
        row.last_good_at = result.fetchedAt;
      }
      await call('/feed_cache?on_conflict=feed', {
        method: 'POST',
        headers: { prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify(row),
      });
    },

    async addReadings(rows) {
      if (rows.length === 0) return;
      await call('/readings?on_conflict=feed,observed_at', {
        method: 'POST',
        headers: { prefer: 'resolution=ignore-duplicates,return=minimal' },
        body: JSON.stringify(rows),
      });
    },

    async readings(feeds, since) {
      if (feeds.length === 0) return [];
      const list = feeds.map((f) => `"${f}"`).join(',');
      const res = await call(
        `/readings?feed=in.(${encodeURIComponent(list)})&observed_at=gte.${encodeURIComponent(since.toISOString())}` +
          `&select=feed,observed_at,payload&order=observed_at.asc&limit=5000`,
      );
      return (await res.json()) as ReadingRow[];
    },

    async lastAttemptAt() {
      const res = await call('/feed_cache?select=last_attempt_at&order=last_attempt_at.desc&limit=1');
      const rows = (await res.json()) as { last_attempt_at: string }[];
      return rows[0]?.last_attempt_at ?? null;
    },

    async addSnapshots(rows) {
      if (rows.length === 0) return;
      await call('/spot_snapshots?on_conflict=spot_id,taken_at', {
        method: 'POST',
        headers: { prefer: 'resolution=ignore-duplicates,return=minimal' },
        body: JSON.stringify(rows),
      });
    },

    async lastSnapshotAt() {
      const res = await call('/spot_snapshots?select=taken_at&order=taken_at.desc&limit=1');
      const rows = (await res.json()) as { taken_at: string }[];
      return rows[0]?.taken_at ?? null;
    },

    async verifyIngestToken(token) {
      const res = await call('/rpc/verify_ingest_token', { method: 'POST', body: JSON.stringify({ token }) });
      return (await res.json()) === true;
    },
  };
}

let configured: Store | null | undefined;

/**
 * The store for this deployment, or null when Supabase isn't configured
 * (local dev, tests). Accepts the env var names the Supabase <> Vercel
 * integration syncs (new secret key first, legacy service_role as fallback).
 */
export function getStore(env: NodeJS.ProcessEnv = process.env): Store | null {
  if (configured !== undefined) return configured;
  // Pasted dashboard values often carry spaces, newlines or quotes; a stray
  // newline in a header value makes every request fail before it is sent.
  const clean = (v?: string) => v?.trim().replace(/^["']|["']$/g, '') || undefined;
  let url = clean(env.SUPABASE_URL ?? env.NEXT_PUBLIC_SUPABASE_URL);
  const key = clean(env.SUPABASE_SECRET_KEY ?? env.SUPABASE_SERVICE_ROLE_KEY);
  if (url && !/^https?:\/\//.test(url)) url = `https://${url}`;
  configured = url && key ? supabaseStore(url, key) : null;
  return configured;
}

/** Tests only. */
export function setStore(s: Store | null | undefined) {
  configured = s;
}
