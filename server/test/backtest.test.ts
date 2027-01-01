import { beforeEach, describe, expect, it, vi } from 'vitest';
import { correctWalkForward, missedBig, pairUp, persistence, score, type Pair } from '../lib/backtest.js';
import { clearCache } from '../lib/cache.js';
import { buildConditions } from '../lib/conditions.js';
import { fetchWindForecast } from '../lib/feeds/nws.js';
import { fixtureFeeds } from '../lib/fixtureFeeds.js';
import { snapshotHandler } from '../lib/handlers.js';
import { checkSpot } from '../lib/releaseCheck.js';
import { SPOTS, getSpot } from '../lib/spots.js';
import type { NwsAlert, SpotConditions } from '../lib/types.js';
import { memoryStore } from './helpers/memoryStore.js';

const NOW = new Date('2026-11-27T22:05:00Z');
const at = (h: number) => new Date(Date.UTC(2026, 11, 1) + h * 3_600_000).toISOString();

beforeEach(() => {
  clearCache();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('scores', () => {
  it('matches a forecast only to a measurement close in time', () => {
    const p = pairUp([{ time: at(0), value: 5 }, { time: at(1), value: 6 }, { time: at(9), value: 7 }], [{ time: at(0.1), value: 4 }, { time: at(0.9), value: 8 }]);
    expect(p.map((x) => [x.forecast, x.actual])).toEqual([[5, 4], [6, 8]]);
    expect(score(p)).toEqual({ n: 2, mae: 1.5, bias: -0.5 });
    expect(score([])).toBeNull();
  });

  it('baseline is the measurement 24 h earlier', () => {
    const p: Pair[] = [{ time: at(0), forecast: 0, actual: 3 }, { time: at(24), forecast: 0, actual: 5 }];
    expect(persistence(p)).toEqual([{ time: at(24), forecast: 3, actual: 5 }]);
  });

  it('removes a steady error using only earlier days, within the cap', () => {
    const p: Pair[] = Array.from({ length: 24 * 20 }, (_, h) => ({ time: at(h), forecast: 9, actual: 10 }));
    const fixed = correctWalkForward(p);
    expect(fixed[0].time).toBe(at(24 * 7));
    expect(score(fixed)!.mae).toBeCloseTo(0);
    // A later jump must not leak into earlier days.
    const jump = p.map((x, h) => (h >= 24 * 15 ? { ...x, actual: 100 } : x));
    const before = correctWalkForward(jump).filter((x) => x.time <= at(24 * 15));
    expect(before.every((x) => Math.abs(x.forecast - 10) < 1e-9)).toBe(true);
    expect(Math.max(...correctWalkForward(jump).map((x) => x.forecast))).toBeCloseTo(9 * 1.2);
  });

  it('counts big seas the forecast called small', () => {
    expect(missedBig([{ time: at(0), forecast: 4, actual: 9 }, { time: at(1), forecast: 8, actual: 9 }, { time: at(2), forecast: 1, actual: 2 }], 8, 5)).toEqual({ big: 2, missed: 1 });
  });
});

describe('release check', () => {
  const base = () => buildConditions(getSpot('olowalu')!, NOW, fixtureFeeds);
  const result = (c: SpotConditions, k: string) => checkSpot(c).find((x) => x.check === k);

  it('covers every source on every spot', async () => {
    for (const s of SPOTS) expect(checkSpot(await buildConditions(s, NOW, fixtureFeeds))).toHaveLength(12);
  });

  it('fails impossible values and flags old ones', async () => {
    const c = await base();
    const r = c.swell.forecast!;
    expect(result({ ...c, swell: { ...c.swell, forecast: { ...r, value: 300 } } }, 'model')).toMatchObject({ result: 'fail' });
    expect(result({ ...c, swell: { ...c.swell, forecast: { ...r, stale: true } } }, 'model')).toMatchObject({ result: 'flag' });
    expect(result({ ...c, swell: { ...c.swell, forecast: null } }, 'model')).toMatchObject({ result: 'fail' });
  });

  it('fails a good rating during a High Surf Warning on that shore', async () => {
    const c = await base();
    const alert = { event: 'High Surf Warning', summary: null } as NwsAlert;
    const est = { rating: 'Good', score: 4, confidence: 'Low', reasons: ['x'] } as const;
    const rated = { ...c, alerts: { ...c.alerts, status: 'ok' as const, items: [alert] }, clarity: { ...c.clarity!, value: { ...est, reasons: [...est.reasons] } } };
    expect(result(rated, 'safety')).toMatchObject({ result: 'fail' });
    expect(result({ ...rated, clarity: { ...rated.clarity, value: { ...rated.clarity.value, score: 1 } } }, 'safety')).toMatchObject({ result: 'pass' });
  });

  it('flags measured and forecast wind that disagree', async () => {
    const c = await base();
    const w = (value: number) => ({ ...c.wind.forecast!, value, stale: false });
    expect(result({ ...c, wind: { ...c.wind, measured: w(30), forecast: w(5) } }, 'agree')).toMatchObject({ result: 'flag' });
  });
});

describe('NWS wind forecast', () => {
  it('tries once more after a 5xx, and not after other errors', async () => {
    const point = JSON.stringify({ properties: { forecastGridData: 'https://api.weather.gov/gridpoints/HFO/1,1' } });
    const f = vi.spyOn(globalThis, 'fetch');
    f.mockResolvedValueOnce(new Response('', { status: 503 })).mockResolvedValueOnce(new Response(point)).mockResolvedValue(new Response('', { status: 404 }));
    const r = await fetchWindForecast(20.8, -156.6, NOW);
    expect(r).toMatchObject({ status: 'unavailable', error: expect.stringContaining('404') });
    expect(f).toHaveBeenCalledTimes(3);
    f.mockRestore();
  });
});

describe('/api/snapshot per island', () => {
  const TOKEN = 'a'.repeat(64);
  const call = (q: string, store = memoryStore(TOKEN)) =>
    snapshotHandler(new Request(`http://x/api/snapshot${q}`, { headers: { authorization: `Bearer ${TOKEN}` } }), store, (s, n) => buildConditions(s, n, fixtureFeeds), NOW);

  it('saves only that island, with its check results', async () => {
    const store = memoryStore(TOKEN);
    expect(await (await call('?island=oahu', store)).json()).toMatchObject({ saved: 14, failed: [] });
    expect([...store.snapshots.values()].every((r) => Array.isArray(r.payload.checks))).toBe(true);
    expect((await call('?island=atlantis')).status).toBe(400);
  });
});
