/**
 * NWS Honolulu watches, warnings and advisories (api.weather.gov/alerts).
 *
 *   /alerts/active?area=HI   land zones (HIZ…) and counties (HIC…): High Surf,
 *                            Wind, Flood, Flash Flood, Tsunami, Brown Water…
 *   /alerts/active?area=PH   Hawaiian coastal waters (PHZ…): Small Craft,
 *                            Gale, Marine Weather Statements…
 *
 * One fetch covers every spot; each spot then picks the alerts for its own
 * zones (see Spot.alertZones). Why not /alerts/active?point=lat,lon: several
 * spot entry points sit just offshore, in a marine zone, and a point query
 * there misses the High Surf Advisory issued for the shore next to it.
 *
 * Most Hawaii alerts are zone-based (no geometry). A few (Flash Flood
 * Warnings) carry a polygon; those only apply to a spot that is inside or
 * within POLYGON_NEAR_KM of it, so a flood warning on the far side of the
 * island doesn't light up every spot in the county.
 */
import type { AlertLevel, FeedResult, NwsAlert, Source } from '../types.js';
import { distanceKm, fetchText } from '../util.js';

const API = 'https://api.weather.gov';
/** A spot this close to a warning polygon (coast vs. stream mouth) counts as inside. */
export const POLYGON_NEAR_KM = 3;

export function alertsSource(): Source {
  return { name: 'NWS Honolulu alerts', url: 'https://www.weather.gov/hfo/' };
}

type Ring = [number, number][]; // [lon, lat]
interface Geometry {
  type: string;
  coordinates: unknown;
}
interface Feature {
  id?: string;
  geometry: Geometry | null;
  properties: Record<string, unknown>;
}

/** An alert as parsed, before matching it to a spot. */
export interface ParsedAlert extends NwsAlert {
  zones: string[];
  polygons: Ring[];
}

export function alertLevel(event: string): AlertLevel {
  if (/warning|emergency/i.test(event)) return 'warning';
  if (/watch/i.test(event)) return 'watch';
  if (/advisory/i.test(event)) return 'advisory';
  return 'statement';
}

const LEVEL_ORDER: Record<AlertLevel, number> = { warning: 0, watch: 1, advisory: 2, statement: 3 };

/** "* WHAT...For north facing shores, surf 14 to 18 feet." → that sentence. */
function whatLine(description: string | undefined): string | null {
  if (!description) return null;
  const m = /\*\s*WHAT\.\.\.([\s\S]*?)(?:\n\s*\n|\n\*|$)/.exec(description);
  const text = (m ? m[1] : description).replace(/\s+/g, ' ').trim();
  return text ? text.slice(0, 400) : null;
}

function polygonsOf(g: Geometry | null): Ring[] {
  if (!g) return [];
  if (g.type === 'Polygon') return [(g.coordinates as Ring[])[0]];
  if (g.type === 'MultiPolygon') return (g.coordinates as Ring[][]).map((p) => p[0]);
  return [];
}

function str(v: unknown): string | null {
  return typeof v === 'string' && v ? v : null;
}

export function parseAlerts(json: string): ParsedAlert[] {
  const feats = (JSON.parse(json) as { features?: Feature[] }).features ?? [];
  const out: ParsedAlert[] = [];
  for (const f of feats) {
    const p = f.properties ?? {};
    // Tests and exercises go out with status "Test"/"Exercise"; cancellations
    // are messageType "Cancel". None of them mean danger at the beach.
    if (p.status !== 'Actual' || p.messageType === 'Cancel') continue;
    const event = str(p.event);
    if (!event) continue;
    const params = (p.parameters ?? {}) as Record<string, unknown>;
    const nwsHeadline = Array.isArray(params.NWSheadline) ? str(params.NWSheadline[0]) : null;
    const geocode = (p.geocode ?? {}) as { UGC?: string[] };
    const zones = Array.isArray(geocode.UGC)
      ? geocode.UGC
      : ((p.affectedZones as string[] | undefined) ?? []).map((u) => u.split('/').pop() ?? '');
    const iso = (v: unknown) => (str(v) ? new Date(v as string).toISOString() : null);
    out.push({
      id: str(p.id) ?? str(f.id) ?? `${event}-${str(p.sent)}`,
      event,
      level: alertLevel(event),
      severity: str(p.severity) ?? 'Unknown',
      headline: nwsHeadline ? sentenceCase(nwsHeadline) : str(p.headline) ?? event,
      summary: whatLine(str(p.description) ?? undefined),
      instruction: str(p.instruction)?.replace(/\s+/g, ' ').trim() ?? null,
      areas: str(p.areaDesc) ?? '',
      starts: iso(p.onset) ?? iso(p.effective),
      // "ends" is when the hazard ends; "expires" is only when this message
      // will be replaced, often hours earlier.
      ends: iso(p.ends) ?? iso(p.expires),
      sentAt: iso(p.sent),
      url: alertsSource().url,
      zones: zones.filter(Boolean),
      polygons: polygonsOf(f.geometry),
    });
  }
  return out;
}

