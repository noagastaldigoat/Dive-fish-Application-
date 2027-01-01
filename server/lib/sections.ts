/**
 * Builders for the newer conditions sections: swell forecast (PacIOOS SWAN),
 * wind (NWS) and stream runoff (USGS). Kept apart from conditions.ts so each
 * section's labelling rules live in one place and are easy to test.
 *
 * Same product rules as everywhere else: each value says what kind of number
 * it is, its source and its time, and a missing feed yields null plus a short
 * reason, never a thrown error.
 */
import type { FeedResult, ForecastHour, Reading, RunoffSection, Spot, WindSection } from './types.js';
import type { BuoyObservation } from './feeds/ndbc.js';
import { swanNow, type SwanForecast, type SwanHour } from './feeds/swan.js';
import { WIND_STATIONS, WIND_STALE_HOURS, WIND_STATION_MAX_KM, type WindForecast, type WindObservation } from './feeds/nws.js';
import { STREAM_GAUGES, runoffLevel, type StreamFlow } from './feeds/usgs.js';
import { M_TO_FT, ageHours, degToCompass, distanceKm } from './util.js';

const HOUR = 3_600_000;
export const SWELL_FORECAST_HOURS = 72;
export const WIND_FORECAST_HOURS = 48;
/** NWS Honolulu updates the grid several times a day; older than this is stale. */
export const WIND_FORECAST_STALE_HOURS = 12;

// ---- Swell forecast ------------------------------------------------------

function swellText(heightM: number | null, periodS: number | null, dirDeg: number | null): string {
  if (heightM === null) return 'No data';
  const parts = [`${(heightM * M_TO_FT).toFixed(1)} ft`];
  if (periodS !== null) parts.push(`@ ${Math.round(periodS)} s`);
  if (dirDeg !== null) parts.push(`from ${degToCompass(dirDeg)}`);
  return parts.join(' ');
}

const ft = (m: number | null) => (m === null ? null : Math.round(m * M_TO_FT * 10) / 10);

/** The SWAN hour in the shape the clarity estimate expects. */
export function swanAsObservation(h: SwanHour): BuoyObservation {
  const dir = h.peakDirectionDeg ?? h.meanDirectionDeg;
  const period = h.peakPeriodS ?? h.meanPeriodS;
  return {
    observedAt: h.time,
    waveHeightM: h.heightM,
    dominantPeriodS: period,
    meanDirectionDeg: h.meanDirectionDeg,
    swell: { heightM: h.heightM, periodS: period, directionDeg: dir },
    windWave: null,
    waterTempC: null,
  };
}

export function buildSwellForecast(feed: FeedResult<SwanForecast>, now: Date): { forecast: Reading | null; forecastHours: ForecastHour[] } {
  const fc = feed.data;
  if (!fc) return { forecast: null, forecastHours: [] };
  const cur = swanNow(fc, now);
  const where = fc.distanceKm > 0.3 ? ` Model point is ${fc.distanceKm} km from the spot entry.` : '';
  const forecast: Reading | null = cur
    ? {
        label: 'Swell forecast (model)',
        value: ft(cur.heightM),
        unit: 'ft',
        display: swellText(cur.heightM, cur.peakPeriodS, cur.peakDirectionDeg),
        kind: 'forecast',
        source: feed.source,
        observedAt: cur.time,
        stale: feed.status !== 'ok',
        ageHours: null,
        note:
          (feed.status === 'cached' ? 'Model feed is down; showing the last forecast we received. ' : '') +
          `Wave model for this exact spot, not a measurement. Height is all waves together; period and direction are the main swell.${where}`,
      }
    : null;

  const from = now.getTime() - HOUR;
  const to = now.getTime() + SWELL_FORECAST_HOURS * HOUR;
  const forecastHours = fc.hours
    .filter((h) => {
      const t = Date.parse(h.time);
      return t > from && t <= to;
    })
    .map((h) => ({
      time: h.time,
      value: ft(h.heightM),
      periodS: h.peakPeriodS === null ? null : Math.round(h.peakPeriodS),
      directionDeg: h.peakDirectionDeg,
      display: swellText(h.heightM, h.peakPeriodS, h.peakDirectionDeg),
    }));
  return { forecast, forecastHours };
}

// ---- Wind ----------------------------------------------------------------

/** Wind stations on the spot's island, nearest first. Another island's wind says nothing here. */
export function windStationsByDistance(spot: Spot): { id: string; km: number }[] {
  const all = Object.entries(WIND_STATIONS)
    .filter(([, s]) => s.island === spot.island)
    .map(([id, s]) => ({ id, km: Math.round(distanceKm(spot.lat, spot.lon, s.lat, s.lon)) }))
    .sort((a, b) => a.km - b.km);
  // Nearby stations first, then the island's nearest airport as the last resort whatever its distance.
  const last = all.find((s) => WIND_STATIONS[s.id].airport)!;
  return [...all.filter((s) => s.km <= WIND_STATION_MAX_KM && s.id !== last.id), last];
}

/** Nearest NWS wind station to a spot. */
export function nearestWindStation(spot: Spot): { id: string; km: number } {
  return windStationsByDistance(spot)[0];
}

