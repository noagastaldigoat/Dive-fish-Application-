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
}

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

  if (exposed) {
    if (swellFt > 6) {
      score -= 3;
      reasons.push(`Big swell (${swellFt.toFixed(1)} ft) aimed at this spot stirs up the bottom`);
    } else if (swellFt > 4) {
      score -= 2;
      reasons.push(`Moderate swell (${swellFt.toFixed(1)} ft) reaching this spot`);
    } else if (swellFt > 2) {
      score -= 1;
      reasons.push(`Small swell (${swellFt.toFixed(1)} ft) reaching this spot`);
    } else {
      reasons.push('Little swell reaching this spot');
    }
    if (swellPeriod >= 13 && swellFt > 3) {
      score -= 1;
      reasons.push(`Long-period swell (${Math.round(swellPeriod)} s) means more surge near the bottom`);
    }
  } else {
    reasons.push('Main swell is coming from a direction this spot is sheltered from');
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

  score = Math.max(1, Math.min(5, score));
  if (extras.swellNote) reasons.push(extras.swellNote);
  if (buoyStale) reasons.push('Buoy data is out of date');

  return { rating: RATINGS[score - 1], score, confidence: 'Low', reasons };
}
