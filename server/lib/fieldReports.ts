/**
 * Field-check reports → rows for the `field_reports` table.
 *
 * The phase 7 field-check page (project files, field-check/index.html) makes
 * a short text that testers paste into a message, e.g.
 *
 *   FIELD CHECK · Olowalu · 2026-12-15 09:30 · Diving
 *   App said: clarity Good, surf 1–2 ft, wind 8 mph ENE, tide Low 10:14a
 *   Saw: clarity Fair (~25 ft), waves 1 ft, wind Light ripples, tide Rising (turned ~10:05), water Clear blue
 *   Notes: slight surge at the drop-off
 *   From: Kai
 *
 * Times on the page are Hawaii local time. The reporter's name is turned
 * into a short code and dropped from the stored text: names never reach
 * the database.
 */
import { createHash } from 'node:crypto';
import { SPOTS } from './spots.js';

export interface FieldReportRow {
  spot_id: string;
  observed_at: string;
  activity: 'dive' | 'fish' | 'shore' | null;
  clarity: number | null;
  visibility_ft: number | null;
  wave_ft: number | null;
  wind_on_water: 'glassy' | 'ripples' | 'some-whitecaps' | 'lots-whitecaps' | null;
  tide: 'rising' | 'falling' | 'slack' | null;
  tide_turn_at: string | null;
  water_color: 'clear-blue' | 'green-hazy' | 'brown' | null;
  app_said: { clarity: string | null; surf: string | null; wind: string | null; tide: string | null } | null;
  notes: string | null;
  reporter_code: string | null;
  source: 'field-check' | 'app' | 'import';
  raw: string;
}

const HST_MS = 10 * 3_600_000;
const CLARITY = ['murky', 'poor', 'fair', 'good', 'excellent'];
const WIND: Record<string, FieldReportRow['wind_on_water']> = {
  glassy: 'glassy',
  'light ripples': 'ripples',
  'some whitecaps': 'some-whitecaps',
  'lots of whitecaps': 'lots-whitecaps',
};
const TIDE: Record<string, FieldReportRow['tide']> = { rising: 'rising', falling: 'falling', 'slack / turning': 'slack' };
const WATER: Record<string, FieldReportRow['water_color']> = {
  'clear blue': 'clear-blue',
  'green / hazy': 'green-hazy',
  'brown near shore': 'brown',
};
const ACTIVITY: Record<string, FieldReportRow['activity']> = { diving: 'dive', fishing: 'fish', 'looking from shore': 'shore' };

/** Lowercase, no diacritics or ʻokina, for matching spot names. */
const fold = (s: string) =>
  s.normalize('NFD').replace(/[\u0300-\u036f\u02bb\u2018\u2019']/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

export function spotIdFromName(name: string): string | null {
  const n = fold(name);
  const hit = SPOTS.find((s) => fold(s.name) === n || s.id === n) ?? SPOTS.find((s) => fold(s.name).startsWith(n) || n.startsWith(fold(s.name)));
  return hit?.id ?? null;
}

/** Stable, non-reversible tester code from a name ("Kai" → "t-3f9a1c"). */
export function reporterCode(name: string): string | null {
  const n = fold(name);
  return n ? `t-${createHash('sha256').update(n).digest('hex').slice(0, 6)}` : null;
}

/** "2026-12-15 09:30" Hawaii time → ISO UTC. */
function hstToIso(local: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})$/.exec(local.trim());
  if (!m) return null;
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) + HST_MS).toISOString();
}

const field = (line: string, name: string) => {
  const m = new RegExp(`(?:^|, )${name} (.*?)(?=, (?:clarity|surf|wind|tide|waves|water) |$)`).exec(line);
  const v = m?.[1].trim();
  return !v || v === '?' ? null : v;
};

export type ParseResult = { ok: true; row: FieldReportRow } | { ok: false; error: string; text: string };

