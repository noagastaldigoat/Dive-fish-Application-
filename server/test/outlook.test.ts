import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseSurfBulletin, type SurfForecast } from '../lib/feeds/surf.js';
import { alertActiveAt, alertMeansRough, buildOutlook, rate, slotTimes, surfColumn, type OutlookInput } from '../lib/outlook.js';
import { SPOTS } from '../lib/spots.js';

const olowalu = SPOTS.find((s) => s.id === 'olowalu')!;
const hookipa = SPOTS.find((s) => s.id === 'hookipa')!;
const ok = { clarity: 4, surfFt: 3, windMph: 8, alertRough: false, alertsChecked: true };

describe('rate', () => {
  it('follows the proposed limits', () => {
    expect(rate('dive', ok)).toBe('Good');
    expect(rate('dive', { ...ok, windMph: 15 })).toBe('Fair');
    expect(rate('dive', { ...ok, surfFt: 6 })).toBe('Rough');
    expect(rate('dive', { ...ok, clarity: 2 })).toBe('Rough');
    expect(rate('fish', { ...ok, surfFt: 4, windMph: 11 })).toBe('Good');
    expect(rate('fish', { ...ok, windMph: 12 })).toBe('Fair');
    expect(rate('fish', { ...ok, surfFt: 7 })).toBe('Rough');
  });
  it('gives no rating without the numbers it needs', () => {
    expect(rate('dive', { ...ok, clarity: null })).toBeNull();
    expect(rate('fish', { ...ok, clarity: null })).toBe('Good');
    expect(rate('fish', { ...ok, windMph: null })).toBeNull();
  });
  it('is never Good without a surf forecast or an alert check', () => {
    expect(rate('dive', { ...ok, surfFt: null })).toBe('Fair');
    expect(rate('fish', { ...ok, alertsChecked: false })).toBe('Fair');
  });
  it('is Rough under an official alert even with no other data', () => {
    expect(rate('dive', { clarity: null, surfFt: null, windMph: null, alertRough: true, alertsChecked: true })).toBe('Rough');
  });
});

describe('alerts', () => {
  const hsa = (summary: string | null) => ({ event: 'High Surf Advisory', summary });
  it('applies high surf only to the shores NWS names', () => {
    expect(alertMeansRough(hsa('For north facing shores, surf 14 to 18 feet.'), hookipa, 'fish')).toBe(true);
    expect(alertMeansRough(hsa('For north facing shores, surf 14 to 18 feet.'), olowalu, 'dive')).toBe(false);
    expect(alertMeansRough(hsa(null), olowalu, 'dive')).toBe(true);
  });
  it('counts floods for divers only, and leaves small craft advisories alone', () => {
    expect(alertMeansRough({ event: 'Flash Flood Warning', summary: null }, olowalu, 'dive')).toBe(true);
    expect(alertMeansRough({ event: 'Flash Flood Warning', summary: null }, olowalu, 'fish')).toBe(false);
    expect(alertMeansRough({ event: 'Small Craft Advisory', summary: null }, olowalu, 'dive')).toBe(false);
  });
  it('knows when an alert is in force', () => {
    const a = { starts: '2026-12-08T10:00:00Z', ends: '2026-12-08T20:00:00Z' };
    expect(alertActiveAt(a, '2026-12-08T09:00:00Z')).toBe(false);
    expect(alertActiveAt(a, '2026-12-08T17:00:00Z')).toBe(true);
    expect(alertActiveAt(a, '2026-12-08T20:00:00Z')).toBe(false);
    expect(alertActiveAt({ starts: null, ends: null }, '2026-12-08T20:00:00Z')).toBe(true);
  });
});

describe('slotTimes', () => {
  it('offers the next four planning hours in Hawaii time', () => {
    // 8:30 AM HST: 10 AM, 1 PM, 4 PM, then 7 AM tomorrow.
    expect(slotTimes(new Date('2026-12-08T18:30:00Z'))).toEqual([
      '2026-12-08T20:00:00.000Z', '2026-12-08T23:00:00.000Z', '2026-12-09T02:00:00.000Z', '2026-12-09T17:00:00.000Z',
    ]);
    // 9:30 AM: 10 AM is too close to bother with.
    expect(slotTimes(new Date('2026-12-08T19:30:00Z'))[0]).toBe('2026-12-08T23:00:00.000Z');
    // 9 PM HST is already the next day in UTC.
    expect(slotTimes(new Date('2026-12-09T07:00:00Z'))[0]).toBe('2026-12-09T17:00:00.000Z');
  });
});

