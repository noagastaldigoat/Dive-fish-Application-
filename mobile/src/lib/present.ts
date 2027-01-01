/**
 * Turns API data into the short phrases the screens show. Kept apart from the
 * components so the wording can be tested and changed in one place.
 */
import type { ClarityEstimate, Reading, Spot, SpotConditions, TideEvent } from './types';
import { ageLabel, timeHST } from './format';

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

/** Short area name for filters and cards: "West", "South", "North", "East". */
export function region(spot: Spot): 'West' | 'South' | 'North' | 'East' {
  const a = spot.area.toLowerCase();
  if (a.includes('west')) return 'West';
  if (a.includes('south')) return 'South';
  if (a.includes('east')) return 'East';
  return 'North';
}

/** True when the swell shown came from a backup buoy, not the spot's own. */
export function usesBackupBuoy(c: SpotConditions): boolean {
  const r = c.swell.primary ?? c.swell.significant;
  return !!r && (!c.spot.buoyId || !r.source.name.includes(c.spot.buoyId));
}

export type SpotStatus = { tone: 'ok' | 'warn' | 'alert' | 'danger'; text: string };

/** The little status chip on each spot card. */
export function spotStatus(c: SpotConditions): SpotStatus {
  // An official alert outranks any data-freshness note.
  const top = c.alerts?.items[0];
  if (top) {
    const more = c.alerts.items.length > 1 ? ` +${c.alerts.items.length - 1}` : '';
    return { tone: top.level === 'warning' ? 'danger' : 'alert', text: `${top.event}${more}` };
  }
  const r = c.swell.primary ?? c.swell.significant;
  // With the wave model at the spot up, a missing local buoy is routine
  // (both Maui buoys have been offline since 2024-2026), not news.
  const model = c.swell.forecast && !c.swell.forecast.stale;
  if (!r && !model) return { tone: 'warn', text: 'No swell data' };
  if (r && !model && r.stale) return { tone: 'warn', text: `Buoy ${ageLabel(r.ageHours).replace(' ago', '')} old` };
  if (r && !model && usesBackupBuoy(c)) return { tone: 'warn', text: 'Backup buoy' };
  const others = model ? c.warnings.filter((w) => !/shown for reference only/.test(w)) : c.warnings;
  if (others.length) return { tone: 'warn', text: 'Check sources' };
  return { tone: 'ok', text: 'All data live' };
}

/**
 * The wave number for a spot card: the NWS surf forecast for its shore if we
 * have it (what locals go by), else the wave model at the spot, else a buoy
 * (only if it is the spot's own).
 */
export function cardWaves(c: SpotConditions): { label: string; value: string } {
  const surf = c.surf?.now;
  if (surf && !surf.stale) return { label: 'Surf', value: surf.display };
  if (c.swell.forecast) return { label: 'Swell', value: shortSwell(c.swell.forecast) };
  const r = c.swell.primary ?? c.swell.significant;
  if (r && !usesBackupBuoy(c)) return { label: 'Swell', value: shortSwell(r) };
  return { label: 'Swell', value: '–' };
}

/** "2.6 ft SSW" for compact stat grids. */
export function shortSwell(r: Reading | null): string {
  if (!r || r.value == null) return '–';
  const dir = r.display.match(/from (\w+)/)?.[1];
  return `${r.value.toFixed(1)} ft${dir ? ` ${dir}` : ''}`;
}

/** "High 11:48" for compact stat grids. */
export function nextTideShort(next: TideEvent[]): string {
  const e = next[0];
  if (!e) return '–';
  return `${e.type === 'high' ? 'High' : 'Low'} ${timeHST(e.time).replace(/ (am|pm)$/, '')}`;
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
