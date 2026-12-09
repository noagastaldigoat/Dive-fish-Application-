/**
 * Water clarity ESTIMATE, version 0.
 *
 * Nobody measures visibility at Maui dive spots, so this is a rule of thumb
 * built from swell reaching the spot and, where a stream gauge exists, from
 * recent stream runoff. It is always shown with an "Estimate" label and a
 * confidence level. It has not been calibrated against the Hui O Ka Wai Ola
 * turbidity samples yet, so confidence is capped at Low.
 *
 * The swell input is a buoy observation or the SWAN model value at the spot,
 * passed in the same shape (see swanAsObservation in conditions.ts).
 */
import type { ClarityEstimate, Spot } from './types.js';
import type { BuoyObservation } from './feeds/ndbc.js';
import type { RunoffLevel } from './feeds/usgs.js';
import { M_TO_FT, inArc } from './util.js';

export interface ClarityExtras {
  /**
   * Stream runoff near the spot. undefined = runoff not considered at all
   * (older callers); null = considered but no gauge data for this spot.
   */
  runoff?: RunoffLevel | null;
  /** Says where the swell numbers came from when it isn't a fresh local buoy. */
  swellNote?: string;
  /** NWS surf forecast (face height, ft) for this spot's shore right now. */
  surf?: { lo: number; hi: number; shore: string } | null;
  /** Wind used for the estimate: nearby measured if fresh, else the NWS forecast. */
  wind?: { mph: number; directionDeg: number | null; kind: 'measured' | 'forecast' } | null;
  /** Active NWS alerts for the spot, already filtered to its zones. */
  alerts?: { event: string; summary: string | null }[];
}

/**
 * Does a High Surf alert apply to this spot's shore? NWS words them "for
 * north facing shores…"; one that names no shore direction applies to all.
 */
export function alertHitsShore(summary: string | null, shores: string[]): boolean {
  const named = [...(summary ?? '').matchAll(/\b(north|south|east|west)(?:\s+and\s+(north|south|east|west))?(?:[- ]facing)/gi)]
    .flatMap((m) => [m[1], m[2]])
    .filter(Boolean)
    .map((d) => d.toLowerCase());
  if (!named.length) return true;
  return shores.some((sh) => named.includes(sh.toLowerCase()));
}

const spotShores = (spot: Spot) => spot.surfShores ?? [];

const RATINGS: ClarityEstimate['rating'][] = ['Murky', 'Poor', 'Fair', 'Good', 'Excellent'];

export function estimateClarity(spot: Spot, obs: BuoyObservation, buoyStale: boolean, extras: ClarityExtras = {}): ClarityEstimate {
  let score = 5;
  const reasons: string[] = [];
  const { from, to } = spot.exposure;

  // Swell energy only counts if it comes from a direction the spot is open to.
  const swellDir = obs.swell?.directionDeg ?? obs.meanDirectionDeg;
  const swellFt = (obs.swell?.heightM ?? obs.waveHeightM ?? 0) * M_TO_FT;
  const swellPeriod = obs.swell?.periodS ?? obs.dominantPeriodS ?? 0;
  const exposed = swellDir === null ? true : inArc(swellDir, from, to);

  // Swell at the spot (buoy or wave model) and the official NWS surf
  // forecast for its shore describe the same waves, so the worse of the two
  // counts, not both.
  let swellHit = 0;
  const swellReasons: string[] = [];
  if (exposed) {
    if (swellFt > 6) {
      swellHit = 3;
      swellReasons.push(`Big swell (${swellFt.toFixed(1)} ft) aimed at this spot stirs up the bottom`);
    } else if (swellFt > 4) {
      swellHit = 2;
      swellReasons.push(`Moderate swell (${swellFt.toFixed(1)} ft) reaching this spot`);
    } else if (swellFt > 2) {
      swellHit = 1;
      swellReasons.push(`Small swell (${swellFt.toFixed(1)} ft) reaching this spot`);
    } else {
      swellReasons.push('Little swell reaching this spot');
    }
    if (swellPeriod >= 13 && swellFt > 3) {
      swellHit += 1;
      swellReasons.push(`Long-period swell (${Math.round(swellPeriod)} s) means more surge near the bottom`);
    }
  } else {
    swellReasons.push('Main swell is coming from a direction this spot is sheltered from');
  }

  const surf = extras.surf;
  let surfHit = 0;
  if (surf) {
    surfHit = surf.hi >= 15 ? 3 : surf.hi >= 8 ? 2 : surf.hi >= 5 ? 1 : 0;
  }
  if (surf && surfHit > swellHit) {
    score -= surfHit;
    reasons.push(`NWS forecasts ${surf.lo}–${surf.hi} ft surf on ${surf.shore.toLowerCase()}-facing shores`);
  } else {
    score -= swellHit;
    reasons.push(...swellReasons);
  }

  const w = extras.wind;
  if (w) {
    const onshore = w.directionDeg !== null && inArc(w.directionDeg, from, to);
    const hit = onshore ? (w.mph >= 25 ? 2 : w.mph >= 15 ? 1 : 0) : w.mph >= 25 ? 1 : 0;
    if (hit) {
      score -= hit;
      const what = w.kind === 'measured' ? 'measured nearby' : 'forecast';
      reasons.push(
        onshore
          ? `Strong onshore wind (${w.mph} mph ${what}) chops the surface and stirs shallow water`
          : `Strong wind (${w.mph} mph ${what}) makes the surface choppy`,
      );
    }
  }

  const ww = obs.windWave;
  if (ww?.heightM != null && ww.directionDeg != null && inArc(ww.directionDeg, from, to) && ww.heightM * M_TO_FT > 4) {
    score -= 1;
    reasons.push('Choppy wind waves reaching this spot');
  }

  if (extras.runoff === 'high') {
    score -= 2;
    reasons.push('Streams nearby are running high after rain: expect brown water near stream mouths');
  } else if (extras.runoff === 'elevated') {
    score -= 1;
    reasons.push('Streams nearby are running above normal after rain');
  } else if (extras.runoff === 'normal') {
    reasons.push('Streams nearby are at normal flow');
  } else if (extras.runoff === null) {
    reasons.push('No stream gauge data for this spot, so rain runoff is not included');
  } else {
    reasons.push('Rain and stream runoff are not included yet');
  }

  // Official warnings set a ceiling, whatever the numbers say.
  for (const a of extras.alerts ?? []) {
    const e = a.event.toLowerCase();
    const cap = e.includes('high surf warning')
      ? alertHitsShore(a.summary, spotShores(spot)) ? 1 : 5
      : e.includes('high surf advisory')
        ? alertHitsShore(a.summary, spotShores(spot)) ? 2 : 5
        : /flash flood warning|flood warning|brown water/.test(e)
          ? 2
          : 5;
    if (cap < score) {
      score = cap;
      reasons.push(`NWS ${a.event} in effect here`);
    }
  }

  score = Math.max(1, Math.min(5, score));
  if (extras.swellNote) reasons.push(extras.swellNote);
  if (buoyStale) reasons.push('Buoy data is out of date');

  return { rating: RATINGS[score - 1], score, confidence: 'Low', reasons };
}
