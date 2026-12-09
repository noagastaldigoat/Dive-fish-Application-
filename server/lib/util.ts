export const M_TO_FT = 3.28084;

const COMPASS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];

export function degToCompass(deg: number): string {
  return COMPASS[Math.round(((deg % 360) + 360) % 360 / 22.5) % 16];
}

export function compassToDeg(c: string): number | null {
  const i = COMPASS.indexOf(c.toUpperCase());
  return i === -1 ? null : i * 22.5;
}

export function ageHours(iso: string | null, now: Date): number | null {
  if (!iso) return null;
  return Math.round(((now.getTime() - new Date(iso).getTime()) / 3_600_000) * 10) / 10;
}

/** "2026-11-27 22:00" (UTC, as NOAA returns with time_zone=gmt) → ISO. */
export function noaaGmtToIso(t: string): string {
  return new Date(t.replace(' ', 'T') + ':00Z').toISOString();
}

/** Is `deg` inside the arc from → to (clockwise, wrapping through north)? */
export function inArc(deg: number, from: number, to: number): boolean {
  const d = ((deg % 360) + 360) % 360;
  return from <= to ? d >= from && d <= to : d >= from || d <= to;
}

export const APP_SITE = 'dive-fish-application-server.vercel.app';

/**
 * User-Agent sent to every data provider. NWS requires apps to identify
 * themselves and asks for a website and contact email, e.g.
 * "(myweatherapp.com, contact@myweatherapp.com)". The email comes from
 * CONTACT_EMAIL so it can be set on Vercel without a code change.
 */
export function userAgent(email = process.env.CONTACT_EMAIL?.trim()): string {
  return `maui-conditions-app/0.1 (${APP_SITE}${email ? `, ${email}` : ''})`;
}

export async function fetchText(url: string, timeoutMs = 8000, headers: Record<string, string> = {}): Promise<string> {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(timeoutMs),
    headers: { 'User-Agent': userAgent(), ...headers },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${new URL(url).host}`);
  return res.text();
}

/** Great-circle distance in km. */
export function distanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const r = (d: number) => (d * Math.PI) / 180;
  const a = Math.sin(r(lat2 - lat1) / 2) ** 2 + Math.cos(r(lat1)) * Math.cos(r(lat2)) * Math.sin(r(lon2 - lon1) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(a));
}
