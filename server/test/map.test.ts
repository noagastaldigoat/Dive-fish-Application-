import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mapHandler } from '../lib/handlers.js';
import { clearCache } from '../lib/cache.js';
import { fetchSwellGrid, parseSwellGrid, swellGridUrl, type SwellGrid } from '../lib/feeds/swellGrid.js';
import type { FeedResult } from '../lib/types.js';

const CSV = `time,depth,latitude,longitude,shgt,pper,pdir
UTC,m,degrees_north,degrees_east,meters,second,degrees
2027-01-01T22:00:00Z,0.0,20.4,202.6,1.0,13.6,318.4
2027-01-01T22:00:00Z,0.0,20.4,202.62,NaN,NaN,NaN
2027-01-01T22:00:00Z,0.0,20.42,203.4,0.3,,200.2
`;
const NOW = new Date('2027-01-01T22:40:00Z'); // 12:40 PM Hawaii
const ok = (time: string): FeedResult<SwellGrid> => ({ status: 'ok', data: { time, points: [[20.4, -157.4, 3.3, 14, 318]] }, source: { name: 's', url: '' }, fetchedAt: time });
const get = (q: string, load = vi.fn(async (_a: string, t: string) => ok(t))) => mapHandler(new Request(`http://x/api/map?${q}`), load as never, NOW);

beforeEach(clearCache);

describe('swell grid', () => {
  it('reads feet, 180-degree longitude and skips land', () => {
    expect(parseSwellGrid(CSV)).toEqual({ time: '2027-01-01T22:00:00.000Z', points: [[20.4, -157.4, 3.3, 14, 318], [20.42, -156.6, 1, null, 200]] });
  });
  it('is null when every cell is land', () => {
    expect(parseSwellGrid(CSV.split('\n').filter((l) => !/1\.0|0\.3/.test(l)).join('\n'))).toBeNull();
  });
  it('asks the island’s own model for one thinned hour', () => {
    expect(decodeURI(swellGridUrl('hawaii', '2027-01-01T22:00:00.000Z'))).toContain('swan_bigi.csv?shgt[(2027-01-01T22:00:00Z)][0][0:4:last][0:4:last],pper');
  });
  it('refuses an hour the model does not have', async () => {
    vi.stubGlobal('fetch', async () => new Response(CSV));
    expect((await fetchSwellGrid('maui', '2027-01-01T22:00:00.000Z', NOW)).status).toBe('ok');
    expect((await fetchSwellGrid('maui', '2027-01-02T02:00:00.000Z', NOW)).status).toBe('unavailable');
    vi.unstubAllGlobals();
  });
});

describe('/api/map', () => {
  it('answers for the current hour with the planning hours', async () => {
    const b = await (await get('area=maui')).json();
    expect(b.swell.time).toBe('2027-01-01T22:00:00.000Z');
    expect(b.swell.points).toHaveLength(1);
    expect(b.slots.map((s: { now: boolean }) => s.now)).toEqual([true, false, false, false, false]);
  });
  it('takes a planning hour, and nothing outside them', async () => {
    expect((await (await get('area=maui&t=2027-01-02T02:00:00.000Z')).json()).swell.time).toBe('2027-01-02T02:00:00.000Z');
    for (const t of ['2026-06-01T00:00:00Z', '2027-02-01T00:00:00Z', '2027-01-02T02:10:00Z', 'soon']) expect((await get(`area=maui&t=${t}`)).status).toBe(400);
  });
  it('rejects unknown areas', async () => expect((await get('area=molokai')).status).toBe(400));
  it('says so when the model is down, and is not cached for long', async () => {
    const r = await get('area=maui', vi.fn(async () => ({ ...ok(''), status: 'unavailable', data: null })) as never);
    expect((await r.json()).swell).toMatchObject({ status: 'unavailable', time: null, points: [] });
    expect(r.headers.get('cache-control')).toContain('s-maxage=30');
  });
});
