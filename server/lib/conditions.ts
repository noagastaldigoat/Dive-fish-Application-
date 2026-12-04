import type { AlertsSection, FeedResult, Reading, Spot, SpotConditions, TideEvent } from './types.js';
import { BUOY_STALE_HOURS, fetchBuoy, type BuoyObservation } from './feeds/ndbc.js';
import { TIDE_STALE_HOURS, fetchTidePredictions, fetchWaterLevel, tideSource, type WaterLevel } from './feeds/tides.js';
import { estimateClarity } from './clarity.js';
import { sunMoon } from './astro.js';
import { cachedFeed } from './cache.js';
import { fetchSwan, swanNow, type SwanForecast } from './feeds/swan.js';
import { fetchStationWind, fetchWindForecast, type WindForecast, type WindObservation } from './feeds/nws.js';
import { fetchStreamFlow, runoffLevel, type StreamFlow } from './feeds/usgs.js';
import { alertsForSpot, fetchAlerts, type ParsedAlert } from './feeds/alerts.js';
import { buildRunoff, buildSwellForecast, buildWind, swanAsObservation, windStationsByDistance } from './sections.js';
import { M_TO_FT, ageHours, degToCompass } from './util.js';

export const DISCLAIMER =
  'Planning information only, not a guarantee of conditions. Ocean conditions change quickly. ' +
  'Always check the water yourself, follow lifeguard and NWS warnings, and never dive or fish alone.';

const MIN = 60_000;
/** Past this, swell data is too old to say anything useful about clarity. */
export const CLARITY_MAX_INPUT_AGE_HOURS = 12;
/** Past this, a stream reading no longer feeds the clarity estimate. */
export const RUNOFF_MAX_INPUT_AGE_HOURS = 24;

export interface Feeds {
  buoy: (id: string, now: Date) => Promise<FeedResult<BuoyObservation>>;
  tides: (now: Date) => Promise<FeedResult<TideEvent[]>>;
  waterLevel: (now: Date) => Promise<FeedResult<WaterLevel>>;
  /** PacIOOS SWAN model time series at the spot. */
  swan: (spot: Spot, now: Date) => Promise<FeedResult<SwanForecast>>;
  /** Latest measured wind at an NWS station. */
  stationWind: (id: string, now: Date) => Promise<FeedResult<WindObservation>>;
  /** NWS hourly wind forecast for the spot's grid cell. */
  windForecast: (spot: Spot, now: Date) => Promise<FeedResult<WindForecast>>;
  /** Last week of USGS discharge for a stream gauge. */
  streamFlow: (id: string, now: Date) => Promise<FeedResult<StreamFlow>>;
  /** Every active NWS alert for Hawaii (land and coastal waters). */
  alerts: (now: Date) => Promise<FeedResult<ParsedAlert[]>>;
}

const observed = (d: { observedAt: string }) => d.observedAt;

/** Feed keys, shared by the cache, the history table and /api/history. */
export const feedKey = {
  buoy: (id: string) => `buoy:${id}`,
  tides: 'tides:kahului',
  level: 'level:kahului',
  swan: (spotId: string) => `swan:${spotId}`,
  wind: (stationId: string) => `wind:${stationId}`,
  windForecast: (spotId: string) => `windfc:${spotId}`,
  stream: (gaugeId: string) => `stream:${gaugeId}`,
  alerts: 'alerts:hawaii',
};

export const liveFeeds: Feeds = {
  buoy: (id, now) => cachedFeed(feedKey.buoy(id), 10 * MIN, () => fetchBuoy(id, now), now.getTime(), { observedAt: observed }),
  tides: (now) => cachedFeed(feedKey.tides, 60 * MIN, () => fetchTidePredictions(now), now.getTime()),
  waterLevel: (now) =>
    cachedFeed(feedKey.level, 5 * MIN, () => fetchWaterLevel(now), now.getTime(), { observedAt: observed }),
  swan: (spot, now) => cachedFeed(feedKey.swan(spot.id), 60 * MIN, () => fetchSwan(spot.lat, spot.lon, now), now.getTime()),
  stationWind: (id, now) =>
    cachedFeed(feedKey.wind(id), 10 * MIN, () => fetchStationWind(id, now), now.getTime(), { observedAt: observed }),
  windForecast: (spot, now) =>
    cachedFeed(feedKey.windForecast(spot.id), 60 * MIN, () => fetchWindForecast(spot.lat, spot.lon, now), now.getTime()),
  streamFlow: (id, now) =>
    cachedFeed(feedKey.stream(id), 30 * MIN, () => fetchStreamFlow(id, now), now.getTime(), { observedAt: (d) => d.latest.time }),
  // Short TTL: a new warning should reach the app within minutes.
  alerts: (now) => cachedFeed(feedKey.alerts, 5 * MIN, () => fetchAlerts(now), now.getTime()),
};

