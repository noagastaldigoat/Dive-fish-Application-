/**
 * Live check of every external feed: fetch, parse, and report what the
 * parser made of it plus a short raw excerpt. Used to verify parsers from a
 * deployment that has normal internet (the build container doesn't).
 *
 * Exposed at /api/feed-check on preview deployments only.
 */
import { fetchText } from './util.js';
import { parseSwanCsv, swanNow, swanUrl } from './feeds/swan.js';
import { WIND_STATIONS, parseGridWind, parseLatestObservation, parseObservationList, parsePoint } from './feeds/nws.js';
import { STREAM_GAUGES, flowUrl, parseFlow, runoffLevel } from './feeds/usgs.js';
import { SPOTS } from './spots.js';
import { parseAlerts } from './feeds/alerts.js';
import { fetchSurf } from './feeds/surf.js';
import { TIDE_STATIONS, fetchTidePredictions } from './feeds/tides.js';
import { SWELL_AREAS, parseSwellGrid, swellGridUrl } from './feeds/swellGrid.js';
import { fetchWindFile, windCell } from './feeds/windGrid.js';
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
    ...SWELL_AREAS.map((area) =>
      step(`swell map ${area}`, swellGridUrl(area, new Date(Math.floor(now.getTime() / 3_600_000) * 3_600_000).toISOString()), (raw) => {
        const g = parseSwellGrid(raw);
        return g && { time: g.time, bytes: raw.length, points: g.points.length, sample: g.points.slice(0, 3) };
      }),
    ),
    ...Object.keys(WIND_STATIONS).map((id) =>
      step(`nws obs ${id}${WIND_STATIONS[id].airport ? '' : ' (info)'}`, `https://api.weather.gov/stations/${id}/observations?limit=12`, (raw) => parseObservationList(raw), geo),
    ),
    step('nws latest PHOG (info)', 'https://api.weather.gov/stations/PHOG/observations/latest', (raw) => parseLatestObservation(raw), geo),
    step('nws alerts HI', 'https://api.weather.gov/alerts/active?area=HI', (raw) => parseAlerts(raw).map((a) => ({ event: a.event, headline: a.headline, summary: a.summary, ends: a.ends, zones: a.zones, polygons: a.polygons.length })), geo),
    step('nws alerts PH', 'https://api.weather.gov/alerts/active?area=PH', (raw) => parseAlerts(raw).map((a) => ({ event: a.event, ends: a.ends, zones: a.zones })), geo),
    step('nws point olowalu', `https://api.weather.gov/points/${olo.lat.toFixed(4)},${olo.lon.toFixed(4)}`, (raw) => parsePoint(raw), geo),
    ...Object.keys(STREAM_GAUGES).map((id) =>
      step(`usgs ${id}`, flowUrl(id, now), (raw) => {
        const f = parseFlow(raw, now);
        return f && { ...f, ...runoffLevel(f) };
      }, geo),
    ),
  ]);
  const surf = await fetchSurf(now);
  checks.push({ name: 'nws surf forecast (SRF), all islands', url: 'https://api.weather.gov/products/types/SRF/locations/HFO', ok: surf.status !== 'unavailable', ms: 0, parsed: surf.data, rawHead: surf.error ?? '' } as (typeof checks)[number]);
  const wind = await fetchWindFile(now);
  const first = wind.data?.at(wind.data.times[0]);
  checks.push({
    name: 'wind map (NDFD)', url: wind.source.url, ok: wind.status === 'ok', ms: 0, rawHead: wind.error ?? '',
    // The map's coming hour next to what each station last measured, in mph: [map, map gust, from], [measured, gust, from].
    parsed: first ? {
      times: wind.data!.times.length, first: first.time, bytes: first.data.length,
      stations: Object.fromEntries(Object.entries(WIND_STATIONS).map(([id, s]) => {
        const o = checks.find((c) => c.name.startsWith(`nws obs ${id}`))?.parsed as { speedMph: number | null; gustMph: number | null; directionDeg: number | null } | null | undefined;
        return [id, [windCell(first, s.lat, s.lon), o ? [o.speedMph, o.gustMph, o.directionDeg] : null]];
      })),
    } : null,
  } as (typeof checks)[number]);
  for (const id of Object.keys(TIDE_STATIONS)) {
    const t = await fetchTidePredictions(now, id);
    checks.push({ name: `noaa tides ${id}`, url: t.source.url, ok: t.status === 'ok', ms: 0, parsed: t.data?.slice(0, 4) ?? null, rawHead: t.error ?? '' } as (typeof checks)[number]);
  }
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
  const spots = [];
  // A few at a time: 67 spots at once would look like an attack to NWS.
  for (let i = 0; i < SPOTS.length; i += 8) spots.push(...(await Promise.all(
    SPOTS.slice(i, i + 8).map(async (s) => {
      const c = await buildConditions(s, now);
      return {
        spot: s.id,
        island: s.island,
        swellForecast: c.swell.forecast?.display ?? null,
        forecastHours: c.swell.forecastHours.length,
        windMeasured: c.wind.measured?.display ?? null,
        windForecast: c.wind.forecast?.display ?? null,
        windHours: c.wind.hours.length,
        runoff: c.runoff.reading?.display ?? c.runoff.note ?? null,
        surf: c.surf.now?.display ?? c.surf.note ?? null,
        surfPeriods: c.surf.periods.map((x) => `${x.label} ${x.display}`),
        tideStation: c.tide.source.name,
        nextTides: c.tide.next.map((t) => `${t.type} ${t.heightFt} ${t.time}`),
        clarity: c.clarity?.display ?? null,
        clarityReasons: c.clarity?.value?.reasons ?? [],
        claritySource: c.clarity?.source.name ?? null,
        alerts: c.alerts.items.map((a) => `${a.event} until ${a.ends}`),
        alertsStatus: c.alerts.status,
        warnings: c.warnings,
      };
    }),
  )));
  return { ranAt: now.toISOString(), checks, spots };
}
