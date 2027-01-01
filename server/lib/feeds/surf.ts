/**
 * NWS Honolulu Surf Zone Forecast (product SRF): the official surf height
 * forecast for each island, by shore direction, issued twice a day.
 *
 *   /products/types/SRF/locations/HFO   list, newest first
 *   /products/<id>                      productText
 *
 * Why we need it: on 2026-12-08 a 30-40 ft north-shore surf warning was in
 * effect while the SWAN wave model at Kanahā's entry point showed 2.5 ft.
 * SWAN is significant wave height in the water (after the reef has broken the
 * waves up); the SRF is breaking-wave FACE height on the exposed shore, which
 * is what locals mean by "surf" and what decides whether you go in. The app
 * shows both, clearly labelled.
 *
 * The Maui block looks like this (columns = forecast periods):
 *
 *   Maui-
 *   ...
 *                         Tonight                    Tuesday
 *   Shores                  Surf                       Surf
 *                        PM     AM                  AM     PM
 *   North Facing       30-40  30-40               25-35  25-35
 *   West Facing          5-7    5-7                 5-7    4-6
 */
import type { FeedResult, Source } from '../types.js';
import { SURF_TABLES, type SurfTable } from '../islands.js';
import { fetchText } from '../util.js';

const API = 'https://api.weather.gov';
export type Shore = 'North' | 'West' | 'South' | 'East';
export const SHORES: Shore[] = ['North', 'West', 'South', 'East'];
/** Issued around 3-4 AM and 3-4 PM; past this the latest issue was missed. */
export const SURF_STALE_HOURS = 18;

export interface SurfRange {
  lo: number;
  hi: number;
}

export interface SurfForecast {
  issuedAt: string;
  /** Column labels, in order: "Tonight PM", "Tonight AM", "Tuesday AM", … */
  periods: string[];
  /** Surf range for each period, per shore (only shores NWS listed). */
  shores: Partial<Record<Shore, (SurfRange | null)[]>>;
}

/** One issue of the statewide forecast: a table per island (two for Hawaiʻi Island). */
export interface SurfBulletin {
  issuedAt: string;
  tables: Partial<Record<SurfTable, SurfForecast>>;
}

export function surfSource(): Source {
  return { name: 'NWS Honolulu surf forecast', url: 'https://www.weather.gov/hfo/SRF' };
}

function range(tok: string): SurfRange | null {
  const m = /^(\d+)(?:-(\d+))?$/.exec(tok);
  if (!m) return null;
  const lo = Number(m[1]);
  return { lo, hi: m[2] ? Number(m[2]) : lo };
}

/** Every island table in the statewide text. Null if none could be read. */
export function parseSurfBulletin(text: string, issuedAt: string): SurfBulletin | null {
  const tables: SurfBulletin['tables'] = {};
  for (const t of SURF_TABLES) {
    const fc = parseSurfText(text, issuedAt, t);
    if (fc) tables[t] = fc;
  }
  return Object.keys(tables).length ? { issuedAt, tables } : null;
}

/** Pull one island's table out of the statewide SRF text. Null if it isn't there. */
export function parseSurfText(text: string, issuedAt: string, island: SurfTable = 'Maui'): SurfForecast | null {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((l) => l.trim() === `${island}-`);
  if (start === -1) return null;
  const endRel = lines.slice(start).findIndex((l) => l.trim() === '$$');
  const block = lines.slice(start, endRel === -1 ? undefined : start + endRel);

  const halves = block.find((l) => /^\s*(AM|PM)(\s+(AM|PM))+\s*$/.test(l));
  const hi = halves ? block.indexOf(halves) : -1;
  // The day names sit two lines above the AM/PM row ("Tonight   Tuesday").
  const days = hi >= 2 ? block.slice(Math.max(0, hi - 3), hi).reverse().find((l) => l.trim() && !/Shores|Surf|_{5,}/.test(l)) : undefined;
  const halfTok = halves ? halves.trim().split(/\s+/) : [];
  const dayTok = days ? days.trim().split(/\s{2,}/) : [];
  const periods = halfTok.map((h, i) => {
    const d = dayTok[Math.floor(i / 2)];
    return d ? `${d} ${h}` : h;
  });

  const shores: SurfForecast['shores'] = {};
  for (const l of block) {
    const m = /^\s*(North|West|South|East) Facing\s+(.+)$/.exec(l);
    if (!m) continue;
    shores[m[1] as Shore] = m[2].trim().split(/\s+/).map(range);
  }
  if (!Object.keys(shores).length) return null;
  return { issuedAt, periods, shores };
}

/**
 * The current period's surf for a spot that faces several shore directions:
 * the biggest of them (safer to over- than under-state surf).
 */
export function surfForShores(fc: SurfForecast, shores: Shore[], col = 0): { shore: Shore; range: SurfRange } | null {
  let best: { shore: Shore; range: SurfRange } | null = null;
  for (const sh of shores) {
    const r = fc.shores[sh]?.[col];
    if (r && (!best || r.hi > best.range.hi)) best = { shore: sh, range: r };
  }
  return best;
}

const geoJson = { accept: 'application/ld+json' };

export async function fetchSurf(now = new Date()): Promise<FeedResult<SurfBulletin>> {
  const source = surfSource();
  const fetchedAt = now.toISOString();
  try {
    const list = JSON.parse(await fetchText(`${API}/products/types/SRF/locations/HFO`, 8000, geoJson)) as {
      '@graph'?: { '@id': string }[];
    };
    const latest = list['@graph']?.[0]?.['@id'];
    if (!latest) return { status: 'unavailable', data: null, source, fetchedAt, error: 'No SRF issued' };
    const p = JSON.parse(await fetchText(latest, 8000, geoJson)) as { productText?: string; issuanceTime?: string };
    const issuedAt = p.issuanceTime ? new Date(p.issuanceTime).toISOString() : fetchedAt;
    const fc = parseSurfBulletin(p.productText ?? '', issuedAt);
    if (!fc) return { status: 'unavailable', data: null, source, fetchedAt, error: 'No island tables in SRF' };
    const age = (now.getTime() - Date.parse(issuedAt)) / 3_600_000;
    return { status: age > SURF_STALE_HOURS ? 'stale' : 'ok', data: fc, source, fetchedAt };
  } catch (e) {
    return { status: 'unavailable', data: null, source, fetchedAt, error: (e as Error).message };
  }
}
