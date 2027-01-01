/**
 * Phase 7 fixes, each pinned to what the live app got wrong on 2026-12-08
 * (see scripts/reality-check.ts for the probe that found them).
 */
import { describe, expect, it } from 'vitest';
import { buildConditions, buildSurf, type Feeds } from '../lib/conditions.js';
import { estimateClarity, alertHitsShore } from '../lib/clarity.js';
import { parseSurfText, surfForShores } from '../lib/feeds/surf.js';
import { tideSource } from '../lib/feeds/tides.js';
import { getSpot } from '../lib/spots.js';
import { parseHiLo, parseLatestLevel } from '../lib/feeds/tides.js';
import { SRF_ISSUED, fx, okExtras, realSurf } from './helpers/extraFeeds.js';

const calm = {
  observedAt: '', waveHeightM: 0.3, dominantPeriodS: 8, meanDirectionDeg: 200,
  swell: { heightM: 0.3, periodS: 8, directionDeg: 200 }, windWave: null, waterTempC: null,
};

describe('NWS surf forecast (SRF)', () => {
  const fc = realSurf();
  it('reads the Maui table from the statewide product', () => {
    expect(fc.periods).toEqual(['Tonight PM', 'Tonight AM', 'Tuesday AM', 'Tuesday PM']);
    expect(fc.shores.North).toEqual([{ lo: 30, hi: 40 }, { lo: 30, hi: 40 }, { lo: 25, hi: 35 }, { lo: 25, hi: 35 }]);
    expect(fc.shores.West?.[0]).toEqual({ lo: 5, hi: 7 });
    expect(fc.shores.South?.[3]).toEqual({ lo: 2, hi: 4 });
  });
  it('does not pick up another island', () => {
    // Kauai's north shore was also 30-40 but its west shore was 20-30.
    expect(fc.shores.West?.[0]?.hi).toBe(7);
  });
  it('takes the biggest shore for a spot open to two', () => {
    expect(surfForShores(fc, ['South', 'West'])).toEqual({ shore: 'West', range: { lo: 5, hi: 7 } });
  });
  it('returns null when the island is missing', () => {
    expect(parseSurfText('nothing here', SRF_ISSUED)).toBeNull();
  });
  it('labels it as an NWS forecast for the shore', () => {
    const s = buildSurf(getSpot('kanaha')!, { status: 'ok', data: { issuedAt: SRF_ISSUED, tables: { Maui: fc } }, source: { name: 'NWS', url: '' }, fetchedAt: '' }, new Date('2026-12-08T07:00:00Z'));
    expect(s.now).toMatchObject({ display: '30–40 ft', kind: 'forecast', stale: false, value: 40 });
    expect(s.now!.note).toMatch(/north-facing shores/);
    expect(s.periods[2]).toEqual({ label: 'Tuesday AM', display: '25–35 ft', hi: 35 });
  });
});

describe('clarity uses surf, wind and NWS warnings', () => {
  const kanaha = getSpot('kanaha')!;
  it('Kanahā during a 30-40 ft High Surf Warning is never better than Murky', () => {
    // Live app said "Good" here on 2026-12-08: SWAN inside the reef read 2.5 ft.
    const small = { ...calm, waveHeightM: 0.76, swell: { heightM: 0.76, periodS: 21, directionDeg: 340 } };
    const e = estimateClarity(kanaha, small, false, {
      surf: { lo: 30, hi: 40, shore: 'North' },
      alerts: [{ event: 'High Surf Warning', summary: 'For north facing shores, surf 30 to 40 feet.' }],
    });
    expect(e.rating).toBe('Murky');
    expect(e.reasons.join(' ')).toMatch(/30–40 ft surf on north-facing shores/);
    expect(e.reasons.join(' ')).toMatch(/High Surf Warning in effect/);
  });
  it('a surf warning for another shore does not cap a sheltered spot', () => {
    expect(alertHitsShore('For north facing shores, surf 30 to 40 feet.', ['South'])).toBe(false);
    expect(alertHitsShore('For north and west facing shores', ['West'])).toBe(true);
    expect(alertHitsShore('Surf 20 to 25 feet.', ['South'])).toBe(true);
    const e = estimateClarity(getSpot('makena')!, calm, false, {
      alerts: [{ event: 'High Surf Warning', summary: 'For north facing shores, surf 30 to 40 feet.' }],
    });
    expect(e.rating).toBe('Excellent');
  });
  it('strong onshore wind costs two steps, offshore one', () => {
    const olowalu = getSpot('olowalu')!; // open 170-270
    expect(estimateClarity(olowalu, calm, false, { wind: { mph: 26, directionDeg: 225, kind: 'forecast' } }).score).toBe(3);
    expect(estimateClarity(olowalu, calm, false, { wind: { mph: 26, directionDeg: 67.5, kind: 'forecast' } }).score).toBe(4);
    expect(estimateClarity(olowalu, calm, false, { wind: { mph: 12, directionDeg: 67.5, kind: 'measured' } }).score).toBe(5);
  });
  it('does not double count swell and surf', () => {
    const big = { ...calm, waveHeightM: 2, swell: { heightM: 2, periodS: 10, directionDeg: 200 } };
    // 6.6 ft swell (−3) and 8-12 ft surf (−2): the worse one counts.
    expect(estimateClarity(getSpot('olowalu')!, big, false, { surf: { lo: 8, hi: 12, shore: 'South' } }).score).toBe(2);
  });
});

describe('per-spot tide stations', () => {
  const now = new Date('2026-11-27T22:05:00Z');
  const asked: string[] = [];
  const feeds: Feeds = {
    ...okExtras(),
    buoy: async (id) => ({ status: 'unavailable', data: null, source: { name: id, url: '' }, fetchedAt: '' }),
    tides: async (id) => {
      asked.push(id);
      return { status: 'ok', data: parseHiLo(fx('tide-hilo.json')), source: tideSource(id), fetchedAt: '' };
    },
    waterLevel: async () => ({ status: 'ok', data: parseLatestLevel(fx('water-level.json')), source: tideSource(), fetchedAt: '' }),
  };
  it('West Maui uses Lahaina, South Maui Mākena, the north shore Kahului', async () => {
    const [o, m, k] = await Promise.all(['olowalu', 'makena', 'kanaha'].map((id) => buildConditions(getSpot(id)!, now, feeds)));
    expect(o.tide.source.name).toBe('NOAA CO-OPS · Lahaina (TPT2799)');
    expect(m.tide.source.name).toBe('NOAA CO-OPS · Mākena (1615202)');
    expect(k.tide.source.name).toBe('NOAA CO-OPS · Kahului Harbor (1615680)');
    expect(asked.sort()).toEqual(['1615202', '1615680', 'TPT2799']);
    // Measured water level only exists at Kahului, and says so.
    expect(o.tide.now!.label).toMatch(/Kahului/);
  });
});
