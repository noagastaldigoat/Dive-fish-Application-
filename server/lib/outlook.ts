/**
 * The Good / Fair / Rough outlook behind Home's ranking: now, plus the next
 * four daytime hours people plan around (7 AM, 10 AM, 1 PM, 4 PM Hawaii time).
 *
 * The rating is an ESTIMATE: fixed limits on our clarity estimate, the NWS
 * surf forecast and wind. The limits are a first proposal and have not been
 * checked with local divers and fishers yet. It never means "safe".
 *
 * It errs low on purpose:
 * - an official surf, wind or tsunami alert makes the spot Rough;
 * - with no wind, or (for diving) no clarity, there is no rating at all;
 * - with no NWS surf forecast, or alerts we could not check, Good becomes Fair.
 *   The wave model alone is not enough: near shore it reads far below the face
 *   height of the breaking waves.
 */
import type { ClarityEstimate, OutlookSlot, Rating, Spot } from './types.js';
import { alertHitsShore, estimateClarity, type ClarityExtras } from './clarity.js';
import { surfForShores, type SurfForecast, type SurfRange } from './feeds/surf.js';
import type { SwanForecast } from './feeds/swan.js';
import type { WindForecast } from './feeds/nws.js';
import { swanAsObservation } from './sections.js';

const HOUR = 3_600_000;
const HST = -10 * HOUR;
/** Hawaii hours offered after "now". */
export const SLOT_HOURS = [7, 10, 13, 16];
export const SLOTS_AFTER_NOW = 4;

type AlertLike = { event: string; summary: string | null; level: string; starts: string | null; ends: string | null };

/** The next planning hours, each at least an hour away. */
export function slotTimes(now: Date): string[] {
  const local = new Date(now.getTime() + HST);
  const midnight = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) - HST;
  const out: string[] = [];
  for (let day = 0; out.length < SLOTS_AFTER_NOW; day++) {
    for (const h of SLOT_HOURS) {
      const t = midnight + (day * 24 + h) * HOUR;
      if (t - now.getTime() >= HOUR && out.length < SLOTS_AFTER_NOW) out.push(new Date(t).toISOString());
    }
  }
  return out;
}

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

/** Which forecast column covers a time, or -1. Column names are relative to the day NWS issued it. */
export function surfColumn(fc: SurfForecast, time: string): number {
  const issued = new Date(Date.parse(fc.issuedAt) + HST);
  const day0 = Date.UTC(issued.getUTCFullYear(), issued.getUTCMonth(), issued.getUTCDate());
  const t = Date.parse(time) + HST;
  return fc.periods.findIndex((label) => {
    const m = /^(.*\S)\s+(AM|PM)$/.exec(label);
    if (!m) return false;
    const name = m[1].toLowerCase();
    const pm = m[2] === 'PM';
    let day = day0;
    let from = pm ? 12 : 0;
    let to = pm ? 24 : 12;
    if (name === 'tonight') {
      // Evening of the issue day, then the small hours of the next.
      if (pm) from = 18;
      else {
        day += 24 * HOUR;
        to = 6;
      }
    } else if (!name.includes('today')) {
      const w = WEEKDAYS.findIndex((d) => name.includes(d));
      if (w < 0) return false;
      day += ((w - issued.getUTCDay() + 7) % 7) * 24 * HOUR;
    }
    return t >= day + from * HOUR && t < day + to * HOUR;
  });
}

/** Is the alert in force at this time? No start or end given counts as in force. */
export function alertActiveAt(a: Pick<AlertLike, 'starts' | 'ends'>, time: string): boolean {
  const t = Date.parse(time);
  return (!a.starts || Date.parse(a.starts) <= t) && (!a.ends || Date.parse(a.ends) > t);
}

/** Official alerts that rule a shore spot out, whatever the numbers say. */
export function alertMeansRough(a: Pick<AlertLike, 'event' | 'summary'>, spot: Spot, activity: 'dive' | 'fish'): boolean {
  const e = a.event.toLowerCase();
  if (/high surf/.test(e)) return alertHitsShore(a.summary, spot.surfShores);
  if (/tsunami|hurricane|tropical storm|storm surge|gale|storm warning|high wind|rip current|coastal flood/.test(e)) return true;
  return activity === 'dive' && /flash flood|flood warning|flood advisory|brown water/.test(e);
}