describe('surfColumn', () => {
  // Issued Monday Dec 7, 3:03 PM HST: Tonight PM, Tonight AM, Tuesday AM, Tuesday PM.
  const fc = parseSurfBulletin(readFileSync(new URL('./fixtures/nws-srf.txt', import.meta.url), 'utf8'), '2026-12-08T01:03:00Z')!.tables.Maui!;
  it('finds the column for a time', () => {
    expect(surfColumn(fc, '2026-12-08T07:00:00Z')).toBe(0); // Mon 9 PM
    expect(surfColumn(fc, '2026-12-08T13:00:00Z')).toBe(1); // Tue 3 AM
    expect(surfColumn(fc, '2026-12-08T20:00:00Z')).toBe(2); // Tue 10 AM
    expect(surfColumn(fc, '2026-12-09T02:00:00Z')).toBe(3); // Tue 4 PM
  });
  it('says so when the forecast does not reach that far', () => {
    expect(surfColumn(fc, '2026-12-09T20:00:00Z')).toBe(-1);
  });
  it('reads a morning issue', () => {
    const am = { issuedAt: '2026-12-08T13:30:00Z', periods: ['Today AM', 'Today PM', 'Wednesday AM', 'Wednesday PM'], shores: {} } as SurfForecast;
    expect(surfColumn(am, '2026-12-08T23:00:00Z')).toBe(1);
    expect(surfColumn(am, '2026-12-09T17:00:00Z')).toBe(2);
  });
});

describe('buildOutlook', () => {
  const now = new Date('2026-12-08T18:00:00Z'); // Tue 8 AM
  const at = '2026-12-08T20:00:00.000Z'; // 10 AM
  const base: OutlookInput = {
    spot: olowalu,
    now,
    current: { clarity: { rating: 'Good', score: 4, confidence: 'Low', reasons: [] }, wind: { mph: 6, directionDeg: 60, kind: 'measured' }, gustMph: 9, surf: { lo: 1, hi: 2 } },
    swan: { lat: 0, lon: 0, distanceKm: 0, hours: [{ time: at, heightM: 0.4, meanPeriodS: 9, peakPeriodS: 12, peakDirectionDeg: 200, meanDirectionDeg: 200 }] },
    windForecast: { updatedAt: null, hours: [{ time: at, speedMph: 18, gustMph: 25, directionDeg: 60 }] },
    surfTable: { issuedAt: '2026-12-08T13:30:00Z', periods: ['Today AM', 'Today PM'], shores: { South: [{ lo: 1, hi: 2 }, { lo: 1, hi: 2 }], West: [{ lo: 2, hi: 3 }, { lo: 2, hi: 3 }] } },
    runoff: 'normal',
    alerts: [],
    alertsChecked: true,
  };
  it('rates now from current readings and later from forecasts', () => {
    const o = buildOutlook(base);
    expect(o).toHaveLength(5);
    expect(o[0]).toMatchObject({ now: true, rating: { dive: 'Good', fish: 'Good' }, wind: { mph: 6, kind: 'measured' }, clarity: 'Good' });
    expect(o[1]).toMatchObject({ now: false, time: at, rating: { dive: 'Fair', fish: 'Fair' }, wind: { mph: 18, kind: 'forecast' } });
  });
  it('leaves hours with no forecast unrated', () => {
    expect(buildOutlook(base)[2]).toMatchObject({ rating: { dive: null, fish: null }, clarity: null, wind: null });
  });
  it('drops an alert once it has ended', () => {
    const alerts = [{ event: 'High Surf Advisory', level: 'advisory', summary: null, starts: null, ends: '2026-12-08T19:00:00Z' }];
    const o = buildOutlook({ ...base, alerts });
    expect(o[0].rating.dive).toBe('Rough');
    expect(o[1].rating.dive).toBe('Fair');
  });
});
