/**
 * Scores for measured things: how far a forecast was from what an instrument
 * recorded, against the "same as this time yesterday" baseline, and whether
 * a learned correction would have helped. Pure functions; the data comes from
 * scripts/backtest.ts.
 *
 * Walk forward only: the correction used for a day is learned from the days
 * before it, never from that day or later.
 */
export interface Point {
  time: string; // ISO UTC
  value: number;
}
export interface Pair {
  time: string;
  forecast: number;
  actual: number;
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** Match each forecast to the nearest measurement within `tolMin` minutes. */
export function pairUp(forecast: Point[], actual: Point[], tolMin = 30): Pair[] {
  const a = actual.map((p) => ({ t: Date.parse(p.time), v: p.value })).sort((x, y) => x.t - y.t);
  const out: Pair[] = [];
  let i = 0;
  for (const f of [...forecast].sort((x, y) => x.time.localeCompare(y.time))) {
    const t = Date.parse(f.time);
    while (i + 1 < a.length && Math.abs(a[i + 1].t - t) <= Math.abs(a[i].t - t)) i++;
    if (a[i] && Math.abs(a[i].t - t) <= tolMin * 60_000) out.push({ time: f.time, forecast: f.value, actual: a[i].v });
  }
  return out;
}

const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;

export interface Score {
  n: number;
  /** Average size of the error. */
  mae: number;
  /** Average error, forecast minus measured: negative = the forecast runs low. */
  bias: number;
}

export function score(pairs: { forecast: number; actual: number }[]): Score | null {
  if (!pairs.length) return null;
  return { n: pairs.length, mae: mean(pairs.map((p) => Math.abs(p.forecast - p.actual))), bias: mean(pairs.map((p) => p.forecast - p.actual)) };
}

/** "Same as 24 h ago", at the same hours the forecast is scored on. */
export function persistence(pairs: Pair[]): Pair[] {
  const at = new Map(pairs.map((p) => [Date.parse(p.time), p.actual]));
  return pairs.flatMap((p) => {
    const y = at.get(Date.parse(p.time) - DAY);
    return y === undefined ? [] : [{ time: p.time, forecast: y, actual: p.actual }];
  });
}

/**
 * Layer 1 of the learning plan: subtract the average error of the previous
 * `days` days. It moves a number by at most `cap` of its value, and a day is
 * skipped until there are `minDays` of history before it.
 */
export function correctWalkForward(pairs: Pair[], days = 14, minDays = 7, cap = 0.2): Pair[] {
  if (!pairs.length) return [];
  const t0 = Math.min(...pairs.map((p) => Date.parse(p.time)));
  const biasFor = new Map<number, number | null>();
  return pairs.flatMap((p) => {
    const day = Math.floor(Date.parse(p.time) / DAY) * DAY;
    if (!biasFor.has(day)) {
      const past = pairs.filter((q) => { const t = Date.parse(q.time); return t < day && t >= day - days * DAY; });
      biasFor.set(day, day - t0 >= minDays * DAY && past.length ? mean(past.map((q) => q.forecast - q.actual)) : null);
    }
    const bias = biasFor.get(day);
    if (bias === null || bias === undefined) return [];
    const limit = Math.abs(p.forecast) * cap;
    return [{ ...p, forecast: p.forecast - Math.max(-limit, Math.min(limit, bias)) }];
  });
}

/** Keep the rows of `a` whose times are all present in the other sets, so scores compare like with like. */
export function sameHours(a: Pair[], ...others: Pair[][]): Pair[] {
  const sets = others.map((o) => new Set(o.map((p) => p.time)));
  return a.filter((p) => sets.every((s) => s.has(p.time)));
}

/** Of the hours that really were `big` or more, the share the forecast put under `small`: the dangerous kind of miss. */
export function missedBig(pairs: Pair[], big: number, small: number): { big: number; missed: number } {
  const b = pairs.filter((p) => p.actual >= big);
  return { big: b.length, missed: b.filter((p) => p.forecast < small).length };
}
