/**
 * Turns API data into the short phrases the screens show. Kept apart from the
 * components so the wording can be tested and changed in one place.
 */
import type { ClarityEstimate, Reading, Spot, SpotConditions } from './types';
import { timeHST } from './format';

/** Rough visibility range shown next to each clarity step. */
export const CLARITY_RANGE: Record<ClarityEstimate['rating'], string> = {
  Murky: 'under 5 ft',
  Poor: '5–15 ft',
  Fair: '15–30 ft',
  Good: '30–50 ft',
  Excellent: '50+ ft',
};

export type Effect = 'help' | 'hurt' | 'info';

/** Whether a clarity reason helps, hurts, or is just a caveat. */
export function reasonEffect(reason: string): Effect {
  const r = reason.toLowerCase();
  if (r.includes('not included') || r.includes('out of date')) return 'info';
  if (r.includes('little swell') || r.includes('sheltered')) return 'help';
  return 'hurt';
}

const WORDS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];

/** "south-facing" from the spot's exposure arc. */
export function facing(spot: Spot): string {
  const { from, to } = spot.exposure;
  const span = (to - from + 360) % 360;
  const mid = (from + span / 2) % 360;
  return `${WORDS[Math.round(mid / 45) % 8]}-facing`;
}

/** True when the swell shown came from a backup buoy, not the spot's own. */
export function usesBackupBuoy(c: SpotConditions): boolean {
  const r = c.swell.primary ?? c.swell.significant;
  return !!r && (!c.spot.buoyId || !r.source.name.includes(c.spot.buoyId));
}

/** Splits "4.6 ft @ 14 s from NW" into parts for the big swell tiles. */
export function swellParts(r: Reading | null): { height: string; detail: string; dirDeg: number | null } | null {
  if (!r || r.value == null) return null;
  const period = r.display.match(/@ (\d+) s/)?.[1];
  const dir = r.display.match(/from (\w+)/)?.[1];
  return {
    height: `${r.value.toFixed(1)} ft`,
    detail: [period && `${period} s`, dir].filter(Boolean).join(' · '),
    dirDeg: dir ? compassDeg(dir) : null,
  };
}

const COMPASS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
function compassDeg(c: string): number | null {
  const i = COMPASS.indexOf(c);
  return i < 0 ? null : i * 22.5;
}

/** "a" / "p" times used under the tide chart: "5:12a". */
export function shortTime(iso: string): string {
  return timeHST(iso).replace(' am', 'a').replace(' pm', 'p');
}