function waveReading(
  label: string,
  heightM: number | null,
  periodS: number | null,
  dirDeg: number | null,
  obs: BuoyObservation,
  stale: boolean,
  feed: FeedResult<BuoyObservation>,
  now: Date,
): Reading | null {
  if (heightM === null) return null;
  const ft = heightM * M_TO_FT;
  const parts = [`${ft.toFixed(1)} ft`];
  if (periodS !== null) parts.push(`@ ${Math.round(periodS)} s`);
  if (dirDeg !== null) parts.push(`from ${degToCompass(dirDeg)}`);
  return {
    label,
    value: Math.round(ft * 10) / 10,
    unit: 'ft',
    display: parts.join(' '),
    kind: 'measured',
    source: feed.source,
    observedAt: obs.observedAt,
    stale,
    ageHours: ageHours(obs.observedAt, now),
    note: feed.status === 'cached' ? 'Buoy feed is down; showing the last value we received.' : undefined,
  };
}

export async function buildConditions(spot: Spot, now = new Date(), feeds: Feeds = liveFeeds): Promise<SpotConditions> {
  const [picked, tides, level, swan, station, windFc, stream, alertFeed] = await Promise.all([
    pickBuoy(spot, now, feeds),
    feeds.tides(now),
    feeds.waterLevel(now),
    feeds.swan(spot, now),
    pickWindStation(spot, now, feeds),
    feeds.windForecast(spot, now),
    spot.streamGaugeId ? feeds.streamFlow(spot.streamGaugeId, now) : Promise.resolve(null),
    feeds.alerts(now),
  ]);
  const buoy = picked.feed;
  const warnings: string[] = [...picked.warnings];

  // ---- Swell -------------------------------------------------------------
  const obs = buoy.data;
  const buoyAge = obs ? ageHours(obs.observedAt, now) : null;
  const buoyStale = buoy.status !== 'ok' || (buoyAge ?? Infinity) > BUOY_STALE_HOURS;
  if (!obs) warnings.push(`${buoy.source.name} is not reporting right now.`);
  else if (buoyStale) warnings.push(`${buoy.source.name} last reported ${formatAge(buoyAge)} ago.`);

  const swell = {
    significant: obs ? waveReading('Wave height (all)', obs.waveHeightM, obs.dominantPeriodS, obs.meanDirectionDeg, obs, buoyStale, buoy, now) : null,
    primary: obs?.swell ? waveReading('Primary swell', obs.swell.heightM, obs.swell.periodS, obs.swell.directionDeg, obs, buoyStale, buoy, now) : null,
    secondary: obs?.windWave ? waveReading('Wind swell', obs.windWave.heightM, obs.windWave.periodS, obs.windWave.directionDeg, obs, buoyStale, buoy, now) : null,
    ...buildSwellForecast(swan, now),
  };
  if (!swan.data) warnings.push('The swell forecast model is unavailable right now.');
  else if (!swell.forecast) warnings.push('The swell forecast model has not updated recently.');

  // ---- NWS alerts --------------------------------------------------------
  const alerts = buildAlerts(spot, alertFeed, now);
  if (alerts.status === 'unavailable') {
    warnings.push('NWS alerts could not be checked. Look at weather.gov/hfo for High Surf and other warnings before you go.');
  } else if (alerts.status === 'cached') {
    warnings.push('NWS alerts could not be refreshed; showing the last list we received.');
  }

  // ---- Wind and runoff ---------------------------------------------------
  const wind = buildWind(spot, station.feed, windFc, now, station.id);
  warnings.push(...wind.warnings);
  const runoff = buildRunoff(spot, stream, now);
  // null = we looked but have nothing usable. A reading up to a day old still
  // counts (a flood plume outlasts it); older than that it says nothing.
  const streamAge = stream?.data ? ageHours(stream.data.latest.time, now) : null;
  const runoffLvl =
    stream?.data && (streamAge ?? Infinity) <= RUNOFF_MAX_INPUT_AGE_HOURS ? runoffLevel(stream.data).level : null;

  // ---- Clarity (estimate) ------------------------------------------------
  // Swell input, best first: the spot's own buoy if fresh; else the SWAN
  // model at the spot (it knows each bay's sheltering, which a buoy on
  // another island does not); else whatever buoy data we have.
  const swanHour = swan.data && swan.status !== 'unavailable' ? swanNow(swan.data, now) : null;
  const ownBuoyFresh = !!obs && !picked.usedBackup && !buoyStale;
  let clarity: SpotConditions['clarity'] = null;
  if (!ownBuoyFresh && swanHour) {
    const est = estimateClarity(spot, swanAsObservation(swanHour), false, {
      runoff: spot.streamGaugeId ? runoffLvl : null,
      swellNote: 'Swell taken from the PacIOOS wave model for this spot because the local buoy is unavailable',
    });
    clarity = {
      label: 'Water clarity',
      value: est,
      display: est.rating,
      kind: 'estimate',
      source: { name: 'Estimated by this app from the PacIOOS wave model', url: swan.source.url },
      observedAt: swanHour.time,
      stale: swan.status !== 'ok',
      ageHours: null,
      note: 'Rule-of-thumb estimate, not a measurement.',
    };
  } else if (obs && (buoyAge ?? Infinity) > CLARITY_MAX_INPUT_AGE_HOURS) {
    clarity = {
      label: 'Water clarity',
      value: null,
      display: 'Unknown',
      kind: 'estimate',
      source: { name: 'Estimated by this app from buoy swell', url: buoy.source.url },
      observedAt: obs.observedAt,
      stale: true,
      ageHours: buoyAge,
      note: `No estimate: the buoy data it needs is ${formatAge(buoyAge)} old.`,
    };
  } else if (obs) {
    const est = estimateClarity(spot, obs, buoyStale, { runoff: spot.streamGaugeId ? runoffLvl : null });
    clarity = {
      label: 'Water clarity',
      value: est,
      display: est.rating,
      kind: 'estimate',
      source: { name: 'Estimated by this app from buoy swell', url: buoy.source.url },
      observedAt: obs.observedAt,
      stale: buoyStale,
      ageHours: buoyAge,
      note: 'Rule-of-thumb estimate, not a measurement.',
    };
  }

  // ---- Tide --------------------------------------------------------------
  const lvl = level.data;
  const levelAge = lvl ? ageHours(lvl.observedAt, now) : null;
  const tideNow: Reading | null = lvl
    ? {
        label: 'Water level now (Kahului)',
        value: lvl.heightFt,
        unit: 'ft',
        display: `${lvl.heightFt.toFixed(1)} ft`,
        kind: 'measured',
        source: level.source,
        observedAt: lvl.observedAt,
        stale: level.status === 'cached' || (levelAge ?? Infinity) > TIDE_STALE_HOURS,
        ageHours: levelAge,
      }
    : null;
  if (!tides.data) warnings.push('Tide predictions are unavailable right now.');
  const nowIso = now.toISOString();
  const next = (tides.data ?? []).filter((t) => t.time >= nowIso).slice(0, 4);

  return {
    spot,
    generatedAt: nowIso,
    clarity,
    swell,
    tide: { now: tideNow, next, source: tideSource(), status: tides.status },
    wind: wind.section,
    runoff,
    alerts,
    sunMoon: {
      ...sunMoon(spot.lat, spot.lon, now),
      source: { name: 'Calculated (astronomical)', url: 'https://github.com/mourner/suncalc' },
    },
    warnings,
    disclaimer: DISCLAIMER,
  };
}