export function parseFieldCheck(text: string, source: FieldReportRow['source'] = 'field-check'): ParseResult {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const head = lines.find((l) => /^FIELD CHECK\b/i.test(l));
  const fail = (error: string): ParseResult => ({ ok: false, error, text });
  if (!head) return fail('No "FIELD CHECK" line');
  const parts = head.split('·').map((p) => p.trim());
  const spotId = spotIdFromName(parts[1] ?? '');
  if (!spotId) return fail(`Unknown spot "${parts[1] ?? ''}"`);
  const observedAt = hstToIso(parts[2] ?? '');
  if (!observedAt) return fail(`Unreadable time "${parts[2] ?? ''}"`);
  const activity = ACTIVITY[fold(parts[3] ?? '')] ?? null;

  const said = lines.find((l) => /^App said:/i.test(l))?.replace(/^App said:\s*/i, '') ?? null;
  const saw = lines.find((l) => /^Saw:/i.test(l))?.replace(/^Saw:\s*/i, '') ?? '';
  const notes = lines.find((l) => /^Notes:/i.test(l))?.replace(/^Notes:\s*/i, '') ?? null;
  const from = lines.find((l) => /^From:/i.test(l))?.replace(/^From:\s*/i, '') ?? '';

  const clarityText = field(saw, 'clarity');
  const clarityWord = clarityText?.split(/\s|\(/)[0].toLowerCase() ?? '';
  const clarity = CLARITY.indexOf(clarityWord) + 1 || null;
  const vis = /~\s*(\d+(?:\.\d+)?)\s*ft/.exec(clarityText ?? '');
  const waves = /(\d+(?:\.\d+)?)/.exec(field(saw, 'waves') ?? '');
  const tideText = field(saw, 'tide') ?? '';
  const turn = /turned ~\s*(\d{1,2}):(\d{2})/.exec(tideText);
  const day = (parts[2] ?? '').trim().slice(0, 10);

  const row: FieldReportRow = {
    spot_id: spotId,
    observed_at: observedAt,
    activity,
    clarity,
    visibility_ft: vis ? Number(vis[1]) : null,
    wave_ft: waves ? Number(waves[1]) : null,
    wind_on_water: WIND[fold(field(saw, 'wind') ?? '')] ?? null,
    tide: TIDE[fold(tideText.replace(/\(.*\)/, ''))] ?? null,
    tide_turn_at: turn ? hstToIso(`${day} ${turn[1].padStart(2, '0')}:${turn[2]}`) : null,
    water_color: WATER[fold(field(saw, 'water') ?? '')] ?? null,
    app_said: said
      ? { clarity: field(said, 'clarity'), surf: field(said, 'surf'), wind: field(said, 'wind'), tide: field(said, 'tide') }
      : null,
    notes,
    reporter_code: reporterCode(from),
    source,
    // The original message without the reporter's name.
    raw: lines.filter((l) => !/^From:/i.test(l)).join('\n'),
  };
  if (!row.clarity && row.visibility_ft === null && row.wave_ft === null && !row.wind_on_water && !row.water_color) {
    return fail('Nothing observed (no clarity, waves, wind or water colour)');
  }
  return { ok: true, row };
}

/** Split a pasted batch of messages into single reports. */
export function splitReports(text: string): string[] {
  return text
    .split(/(?=^FIELD CHECK\b)/im)
    .map((t) => t.trim())
    .filter((t) => /^FIELD CHECK\b/i.test(t));
}

const lit = (v: unknown): string =>
  v === null || v === undefined
    ? 'null'
    : typeof v === 'number'
      ? String(v)
      : typeof v === 'object'
        ? `'${JSON.stringify(v).replace(/'/g, "''")}'::jsonb`
        : `'${String(v).replace(/'/g, "''")}'`;

const COLS: (keyof FieldReportRow)[] = [
  'spot_id', 'observed_at', 'activity', 'clarity', 'visibility_ft', 'wave_ft', 'wind_on_water', 'tide',
  'tide_turn_at', 'water_color', 'app_said', 'notes', 'reporter_code', 'source', 'raw',
];

/** One INSERT for the rows; re-running it adds nothing (dedupe index). */
export function toInsertSql(rows: FieldReportRow[]): string {
  if (!rows.length) return '';
  const values = rows.map((r) => `  (${COLS.map((c) => lit(r[c])).join(', ')})`).join(',\n');
  return `insert into public.field_reports (${COLS.join(', ')}) values\n${values}\non conflict do nothing;\n`;
}
