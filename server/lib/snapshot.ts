/**
 * Hourly per-spot snapshot for backtesting (phase 1 of the learning plan).
 *
 * Saves exactly what the app showed for a spot at that hour and every input
 * behind it, as known at that moment ("point in time"), so any future rule
 * or model can be replayed against the past and scored against what was
 * later measured or reported. Nothing here is ever filled in afterwards.
 *
 * Kept compact: forecasts are stored at a few lead times instead of the
 * whole curve (the raw observations already live in `readings`).
 */
import { checkSpot } from './releaseCheck.js';
import type { ForecastHour, Reading, SpotConditions } from './types.js';

/** Bump when the clarity rules change, so scores can be split by version. */
export const MODEL_VERSION = 'clarity-v0';
/** Hours ahead at which forecasts are kept. */
export const SWELL_LEADS = [0, 3, 6, 12, 24, 48, 72] as const;
export const WIND_LEADS = [0, 3, 6, 12, 24, 48] as const;

const HOUR = 3_600_000;

export interface SnapshotRow {
  spot_id: string;
  /** Start of the UTC hour. */
  taken_at: string;
  model_version: string;
  payload: SnapshotPayload;
}

type R = { v: unknown; d: string; k: Reading['kind']; src: string; at: string | null; stale: boolean; age: number | null } | null;

export interface SnapshotPayload {
  /** Payload format version. */
  fmt: 1;
  generatedAt: string;
  clarity: (NonNullable<R> & { score: number | null; confidence: string | null; reasons: string[] }) | null;
  swell: { sig: R; primary: R; wind: R; model: R };
  /** One entry per SWELL_LEADS hour: [ft, period s, direction deg], or null if the model had no hour there. */
  swellLeads: ([number | null, number | null, number | null] | null)[];
  surf: { now: R; periods: { label: string; hi: number | null }[] };
  wind: { measured: R; forecast: R };
  /** One entry per WIND_LEADS hour: [mph, gust mph, direction deg], or null. */
  windLeads: ([number | null, number | null, number | null] | null)[];
  runoff: R;
  alerts: { status: string; checkedAt: string | null; items: { event: string; level: string; ends: string | null }[] };
  tide: { now: R; next: { t: string; type: string; ft: number }[]; status: string };
  moon: { phase: string; illum: number };
  warnings: string[];
  /** Release-check findings that were not a pass: [check, flag|fail, why]. Empty = all good. */
  checks: [string, string, string][];
}

function r(x: Reading<unknown> | null | undefined): R {
  if (!x) return null;
  return { v: x.value, d: x.display, k: x.kind, src: x.source.name, at: x.observedAt, stale: x.stale, age: x.ageHours };
}

/** The forecast hour nearest `lead` hours after `t0`, if one is within 90 min. */
function atLead(hours: ForecastHour[], t0: number, lead: number): ForecastHour | null {
  const want = t0 + lead * HOUR;
  let best: ForecastHour | null = null;
  let gap = Infinity;
  for (const h of hours) {
    const g = Math.abs(Date.parse(h.time) - want);
    if (g < gap) [best, gap] = [h, g];
  }
  return gap <= 1.5 * HOUR ? best : null;
}

export function hourStart(d: Date): string {
  return new Date(Math.floor(d.getTime() / HOUR) * HOUR).toISOString();
}

export function buildSnapshot(c: SpotConditions, version = MODEL_VERSION): SnapshotRow {
  const taken = hourStart(new Date(c.generatedAt));
  const t0 = Date.parse(taken);
  const est = c.clarity?.value ?? null;
  const clarity = c.clarity
    ? { ...r(c.clarity)!, v: c.clarity.display, score: est?.score ?? null, confidence: est?.confidence ?? null, reasons: est?.reasons ?? [] }
    : null;

  return {
    spot_id: c.spot.id,
    taken_at: taken,
    model_version: version,
    payload: {
      fmt: 1,
      generatedAt: c.generatedAt,
      clarity,
      swell: { sig: r(c.swell.significant), primary: r(c.swell.primary), wind: r(c.swell.secondary), model: r(c.swell.forecast) },
      swellLeads: SWELL_LEADS.map((lead) => {
        const h = atLead(c.swell.forecastHours, t0, lead);
        return h ? [h.value, h.periodS ?? null, h.directionDeg] : null;
      }),
      surf: { now: r(c.surf.now), periods: c.surf.periods.map((p) => ({ label: p.label, hi: p.hi })) },
      wind: { measured: r(c.wind.measured), forecast: r(c.wind.forecast) },
      windLeads: WIND_LEADS.map((lead) => {
        const h = atLead(c.wind.hours, t0, lead);
        return h ? [h.value, h.gust ?? null, h.directionDeg] : null;
      }),
      runoff: r(c.runoff.reading),
      alerts: {
        status: c.alerts.status,
        checkedAt: c.alerts.checkedAt,
        items: c.alerts.items.map((a) => ({ event: a.event, level: a.level, ends: a.ends })),
      },
      tide: { now: r(c.tide.now), next: c.tide.next.slice(0, 2).map((e) => ({ t: e.time, type: e.type, ft: e.heightFt })), status: c.tide.status },
      moon: { phase: c.sunMoon.moonPhase, illum: c.sunMoon.moonIllumination },
      warnings: c.warnings,
      checks: checkSpot(c).flatMap((k): [string, string, string][] => (k.result === 'flag' || k.result === 'fail' ? [[k.check, k.result, k.why ?? '']] : [])),
    },
  };
}
