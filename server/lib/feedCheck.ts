/**
 * Live check of every external feed: fetch, parse, and report what the
 * parser made of it plus a short raw excerpt. Used to verify parsers from a
 * deployment that has normal internet (the build container doesn't).
 *
 * Exposed at /api/feed-check on preview deployments only.
 */
import { fetchText } from './util.js';
import { parseSwanCsv, swanNow, swanUrl } from './feeds/swan.js';
import { parseGridWind, parseLatestObservation, parseObservationList, parsePoint } from './feeds/nws.js';
import { STREAM_GAUGES, flowUrl, parseFlow, runoffLevel } from './feeds/usgs.js';
import { SPOTS } from './spots.js';
import { buildConditions } from './conditions.js';

const geo = { accept: 'application/geo+json' };

async function step(name: string, url: string, fn: (raw: string) => unknown, headers: Record<string, string> = {}) {
  const t0 = Date.now();
  let raw = '';
  try {
    raw = await fetchText(url, 20_000, headers);
    return { name, url, ok: true, ms: Date.now() - t0, parsed: fn(raw), rawHead: raw.slice(0, 1500) };
  } catch (e) {
    return { name, url, ok: false, ms: Date.now() - t0, error: (e as Error).message, rawHead: raw.slice(0, 1500) };
  }
}

export async function runFeedCheck(now = new Date()) {
  const olo = { lat: 20.809, lon: -156.622 };
  const checks = await Promise.all([
    step('swan olowalu', swanUrl(olo.lat, olo.lon, now), (raw) => {
      const fc = parseSwanCsv(raw, olo.lat, olo.lon);
      return fc && { cell: [fc.lat, fc.lon, fc.distanceKm], hours: fc.hours.length, first: fc.hours[0], now: swanNow(fc, now), last: fc.hours.at(-1) };
    }),
    ...['PHOG', 'PHJH'].flatMap((id) => [
      step(`nws obs ${id}`, `https://api.weather.gov/stations/${id}/observations?limit=12`, (raw) => parseObservationList(raw), geo),
      // Diagnostic only: what /latest says about wind.
      step(`nws latest ${id} (info)`, `https://api.weather.gov/stations/${id}/observations/latest`, (raw) => {
        const p = JSON.parse(raw).properties ?? {};
        return { parsed: parseLatestObservation(raw), timestamp: p.timestamp, windSpeed: p.windSpeed, windGust: p.windGust, windDirection: p.windDirection };
      }, geo),
    ]),
    step('nws stations near Maui (info)', 'https://api.weather.gov/stations?state=HI&limit=500', (raw) =>
      (JSON.parse(raw).features ?? [])
        .map((f: { properties: { stationIdentifier: string; name: string }; geometry: { coordinates: [number, number] } }) => ({
          id: f.properties.stationIdentifier, name: f.properties.name, lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1],
        }))
        .filter((s: { lat: number; lon: number }) => s.lat > 20.5 && s.lat < 21.1 && s.lon > -156.75 && s.lon < -155.95),
    geo),
    step('nws point olowalu', `https://api.weather.gov/points/${olo.lat.toFixed(4)},${olo.lon.toFixed(4)}`, (raw) => parsePoint(raw), geo),
    ...Object.keys(STREAM_GAUGES).map((id) =>
      step(`usgs ${id}`, flowUrl(id, now), (raw) => {
        const f = parseFlow(raw, now);
        return f && { ...f, ...runoffLevel(f) };
      }, geo),
    ),
  ]);
  const point = checks.find((c) => c.name === 'nws point olowalu');
  const gridUrl = point?.ok ? (point.parsed as { forecastGridData: string }).forecastGridData : null;
  if (gridUrl) {
    checks.push(
      await step('nws grid olowalu', gridUrl, (raw) => {
        const fc = parseGridWind(raw);
        return { updatedAt: fc.updatedAt, hours: fc.hours.length, first: fc.hours.slice(0, 3) };
      }, geo),
    );
  }
  // End to end, every spot, live feeds.
  const spots = await Promise.all(
    SPOTS.map(async (s) => {
      const c = await buildConditions(s, now);
      return {
        spot: s.id,
        swellForecast: c.swell.forecast?.display ?? null,
        forecastHours: c.swell.forecastHours.length,
        windMeasured: c.wind.measured?.display ?? null,
        windForecast: c.wind.forecast?.display ?? null,
        windHours: c.wind.hours.length,
        runoff: c.runoff.reading?.display ?? c.runoff.note ?? null,
        clarity: c.clarity?.display ?? null,
        claritySource: c.clarity?.source.name ?? null,
        warnings: c.warnings,
      };
    }),
  );
  return { ranAt: now.toISOString(), checks, spots };
}
