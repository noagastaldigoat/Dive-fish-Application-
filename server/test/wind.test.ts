import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { nextWindSlot, windHandler } from '../lib/handlers.js';
import { clearCache } from '../lib/cache.js';
import { readGrib } from '../lib/grib2.js';
import { blendWind, parseWindFiles, windCell, type WindGrid } from '../lib/feeds/windGrid.js';
import type { Store } from '../lib/store.js';

// The first hour of the real files from Jan 1 2027, 1 PM Hawaii.
const file = (n: string) => new Uint8Array(readFileSync(new URL(`./fixtures/ndfd/${n}.bin`, import.meta.url)));
const FILES = { speed: file('wspd'), from: file('wdir'), gust: file('wgust') };
const FIRST = '2027-01-02T00:00:00.000Z';
const NOW = new Date('2027-01-01T23:00:00Z');

beforeEach(clearCache);

describe('NWS gridded wind', () => {
  it('reads packed values the way ecCodes does', () => {
    const [f] = readGrib(FILES.speed);
    expect(f).toMatchObject({ category: 2, parameter: 1, time: FIRST, cols: 321, rows: 225, south: 18.072654, north: 23.087799 });
    expect(f.west).toBeCloseTo(-161.525, 3);
    expect(f.east).toBeCloseTo(-153.869, 3);
    const v = f.values();
    expect(v).toHaveLength(72225);
    // Rows alternate direction in the file; these were read with ecCodes by position.
    expect([v[0], v[224 * 321 + 320]].map((x) => x!.toFixed(1))).toEqual(['10.3', '7.1']);
  });
  it('gives the official speed, gust and direction at known points', () => {
    const g = parseWindFiles(FILES).at(FIRST);
    expect(windCell(g, 22.5, -158.222)).toEqual([21, 29, 90]); // 18 knots from the east
    expect(windCell(g, 20.4, -156.1)).toEqual([29, 37, 70]); // ʻAlenuihāhā Channel
    expect(windCell(g, 20.79, -156.514)).toEqual([5, 5, 50]); // Māʻalaea, sheltered
    expect(windCell(g, 30, -150)).toBeNull();
  });
  it('refuses a cut or swapped file', () => {
    expect(() => readGrib(FILES.speed.subarray(0, 9000))).toThrow('cut short');
    expect(() => parseWindFiles({ ...FILES, speed: FILES.gust })).toThrow('something else');
  });
});

/** One row of two cells. */
const grid = (time: string, kt: number, gust: number, from: number): WindGrid => ({ time, cols: 2, rows: 1, south: 18, north: 23, west: -161, east: -154, data: Buffer.from([kt, 255, gust, 255, from / 2, 255]).toString('base64') });
const bytes = (g: WindGrid) => [...Buffer.from(g.data, 'base64')];

describe('wind between forecast hours', () => {
  it('moves in step with the clock and turns the short way', () => {
    const b = blendWind(grid('2027-01-01T21:00:00.000Z', 10, 20, 350), grid(FIRST, 16, 23, 20), Date.parse('2027-01-01T22:00:00Z'));
    expect(bytes(b)).toEqual([12, 255, 21, 255, 0, 255]);
    expect(b.time).toBe('2027-01-01T22:00:00.000Z');
  });
});

describe('/api/wind', () => {
  const slots: Record<string, WindGrid> = { [FIRST]: grid(FIRST, 16, 23, 20), '2027-01-02T03:00:00.000Z': grid('2027-01-02T03:00:00.000Z', 8, 9, 90) };
  const load = vi.fn(async () => ({ status: 'ok' as const, data: { times: Object.keys(slots), at: (t: string) => slots[t] }, source: { name: 's', url: '' }, fetchedAt: '' }));
  const down = async () => ({ status: 'unavailable' as const, data: null, source: { name: 's', url: '' }, fetchedAt: '' });
  const kept = (g: WindGrid) => ({ getFeed: vi.fn(async () => ({ last_good: { data: g } })) }) as unknown as Store;
  const get = (q = '', store: Store | null = null, l: unknown = load) => windHandler(new Request(`http://x/api/wind${q}`), l as never, store, NOW);

  it('for now, blends the hour the ingest job kept with the coming one', async () => {
    const store = kept(grid('2027-01-01T21:00:00.000Z', 10, 20, 20));
    const b = await (await get('', store)).json();
    expect(store.getFeed).toHaveBeenCalledWith('windmap:21z');
    expect(b.grid.time).toBe('2027-01-01T23:00:00.000Z');
    expect(bytes(b.grid)[0]).toBe(14);
    expect(b.times).toEqual(Object.keys(slots));
  });
  it('without it, or with yesterday’s, uses the coming hour and says which', async () => {
    expect((await (await get()).json()).grid.time).toBe(FIRST);
    expect((await (await get('', kept(grid('2026-12-31T21:00:00.000Z', 40, 50, 20)))).json()).grid.time).toBe(FIRST);
  });
  it('answers for a forecast hour, and nothing else', async () => {
    expect((await (await get('?t=2027-01-02T03:00:00.000Z')).json()).grid.time).toBe('2027-01-02T03:00:00.000Z');
    for (const t of ['soon', '2027-01-02T01:00:00Z', '2027-01-02T03:10:00Z', '2027-02-01T00:00:00Z', '2026-12-01T00:00:00Z']) expect((await get(`?t=${t}`)).status).toBe(400);
  });
  it('is not cached for long when NWS is down', async () => {
    const r = await get('', null, down);
    expect(await r.json()).toMatchObject({ status: 'unavailable', times: [], grid: null });
    expect(r.headers.get('cache-control')).toContain('s-maxage=30');
  });
  it('the ingest job keeps the coming hour', async () => {
    expect((await nextWindSlot(load as never, NOW)).data?.time).toBe(FIRST);
    clearCache();
    expect((await nextWindSlot(down as never, NOW)).status).toBe('unavailable');
  });
});