/** "HIGH SURF ADVISORY NOW IN EFFECT UNTIL 6 PM HST SATURDAY" → "High surf advisory now in effect until 6 PM HST Saturday". */
export function sentenceCase(s: string): string {
  const keep = new Set(['HST', 'AM', 'PM', 'NWS', 'UTC']);
  const days = /^(MONDAY|TUESDAY|WEDNESDAY|THURSDAY|FRIDAY|SATURDAY|SUNDAY)$/;
  const words = s
    .toLowerCase()
    .split(' ')
    .map((w) => {
      const up = w.toUpperCase();
      if (keep.has(up)) return up;
      if (days.test(up)) return w[0].toUpperCase() + w.slice(1);
      return w;
    });
  const out = words.join(' ');
  return out.charAt(0).toUpperCase() + out.slice(1);
}

function pointInRing(lat: number, lon: number, ring: Ring): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Inside the polygon, or within `km` of one of its corners or edges' midpoints. */
export function nearPolygon(lat: number, lon: number, ring: Ring, km = POLYGON_NEAR_KM): boolean {
  if (pointInRing(lat, lon, ring)) return true;
  for (let i = 0; i < ring.length; i++) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[(i + 1) % ring.length];
    // Sample each edge every ~0.5 km; Hawaii warning polygons are small.
    const steps = Math.max(1, Math.ceil(distanceKm(y1, x1, y2, x2) / 0.5));
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      if (distanceKm(lat, lon, y1 + (y2 - y1) * t, x1 + (x2 - x1) * t) <= km) return true;
    }
  }
  return false;
}

/**
 * The alerts that apply to a spot right now or later, most serious first.
 * Polygon alerts match by distance; the rest by zone.
 */
export function alertsForSpot(all: ParsedAlert[], spot: { lat: number; lon: number; alertZones: string[] }, now: Date): NwsAlert[] {
  const zones = new Set(spot.alertZones);
  const t = now.getTime();
  const seen = new Set<string>();
  const hits: NwsAlert[] = [];
  for (const a of all) {
    if (a.ends && Date.parse(a.ends) <= t) continue;
    const match = a.polygons.length
      ? a.polygons.some((r) => nearPolygon(spot.lat, spot.lon, r))
      : a.zones.some((z) => zones.has(z));
    if (!match) continue;
    // NWS can have an "Update" and a new "Alert" for the same hazard active at once.
    const key = `${a.event}|${a.ends}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const { zones: _z, polygons: _p, ...pub } = a;
    hits.push(pub);
  }
  // Warnings first; within a level, shore alerts (surf, wind, flood) before
  // coastal-water ones (small craft), then by start time.
  const water = new Set(all.filter((a) => a.zones.length && a.zones.every((z) => z.startsWith('PHZ'))).map((a) => a.id));
  return hits.sort(
    (a, b) =>
      LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level] ||
      Number(water.has(a.id)) - Number(water.has(b.id)) ||
      (a.starts ?? '').localeCompare(b.starts ?? ''),
  );
}

const geoJson = { accept: 'application/geo+json' };

/** Both Hawaii land and coastal-water alerts, in one result. */
export async function fetchAlerts(now = new Date()): Promise<FeedResult<ParsedAlert[]>> {
  const source = alertsSource();
  const fetchedAt = now.toISOString();
  try {
    const [land, water] = await Promise.all([
      fetchText(`${API}/alerts/active?area=HI`, 8000, geoJson),
      fetchText(`${API}/alerts/active?area=PH`, 8000, geoJson),
    ]);
    return { status: 'ok', data: [...parseAlerts(land), ...parseAlerts(water)], source, fetchedAt };
  } catch (e) {
    return { status: 'unavailable', data: null, source, fetchedAt, error: (e as Error).message };
  }
}
