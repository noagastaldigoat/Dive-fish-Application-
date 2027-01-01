/** Ordering and wording for Home and Favorites, from the server's outlook. */
import type { Activity, OutlookSlot, Rating, Spot, SpotConditions } from './types';
import { timeHST } from './format';

export type Sort = 'best' | 'wind' | 'surf' | 'name';
export const SORTS: { value: Sort; label: string }[] = [
  { value: 'best', label: 'Best first' },
  { value: 'wind', label: 'Least wind' },
  { value: 'surf', label: 'Smallest surf' },
  { value: 'name', label: 'A to Z' },
];

const POINTS: Record<Rating, number> = { Rough: 0, Fair: 1, Good: 2 };
const CLARITY = ['Murky', 'Poor', 'Fair', 'Good', 'Excellent'];

/** `key` is 'now' or the ISO time of a later slot. */
export const slotAt = (c: SpotConditions | undefined, key: string): OutlookSlot | undefined =>
  c?.outlook?.find((o) => (key === 'now' ? o.now : !o.now && o.time === key));

/** Higher is better; null when the spot can't be rated at that time. */
export function score(spot: Spot, o: OutlookSlot | undefined, mode: Activity): number | null {
  const r = o?.rating[mode];
  if (!o || !r) return null;
  const clarity = mode === 'dive' && o.clarity ? CLARITY.indexOf(o.clarity) * 10 : 0;
  // A boat-only spot shouldn't be the first suggestion over an equal shore spot.
  const boat = /offshore/i.test(spot.area) ? 8 : 0;
  return POINTS[r] * 100 + clarity - (o.wind?.mph ?? 0) - (o.surf?.hi ?? 0) * 2 - boat;
}

/** Missing numbers always go last. */
const byNumber = (a: number | null | undefined, b: number | null | undefined) => (a ?? Infinity) - (b ?? Infinity) || 0;

export function sortSpots(spots: Spot[], conds: Record<string, SpotConditions>, mode: Activity, key: string, sort: Sort): Spot[] {
  const o = (s: Spot) => slotAt(conds[s.id], key);
  const neg = (s: Spot) => {
    const v = score(s, o(s), mode);
    return v === null ? null : -v;
  };
  return [...spots].sort(
    (a, b) =>
      (sort === 'wind' ? byNumber(o(a)?.wind?.mph, o(b)?.wind?.mph) : sort === 'surf' ? byNumber(o(a)?.surf?.hi, o(b)?.surf?.hi) : 0) ||
      (sort === 'name' ? 0 : byNumber(neg(a), neg(b))) ||
      a.name.localeCompare(b.name),
  );
}

/** The best rating any of these spots gets at one time. */
export function bestRating(list: Spot[], conds: Record<string, SpotConditions>, mode: Activity, key: string): Rating | null {
  const all = list.flatMap((s) => slotAt(conds[s.id], key)?.rating[mode] ?? []);
  return all.sort((a, b) => POINTS[b] - POINTS[a])[0] ?? null;
}

const HST = -10 * 3_600_000;
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const hstDay = (ms: number) => Math.floor((ms + HST) / 86_400_000);
const hour = (iso: string) => timeHST(iso).replace(':00', '').toUpperCase();

/** "Now" or "1 PM", and "Today" or the weekday. */
export function slotLabel(o: Pick<OutlookSlot, 'time' | 'now'>, now = Date.now()): { top: string; day: string; spoken: string } {
  if (o.now) return { top: 'Now', day: 'Today', spoken: 'now' };
  const t = Date.parse(o.time);
  const day = hstDay(t) === hstDay(now) ? 'Today' : DAYS[new Date(t + HST).getUTCDay()];
  return { top: hour(o.time), day, spoken: `${day === 'Today' ? 'at ' : `${day} `}${hour(o.time)}` };
}

/** "North Shore", without the "(West)" style notes some areas carry. */
export const areaName = (s: Spot) => s.area.replace(/\s*\([^)]*\)/g, '').replace(/^Offshore,? /, '');
const theArea = (s: Spot) => {
  // Non-breaking spaces keep "West Maui" on one line of the headline.
  const a = areaName(s).replace(/ /g, '\u00a0');
  return /(Shore|Side|End)$/.test(a) ? `the\u00a0${a}` : a;
};

export function headline(best: Spot | undefined, o: OutlookSlot | undefined, mode: Activity, when: string): { title: string; text: string } {
  const r = o?.rating[mode];
  if (!best || !r) return { title: 'Not enough data to rank spots', text: 'Some sources are not answering. The readings we do have are below.' };
  if (r === 'Rough') return { title: `Rough everywhere ${when}`, text: 'Try another time, or wait for a better day.' };
  const clear = o.clarity === 'Good' || o.clarity === 'Excellent';
  const lead = mode === 'fish' ? 'Best for fishing:' : clear ? 'The clear side is' : 'Best bet is';
  return { title: `${lead} ${theArea(best)}`, text: `${best.name} looks ${r.toLowerCase()} ${when}.` };
}

/** The first later time the rating changes: "Turning fair around 1 PM." */
export function turning(c: SpotConditions | undefined, key: string, mode: Activity, now = Date.now()): string {
  const all = c?.outlook ?? [];
  const i = all.findIndex((o) => (key === 'now' ? o.now : o.time === key));
  const from = all[i]?.rating[mode];
  if (i < 0 || !from) return '';
  for (const o of all.slice(i + 1)) {
    const label = slotLabel(o, now);
    // Only within the same day: overnight is too far off to call a turn.
    if (hstDay(Date.parse(o.time)) !== hstDay(Date.parse(all[i].time)) || !o.rating[mode]) return '';
    if (o.rating[mode] !== from) return ` Turning ${o.rating[mode]!.toLowerCase()} around ${label.top}.`;
  }
  return '';
}

const SMALL_CRAFT = /small craft/i;
/**
 * The official alert to show beside a spot. Small craft advisories are about
 * boats and up most of the year, and an alert for other shores in the same
 * wide zone isn't about this spot, so only alerts behind a Rough rating count.
 */
export const spotAlert = (c: SpotConditions | undefined, r: Rating | null) =>
  r !== 'Rough' ? undefined : c?.alerts?.items.find((a) => !SMALL_CRAFT.test(a.event));

export const surfText = (o: OutlookSlot | undefined) => (!o?.surf ? '–' : o.surf.lo === o.surf.hi ? `${o.surf.hi}` : `${o.surf.lo}–${o.surf.hi}`);
export const CLARITY_FT = { Murky: '<5', Poor: '5–15', Fair: '15–30', Good: '30–50', Excellent: '50+' } as const;