/**
 * Never says "no alerts" unless the list was actually fetched: if NWS is
 * down and we have nothing, status is unavailable and the app says so.
 */
export function buildAlerts(spot: Spot, feed: FeedResult<ParsedAlert[]>, now: Date): AlertsSection {
  if (!feed.data) return { items: [], status: 'unavailable', checkedAt: null, source: feed.source };
  return {
    items: alertsForSpot(feed.data, spot, now),
    status: feed.status,
    checkedAt: feed.fetchedAt,
    source: feed.source,
  };
}

/**
 * Nearest wind station with a fresh reading; else the nearest with any
 * reading (shown as old); else the nearest (shown as down).
 */
async function pickWindStation(spot: Spot, now: Date, feeds: Feeds) {
  const tried: { id: string; feed: FeedResult<WindObservation> }[] = [];
  for (const { id } of windStationsByDistance(spot)) {
    const feed = await feeds.stationWind(id, now);
    if (feed.status === 'ok' && feed.data) return { id, feed };
    tried.push({ id, feed });
  }
  return tried.find((t) => t.feed.data) ?? tried[0];
}

/**
 * Use the spot's own buoy when it is fresh; otherwise the first fresh backup;
 * otherwise whatever we have (the app then shows it as old data).
 */
async function pickBuoy(spot: Spot, now: Date, feeds: Feeds) {
  const isFresh = (f: FeedResult<BuoyObservation>) =>
    f.status === 'ok' && !!f.data && (ageHours(f.data.observedAt, now) ?? Infinity) <= BUOY_STALE_HOURS;
  const main = await feeds.buoy(spot.buoyId, now);
  if (isFresh(main) || spot.backupBuoyIds.length === 0) return { feed: main, warnings: [] as string[], usedBackup: false };

  const backups = await Promise.all(spot.backupBuoyIds.map((id) => feeds.buoy(id, now)));
  const backup = backups.find(isFresh);
  if (!backup) return { feed: main, warnings: [] as string[], usedBackup: false };
  const why = main.data ? `last reported ${formatAge(ageHours(main.data.observedAt, now))} ago` : 'is offline';
  return {
    feed: backup,
    usedBackup: true,
    warnings: [
      `${main.source.name} ${why}. Swell below is from ${backup.source.name} instead, which only roughly matches this spot.`,
    ],
  };
}

function formatAge(h: number | null): string {
  if (h === null) return 'a while';
  if (h < 1) return `${Math.round(h * 60)} min`;
  if (h < 48) return `${Math.round(h)} h`;
  return `${Math.round(h / 24)} days`;
}