export interface RateInput {
  /** Clarity score 1–5; null = no estimate. */
  clarity: number | null;
  /** Top of the NWS surf range, ft; null = no forecast for this shore and time. */
  surfFt: number | null;
  windMph: number | null;
  alertRough: boolean;
  alertsChecked: boolean;
}

export function rate(activity: 'dive' | 'fish', x: RateInput): Rating | null {
  if (x.alertRough) return 'Rough';
  if (x.windMph === null || (activity === 'dive' && x.clarity === null)) return null;
  const surf = x.surfFt ?? 0;
  const rough =
    activity === 'dive' ? x.clarity! <= 2 || surf >= 6 || x.windMph >= 22 : surf >= 7 || x.windMph >= 20;
  if (rough) return 'Rough';
  const good = activity === 'dive' ? x.clarity! >= 4 && surf <= 3 && x.windMph < 15 : surf <= 4 && x.windMph < 12;
  return good && x.surfFt !== null && x.alertsChecked ? 'Good' : 'Fair';
}

export interface OutlookInput {
  spot: Spot;
  now: Date;
  /** The current clarity estimate, wind and surf, exactly as the spot page shows them. */
  current: { clarity: ClarityEstimate | null; wind: ClarityExtras['wind']; gustMph: number | null; surf: SurfRange | null };
  swan: SwanForecast | null;
  windForecast: WindForecast | null;
  surfTable: SurfForecast | null;
  runoff: ClarityExtras['runoff'];
  alerts: AlertLike[];
  alertsChecked: boolean;
}

export function buildOutlook(x: OutlookInput): OutlookSlot[] {
  const { spot } = x;
  const slot = (
    time: string,
    isNow: boolean,
    clarity: ClarityEstimate | null,
    wind: { mph: number | null; gust: number | null; dir: number | null; kind: 'measured' | 'forecast' },
    surf: SurfRange | null,
  ): OutlookSlot => {
    const active = x.alerts.filter((a) => (isNow ? alertActiveAt(a, x.now.toISOString()) : alertActiveAt(a, time)));
    const rateFor = (activity: 'dive' | 'fish') =>
      rate(activity, {
        clarity: clarity?.score ?? null,
        surfFt: surf?.hi ?? null,
        windMph: wind.mph,
        alertRough: active.some((a) => alertMeansRough(a, spot, activity)),
        alertsChecked: x.alertsChecked,
      });
    return {
      time,
      now: isNow,
      rating: { dive: rateFor('dive'), fish: rateFor('fish') },
      clarity: clarity?.rating ?? null,
      wind: wind.mph === null ? null : { mph: wind.mph, gustMph: wind.gust, directionDeg: wind.dir, kind: wind.kind },
      surf,
    };
  };

  const c = x.current;
  const first = slot(
    x.now.toISOString(),
    true,
    c.clarity,
    { mph: c.wind?.mph ?? null, gust: c.gustMph, dir: c.wind?.directionDeg ?? null, kind: c.wind?.kind ?? 'forecast' },
    c.surf,
  );

  const later = slotTimes(x.now).map((time) => {
    const wave = x.swan?.hours.find((h) => h.time === time && h.heightM !== null) ?? null;
    const w = x.windForecast?.hours.find((h) => h.time === time) ?? null;
    const col = x.surfTable ? surfColumn(x.surfTable, time) : -1;
    const surf = x.surfTable && col >= 0 ? surfForShores(x.surfTable, spot.surfShores, col) : null;
    // Same rule of thumb as now, fed with that hour's forecasts. Runoff has no
    // forecast, so today's stream level carries forward.
    const clarity = wave
      ? estimateClarity(spot, swanAsObservation(wave), false, {
          runoff: x.runoff,
          surf: surf ? { ...surf.range, shore: surf.shore } : null,
          wind: w?.speedMph != null ? { mph: w.speedMph, directionDeg: w.directionDeg, kind: 'forecast' } : null,
          alerts: x.alerts.filter((a) => alertActiveAt(a, time)),
        })
      : null;
    return slot(time, false, clarity, { mph: w?.speedMph ?? null, gust: w?.gustMph ?? null, dir: w?.directionDeg ?? null, kind: 'forecast' }, surf?.range ?? null);
  });
  return [first, ...later];
}
