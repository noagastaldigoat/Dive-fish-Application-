/**
 * 7-day history: one row per Hawaii day for a spot, built from the buoy
 * observations stored by the ingest job.
 *
 * Per day we use the spot's own buoy when it reported that day, otherwise
 * its first backup that did (and say so). The day's swell is the largest
 * daytime (6 am - 6 pm HST) primary swell, which is what a diver would have
 * felt; the clarity estimate is computed from that same observation and is
 * labelled as an estimate like everywhere else.
 */
import type { ClarityEstimate, Reading, Spot } from './types.js';
import type { BuoyObservation } from './feeds/ndbc.js';
import { buoySource } from './feeds/ndbc.js';
import { estimateClarity } from './clarity.js';
import { feedKey } from './conditions.js';
import type { ReadingRow } from './store.js';
import { M_TO_FT, degToCompass } from './util.js';

const HST_OFFSET_MS = 10 * 3_600_000; // Hawaii has no daylight saving time.

export interface HistoryDay {
  /** Hawaii calendar date, YYYY-MM-DD. */
  date: string;
  swell: Reading | null;
  clarity: Reading<ClarityEstimate> | null;
  waterTempF: number | null;
  readingCount: number;
  /** Set when the spot's own buoy had no data and a backup was used. */
  note?: string;
}

export function hstDate(iso: string): string {
  return new Date(Date.parse(iso) - HST_OFFSET_MS).toISOString().slice(0, 10);
}

function hstHour(iso: string): number {
  return new Date(Date.parse(iso) - HST_OFFSET_MS).getUTCHours();
}

function swellFt(o: BuoyObservation): number | null {
  const m = o.swell?.heightM ?? o.waveHeightM;
  return m === null || m === undefined ? null : m * M_TO_FT;
}

const spotBuoys = (spot: Spot) => [...(spot.buoyId ? [spot.buoyId] : []), ...spot.backupBuoyIds];

export function summarizeHistory(spot: Spot, rows: ReadingRow[], now: Date, days = 7): HistoryDay[] {
  const buoyOrder = spotBuoys(spot);
  // date -> buoyId -> observations
  const byDay = new Map<string, Map<string, BuoyObservation[]>>();
  for (const r of rows) {
    const id = r.feed.replace(/^buoy:/, '');
    if (!buoyOrder.includes(id)) continue;
    const d = hstDate(r.observed_at);
    const m = byDay.get(d) ?? new Map<string, BuoyObservation[]>();
    m.set(id, [...(m.get(id) ?? []), r.payload as BuoyObservation]);
    byDay.set(d, m);
  }

  const out: HistoryDay[] = [];
  const today = hstDate(now.toISOString());
  for (let i = days - 1; i >= 0; i--) {
    const date = new Date(Date.parse(today + 'T00:00:00Z') - i * 86_400_000).toISOString().slice(0, 10);
    const perBuoy = byDay.get(date);
    const id = buoyOrder.find((b) => (perBuoy?.get(b)?.length ?? 0) > 0);
    if (!perBuoy || !id) {
      out.push({ date, swell: null, clarity: null, waterTempF: null, readingCount: 0, note: buoyOrder.length ? 'No buoy readings stored for this day.' : 'No wave buoy covers this spot.' });
      continue;
    }
    const all = perBuoy.get(id)!;
    const daytime = all.filter((o) => {
      const h = hstHour(o.observedAt);
      return h >= 6 && h < 18;
    });
    const pool = daytime.length ? daytime : all;
    const peak = pool.reduce((a, b) => ((swellFt(b) ?? -1) > (swellFt(a) ?? -1) ? b : a));
    const ft = swellFt(peak);
    const source = buoySource(id);
    const dir = peak.swell?.directionDeg ?? peak.meanDirectionDeg;
    const period = peak.swell?.periodS ?? peak.dominantPeriodS;
    const temps = all.map((o) => o.waterTempC).filter((t): t is number => t !== null);

    const swell: Reading | null =
      ft === null
        ? null
        : {
            label: 'Biggest daytime swell',
            value: Math.round(ft * 10) / 10,
            unit: 'ft',
            display: [`${ft.toFixed(1)} ft`, period ? `@ ${Math.round(period)} s` : '', dir !== null ? `from ${degToCompass(dir)}` : '']
              .filter(Boolean)
              .join(' '),
            kind: 'measured',
            source,
            observedAt: peak.observedAt,
            stale: false,
            ageHours: null,
          };
    const est = estimateClarity(spot, peak, false);
    out.push({
      date,
      swell,
      clarity: {
        label: 'Water clarity',
        value: est,
        display: est.rating,
        kind: 'estimate',
        source: { name: 'Estimated by this app from buoy swell', url: source.url },
        observedAt: peak.observedAt,
        stale: false,
        ageHours: null,
        note: 'Rule-of-thumb estimate from that day’s biggest swell, not a measurement.',
      },
      waterTempF: temps.length ? Math.round((temps.reduce((a, b) => a + b, 0) / temps.length) * 1.8 + 32) : null,
      readingCount: all.length,
      note:
        id === spot.buoyId
          ? undefined
          : spot.buoyId
            ? `${buoySource(spot.buoyId).name} had no data; used ${source.name}.`
            : `No wave buoy covers this spot; used ${source.name}.`,
    });
  }
  return out;
}

export const historyFeeds = (spot: Spot) => spotBuoys(spot).map(feedKey.buoy);
