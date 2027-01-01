/**
 * The release check from Martin's data flow board (steps 3 and 6): every
 * piece of live data behind a spot is tested for presence, age, sane values
 * and agreement between sources. It never changes what the app shows; the
 * result is saved with each hourly snapshot so backtests can leave out or
 * down-weight hours whose inputs were bad.
 *
 *   pass  tested and fine
 *   flag  usable, but old, missing a fallback, or sources disagree
 *   fail  missing, impossible, or a safety rule was broken
 *   na    this source does not exist for the spot (no gauge, no NWS table)
 */
import { alertHitsShore } from './clarity.js';
import type { Reading, SpotConditions } from './types.js';

export type CheckResult = 'pass' | 'flag' | 'fail' | 'na';
export interface SpotCheck {
  check: 'model' | 'buoy' | 'surf' | 'wind' | 'windForecast' | 'tide' | 'level' | 'runoff' | 'alerts' | 'clarity' | 'safety' | 'agree';
  result: CheckResult;
  why?: string;
}

/** Anything outside these is a broken sensor or parser, not weather. */
const LIMITS = { waveFt: [0, 60], surfFt: [0, 80], windMph: [0, 150], levelFt: [-4, 8] } as const;
/** Sources may differ this much before it counts as disagreement. */
const WAVE_RATIO = 2;
const WAVE_MIN_GAP_FT = 2;
const WIND_GAP_MPH = 15;
/** Lead times the backtest scores need: 72 h of swell, 48 h of wind. */
const SWELL_HOURS = 48;
const WIND_HOURS = 36;

const inside = (v: unknown, [lo, hi]: readonly [number, number]) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;

function reading(x: Reading | null, limits: readonly [number, number], missing: string): Omit<SpotCheck, 'check'> {
  if (!x || x.value === null) return { result: 'fail', why: missing };
  if (!inside(x.value, limits)) return { result: 'fail', why: `impossible value ${x.value}` };
  if (!x.source.name || !x.observedAt) return { result: 'fail', why: 'no source or time' };
  if (x.stale) return { result: 'flag', why: `old data${x.ageHours === null ? '' : ` (${x.ageHours} h)`}` };
  return { result: 'pass' };
}

export function checkSpot(c: SpotConditions): SpotCheck[] {
  const out: SpotCheck[] = [];
  const add = (check: SpotCheck['check'], r: Omit<SpotCheck, 'check'>) => out.push({ check, ...r });

  // Wave model at the spot, far enough ahead to be scored later.
  const model = reading(c.swell.forecast, LIMITS.waveFt, 'no wave model value');
  const ahead = c.swell.forecastHours.filter((h) => inside(h.value, LIMITS.waveFt)).length;
  add('model', model.result === 'pass' && ahead < SWELL_HOURS ? { result: 'flag', why: `only ${ahead} forecast hours` } : model);

  // The spot's own buoy. A far backup is shown for reference, so it doesn't count.
  const own = !!c.spot.buoyId && !!c.swell.significant?.source.name.includes(c.spot.buoyId);
  add('buoy', !c.spot.buoyId ? { result: 'na' } : own ? reading(c.swell.significant, LIMITS.waveFt, 'buoy not reporting') : { result: 'flag', why: 'own buoy not reporting' });

  add('surf', c.surf.now ? reading(c.surf.now, LIMITS.surfFt, '') : /does not issue/.test(c.surf.note ?? '') ? { result: 'na' } : { result: 'fail', why: c.surf.note ?? 'no surf forecast' });

  // The forecast covers a silent wind station, so that alone is not a failure.
  const wind = reading(c.wind.measured, LIMITS.windMph, 'station not reporting');
  add('wind', !c.wind.measured || c.wind.measured.value === null ? { result: 'flag', why: wind.why } : wind);
  const windFc = reading(c.wind.forecast, LIMITS.windMph, 'no wind forecast');
  add('windForecast', windFc.result === 'pass' && c.wind.hours.length < WIND_HOURS ? { result: 'flag', why: `only ${c.wind.hours.length} forecast hours` } : windFc);

  const t = c.tide.next;
  const ordered = t.every((e, i) => i === 0 || (e.time > t[i - 1].time && e.type !== t[i - 1].type));
  add('tide', t.length < 2 ? { result: 'fail', why: 'no tide predictions' } : !ordered ? { result: 'fail', why: 'highs and lows out of order' } : c.tide.status === 'ok' ? { result: 'pass' } : { result: 'flag', why: `tides ${c.tide.status}` });
  const noGauge = c.spot.island === 'molokai' || c.spot.island === 'lanai';
  add('level', noGauge ? { result: 'na' } : c.tide.now ? reading(c.tide.now, LIMITS.levelFt, '') : { result: 'flag', why: 'gauge not reporting' });

  const r = c.runoff.reading;
  add('runoff', !c.spot.streamGaugeId ? { result: 'na' } : !r || r.value === null ? { result: 'flag', why: 'stream gauge not reporting' } : r.stale ? { result: 'flag', why: `old data (${r.ageHours} h)` } : { result: 'pass' });

  add('alerts', c.alerts.status === 'ok' ? { result: 'pass' } : c.alerts.status === 'unavailable' ? { result: 'fail', why: 'alerts could not be checked' } : { result: 'flag', why: `alerts ${c.alerts.status}` });

  const est = c.clarity?.value;
  add('clarity', est ? (est.reasons.length ? { result: 'pass' } : { result: 'fail', why: 'rating without reasons' }) : { result: 'flag', why: 'no estimate' });

  // NWS warnings must cap the rating, whatever the model says.
  const shores = c.spot.surfShores;
  const broken = c.alerts.items.find((a) => {
    if (!est) return false;
    const e = a.event.toLowerCase();
    if (e.includes('high surf warning')) return alertHitsShore(a.summary, shores) && est.score > 1;
    if (e.includes('high surf advisory')) return alertHitsShore(a.summary, shores) && est.score > 2;
    return /flood warning|brown water/.test(e) && est.score > 2;
  });
  add('safety', c.alerts.status === 'unavailable' ? { result: 'flag', why: 'alerts unknown' } : broken ? { result: 'fail', why: `rated ${est?.rating} during ${broken.event}` } : { result: 'pass' });

  // Do independent sources tell the same story?
  const gaps: string[] = [];
  let compared = 0;
  const a = c.swell.forecast?.value;
  const b = own && !c.swell.significant?.stale ? c.swell.significant?.value : null;
  if (a != null && b != null) {
    compared++;
    // Smaller than the open-water buoy is normal (reefs and points shelter the
    // spot). Much bigger is not.
    if (a - b > WAVE_MIN_GAP_FT && a / Math.max(b, 0.1) > WAVE_RATIO) gaps.push(`waves: model ${a} ft, buoy ${b} ft`);
  }
  const wm = c.wind.measured && !c.wind.measured.stale ? c.wind.measured.value : null;
  const wf = c.wind.forecast?.value;
  if (wm != null && wf != null) {
    compared++;
    if (Math.abs(wm - wf) > WIND_GAP_MPH) gaps.push(`wind: measured ${wm}, forecast ${wf} mph`);
  }
  add('agree', gaps.length ? { result: 'flag', why: gaps.join('; ') } : compared ? { result: 'pass' } : { result: 'na' });
  return out;
}
