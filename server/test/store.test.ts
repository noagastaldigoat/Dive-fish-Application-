import { describe, expect, it } from 'vitest';
import { getStore, setStore, supabaseStore } from '../lib/store.js';

function recorder(responses: unknown[] = []) {
  const calls: { url: string; init: RequestInit }[] = [];
  const f = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const body = responses.shift();
    return new Response(body === undefined ? '' : JSON.stringify(body), { status: 200 });
  }) as unknown as typeof fetch;
  return { calls, f };
}

describe('Supabase REST store', () => {
  it('sends a new sb_secret key only as apikey', async () => {
    const { calls, f } = recorder([[]]);
    await supabaseStore('https://p.supabase.co/', 'sb_secret_abc', f).getFeed('buoy:51205');
    const h = calls[0].init.headers as Record<string, string>;
    expect(calls[0].url).toBe('https://p.supabase.co/rest/v1/feed_cache?feed=eq.buoy%3A51205&select=*');
    expect(h.apikey).toBe('sb_secret_abc');
    expect(h.authorization).toBeUndefined();
  });

  it('also sends a legacy service_role JWT as Bearer', async () => {
    const { calls, f } = recorder([[]]);
    await supabaseStore('https://p.supabase.co', 'eyJhbGciOi.x.y', f).getFeed('k');
    expect((calls[0].init.headers as Record<string, string>).authorization).toBe('Bearer eyJhbGciOi.x.y');
  });

  it('upserts feed_cache and keeps last_good off failed attempts', async () => {
    const { calls, f } = recorder();
    const s = supabaseStore('https://p.supabase.co', 'k', f);
    await s.saveFeed('buoy:1', { status: 'unavailable', data: null, source: { name: '', url: '' }, fetchedAt: 't', error: 'down' });
    expect(calls[0].url).toContain('/feed_cache?on_conflict=feed');
    expect((calls[0].init.headers as Record<string, string>).prefer).toContain('merge-duplicates');
    const body = JSON.parse(String(calls[0].init.body));
    expect(body).toEqual({ feed: 'buoy:1', last_attempt_at: 't', last_status: 'unavailable', last_error: 'down' });
  });

  it('inserts readings idempotently', async () => {
    const { calls, f } = recorder();
    await supabaseStore('https://p.supabase.co', 'k', f).addReadings([{ feed: 'buoy:1', observed_at: 't', payload: {} }]);
    expect(calls[0].url).toContain('on_conflict=feed,observed_at');
    expect((calls[0].init.headers as Record<string, string>).prefer).toContain('ignore-duplicates');
  });

  it('throws on HTTP errors so callers can fall back', async () => {
    const f = (async () => new Response('nope', { status: 500 })) as unknown as typeof fetch;
    await expect(supabaseStore('https://p.supabase.co', 'k', f).getFeed('x')).rejects.toThrow('Supabase 500');
  });

  it('is off unless both URL and secret key are set', () => {
    setStore(undefined);
    expect(getStore({ SUPABASE_URL: 'https://p.supabase.co' })).toBeNull();
    setStore(undefined);
    expect(getStore({ SUPABASE_URL: 'https://p.supabase.co', SUPABASE_SECRET_KEY: 'sb_secret_x' })).not.toBeNull();
    setStore(undefined);
  });
});

describe('env var hygiene', () => {
  it('trims pasted whitespace, newlines and quotes, and adds https://', async () => {
    setStore(undefined);
    const s = getStore({ SUPABASE_URL: ' wcidjntfrwkgcfydgozy.supabase.co\n', SUPABASE_SECRET_KEY: '"sb_secret_abc"\n' });
    expect(s!.host).toBe('wcidjntfrwkgcfydgozy.supabase.co');
    setStore(undefined);
  });
});