export function windText(speed: number | null, gust: number | null, dir: number | null): string {
  if (speed === null) return 'No data';
  if (speed === 0) return 'Calm';
  const parts = [`${speed} mph`];
  if (gust !== null && gust > speed) parts.push(`gusts ${gust}`);
  if (dir !== null) parts.push(`from ${degToCompass(dir)}`);
  return parts.join(', ');
}

export function buildWind(
  spot: Spot,
  station: FeedResult<WindObservation>,
  forecast: FeedResult<WindForecast>,
  now: Date,
  /** The station `station` came from; defaults to the nearest. */
  stationId?: string,
): { section: WindSection; warnings: string[] } {
  const warnings: string[] = [];
  const all = windStationsByDistance(spot);
  const { id, km } = all.find((s) => s.id === stationId) ?? all[0];

  const obs = station.data;
  const obsAge = obs ? ageHours(obs.observedAt, now) : null;
  const measured: Reading | null = obs
    ? {
        label: 'Wind now (measured)',
        value: obs.speedMph,
        unit: 'mph',
        display: windText(obs.speedMph, obs.gustMph, obs.directionDeg),
        kind: 'measured',
        source: station.source,
        observedAt: obs.observedAt,
        stale: station.status !== 'ok' || (obsAge ?? Infinity) > WIND_STALE_HOURS,
        ageHours: obsAge,
        note:
          (station.status === 'cached' ? 'Station feed is down; showing the last reading we received. ' : '') +
          `Measured at ${WIND_STATIONS[id]?.name ?? id}, ${km} km from this spot. Wind on the water can be stronger or gustier.`,
      }
    : null;
  if (!obs) warnings.push(`Measured wind (${station.source.name}) is not reporting right now.`);
  else if (measured?.stale) {
    warnings.push(
      station.status === 'cached' || (obsAge ?? 0) <= WIND_STALE_HOURS
        ? `${station.source.name} wind feed is down; showing its last reading.`
        : `${station.source.name} wind last reported ${Math.round(obsAge ?? 0)} h ago.`,
    );
  }

  const fc = forecast.data;
  const fcAge = fc?.updatedAt ? ageHours(fc.updatedAt, now) : null;
  const fcStale = forecast.status !== 'ok' || (fcAge ?? 0) > WIND_FORECAST_STALE_HOURS;
  const hourStart = new Date(Math.floor(now.getTime() / HOUR) * HOUR).toISOString();
  const cur = fc?.hours.find((h) => h.time === hourStart) ?? null;
  const fcReading: Reading | null =
    fc && cur
      ? {
          label: 'Wind forecast this hour',
          value: cur.speedMph,
          unit: 'mph',
          display: windText(cur.speedMph, cur.gustMph, cur.directionDeg),
          kind: 'forecast',
          source: forecast.source,
          observedAt: cur.time,
          stale: fcStale,
          ageHours: null,
          note: fc.updatedAt ? `Forecast issued ${new Date(fc.updatedAt).toISOString()}.` : undefined,
        }
      : null;
  if (!fc) warnings.push('Wind forecast is unavailable right now.');

  const end = now.getTime() + WIND_FORECAST_HOURS * HOUR;
  const hours: ForecastHour[] = (fc?.hours ?? [])
    .filter((h) => h.time >= hourStart && Date.parse(h.time) <= end)
    .map((h) => ({
      time: h.time,
      value: h.speedMph,
      gust: h.gustMph,
      directionDeg: h.directionDeg,
      display: windText(h.speedMph, h.gustMph, h.directionDeg),
    }));

  return { section: { measured, forecast: fcReading, hours }, warnings };
}

// ---- Runoff --------------------------------------------------------------

const LEVEL_TEXT = { normal: 'Normal', elevated: 'Above normal', high: 'High' } as const;

export function buildRunoff(spot: Spot, feed: FeedResult<StreamFlow> | null, now: Date): RunoffSection {
  if (!spot.streamGaugeId) return { reading: null, note: 'No stream gauge near this spot.' };
  if (!feed?.data) return { reading: null, note: `${feed?.source.name ?? 'Stream gauge'} is not reporting right now.` };
  const f = feed.data;
  const { level, ratio } = runoffLevel(f);
  const age = ageHours(f.latest.time, now);
  const gauge = STREAM_GAUGES[spot.streamGaugeId]?.name ?? spot.streamGaugeId;
  const peak = f.recentPeak.time === f.latest.time ? '' : `, peak ${Math.round(f.recentPeak.cfs)} ft³/s in the last 48 h`;
  return {
    reading: {
      label: 'Stream runoff',
      value: level,
      display: LEVEL_TEXT[level],
      kind: 'measured',
      source: feed.source,
      observedAt: f.latest.time,
      stale: feed.status !== 'ok',
      ageHours: age,
      note:
        `${gauge}: ${Math.round(f.latest.cfs)} ft³/s now${peak} (${ratio}× this week's low). ` +
        (spot.streamGaugeIsProxy ? 'Different stream from the one at this spot, used as a rain signal. ' : '') +
        'Flow is measured; the level is our rule of thumb.',
    },
  };
}
