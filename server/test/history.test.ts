import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseSpec, parseStandard } from '../lib/feeds/ndbc.js';
import { hstDate, summarizeHistory } from '../lib/history.js';
import { getSpot } from '../lib/spots.js';
import type { ReadingRow } from '../lib/store.js';

const fx = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8');
const base = { ...parseStandard(fx('51205.txt'))!, ...parseSpec(fx('51205.spec'))! };
const row = (buoy: string, observedAt: string, swellM: number): ReadingRow => ({
  feed: `buoy:${buoy}`,
  observed_at: observedAt,
  payload: { ...base, observedAt, swell: { ...base.swell!, heightM: swellM } },
});
const now = new Date('2026-11-29T22:00:00Z'); // noon HST, Sun Nov 29
const honolua = getSpot('honolua')!; // buoy 51205, backups 51201, 51202

describe('7-day history', () => {
  it('uses Hawaii calendar days', () => {
    expect(hstDate('2026-11-29T09:59:00Z')).toBe('2026-11-28');
    expect(hstDate('2026-11-29T10:00:00Z')).toBe('2026-11-29');
  });

  it('returns 7 days, oldest first, with empty days marked', () => {
    const days = summarizeHistory(honolua, [], now);
    expect(days.map((d) => d.date)).toEqual(['2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29']);
    expect(days[0]).toMatchObject({ swell: null, clarity: null, readingCount: 0 });
  });

  it('takes the biggest daytime swell and ignores night readings', () => {
    const days = summarizeHistory(honolua, [
      row('51205', '2026-11-29T08:00:00Z', 4), // 10 pm HST the day before
      row('51205', '2026-11-29T18:00:00Z', 1), // 8 am HST
      row('51205', '2026-11-29T21:00:00Z', 2), // 11 am HST
      row('51205', '2026-11-30T06:00:00Z', 5), // 8 pm HST, night
    ], now);
    const today = days[6];
    expect(today.swell!.value).toBeCloseTo(6.6, 1);
    expect(today.swell!.kind).toBe('measured');
    expect(today.clarity!.kind).toBe('estimate');
    expect(today.readingCount).toBe(3);
    expect(days[5].swell!.value).toBeCloseTo(13.1, 1);
  });

  it('falls back to a backup buoy for a day and says so', () => {
    const days = summarizeHistory(honolua, [row('51201', '2026-11-28T22:00:00Z', 1)], now);
    expect(days[5].swell!.source.name).toMatch(/51201/);
    expect(days[5].note).toMatch(/51205 .* had no data; used NDBC 51201/);
  });

  it('prefers the spot buoy over a backup on the same day', () => {
    const days = summarizeHistory(honolua, [row('51201', '2026-11-28T22:00:00Z', 3), row('51205', '2026-11-28T23:00:00Z', 1)], now);
    expect(days[5].swell!.source.name).toMatch(/51205/);
    expect(days[5].note).toBeUndefined();
  });

  it('ignores buoys unrelated to the spot', () => {
    const days = summarizeHistory(honolua, [row('51213', '2026-11-28T22:00:00Z', 3)], now);
    expect(days[5].readingCount).toBe(0);
  });
});
