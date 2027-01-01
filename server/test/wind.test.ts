import { beforeEach, describe, expect, it, vi } from 'vitest';
import { windHandler, windPointHandler } from '../lib/handlers.js';
import { clearCache } from '../lib/cache.js';
import { fetchWindGrid, parseWindGrid, windGridUrl } from '../lib/feeds/windGrid.js';

const CSV = `time,latitude,longitude,Uwind,Vwind
UTC,degrees_north,degrees_east,meters second-1,meters second-1
2027-01-01T22:00:00Z,20,-157,-8,-2
2027-01-01T22:00:00Z,20,-156.9,NaN,NaN
2027-01-01T22:00:00Z,20.1,-157,-4,0
2027-01-01T22:00:00Z,20.1,-156.9,0,3
`;
const NOW = new Date('2027-01-01T22:40:00Z');
const base = { source: { name: 's', url: '' }, fetchedAt: NOW.toISOString() };
const grid = (q: string, load = vi.fn(async (_g: string, t: string) => ({ status: 'ok', data: { time: t }, ...base }))) => windHandler(new Request(`http://x/api/wind?${q}`), load as never, NOW);

beforeEach(clearCache);

describe('wind grid', () => {
  it('reads tenths of a mph, south to north, with gaps kept', () => {
    const g = parseWindGrid(CSV)!;
    expect(g).toMatchObject({ time: '2027-01-01T22:00:00.000Z', lat0: 20, lon0: -157, rows: 2, cols: 2, u: [-179, null, -89, 0], v: [-45, null, 0, 67] });
    expect(g.dLat).toBeCloseTo(0.1);
    expect(g.dLon).toBeCloseTo(0.1);
  });
  it('is null when the model has nothing', () => expect(parseWindGrid(CSV.replace(/,-?\d+,-?\d+$/gm, ',NaN,NaN'))).toBeNull());
  it('asks for one hour over the islands', () => {
    expect(decodeURI(windGridUrl('mo', '2027-01-01T22:00:00.000Z'))).toContain('wrf_mo.csv?Uwind[(2027-01-01T22:00:00Z)][(20.25):1:(21.85)][(-159.05):1:(-155.7)],Vwind[');
  });
  it('refuses an hour the model does not have', async () => {
    vi.stubGlobal('fetch', async () => new Response(CSV));
    expect((await fetchWindGrid('hi', '2027-01-01T22:00:00.000Z', NOW)).status).toBe('ok');
    expect((await fetchWindGrid('hi', '2027-01-02T02:00:00.000Z', NOW)).status).toBe('unavailable');
    vi.unstubAllGlobals();
  });
});

describe('/api/wind', () => {
  it('answers for this hour, or one within three days', async () => {
    expect((await (await grid('grid=hi')).json()).grid.time).toBe('2027-01-01T22:00:00.000Z');
    expect((await grid('grid=mo&t=2027-01-04T20:00:00.000Z')).status).toBe(200);
  });
  it('rejects other grids and hours', async () => {
    for (const q of ['grid=oa', 'grid=toString', '', 'grid=hi&t=soon', 'grid=hi&t=2027-01-02T02:10:00Z', 'grid=hi&t=2027-01-09T02:00:00Z', 'grid=hi&t=2026-12-01T02:00:00Z']) expect((await grid(q)).status).toBe(400);
  });
  it('is not cached for long when the model is down', async () => {
    const r = await grid('grid=hi', vi.fn(async () => ({ status: 'unavailable', data: null, ...base })) as never);
    expect((await r.json()).grid).toBeNull();
    expect(r.headers.get('cache-control')).toContain('s-maxage=30');
  });
});

describe('/api/wind-point', () => {
  const hour = (time: string) => ({ time, speedMph: 12, gustMph: 20, directionDeg: 70 });
  const load = vi.fn(async () => ({ status: 'ok', data: { updatedAt: '', hours: ['2027-01-01T20:00:00Z', '2027-01-01T22:00:00Z', '2027-01-07T00:00:00Z'].map(hour) }, ...base }));
  const point = (q: string) => windPointHandler(new Request(`http://x/api/wind-point?${q}`), load as never, NOW);
  it('shares one request between nearby taps and keeps the hours on show', async () => {
    const b = await (await point('lat=20.91&lon=-156.69')).json();
    await point('lat=20.89&lon=-156.71');
    expect(load).toHaveBeenCalledTimes(1);
    expect(load.mock.calls[0].slice(0, 2)).toEqual([20.9, -156.7]);
    expect(b.hours).toEqual([hour('2027-01-01T22:00:00Z')]);
  });
  it('only answers around Hawaiʻi', async () => {
    for (const q of ['lat=40&lon=-120', 'lat=20.9', 'lat=x&lon=y', '']) expect((await point(q)).status).toBe(400);
  });
});
