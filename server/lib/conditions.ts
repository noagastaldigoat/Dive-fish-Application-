import type { AlertsSection, FeedResult, Reading, Spot, SpotConditions, SurfSection, TideEvent } from './types.js';
import { BUOY_STALE_HOURS, fetchBuoy, type BuoyObservation } from './feeds/ndbc.js';
import { KAHULUI, LEVEL_STATIONS, TIDE_STALE_HOURS, fetchTidePredictions, fetchWaterLevel, levelStationFor, tideSource, type WaterLevel } from './feeds/tides.js';
import { SURF_STALE_HOURS, fetchSurf, surfForShores, type SurfBulletin, type SurfForecast } from './feeds/surf.js';
import { island, type SurfTable } from './islands.js';
import { estimateClarity } from './clarity.js';
import { sunMoon } from './astro.js';
import { cachedFeed } from './cache.js';
import { fetchSwan, swanNow, type SwanForecast } from './feeds/swan.js';
import { WIND_STATIONS, fetchStationWind, fetchWindForecast, type WindForecast, type WindObservation } from './feeds/nws.js';
import { fetchStreamFlow, runoffLevel, type StreamFlow } from './feeds/usgs.js';
import { alertsForSpot, fetchAlerts, type ParsedAlert } from './feeds/alerts.js';
import { WIND_FORECAST_STALE_HOURS, buildRunoff, buildSwellForecast, buildWind, swanAsObservation, windStationsByDistance } from './sections.js';
import { buildOutlook } from './outlook.js';
import { M_TO_FT, ageHours, compassToDeg, degToCompass } from './util.js';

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
  /** High/low predictions at a NOAA tide station (TIDE_STATIONS). */
  tides: (stationId: string, now: Date) => Promise<FeedResult<TideEvent[]>>;
  /** NWS Honolulu surf forecast (SRF), every island's table. */
  surf: (now: Date) => Promise<FeedResult<SurfBulletin>>;
  /** Measured level at a NOAA gauge (LEVEL_STATIONS). */
  waterLevel: (stationId: string, now: Date) => Promise<FeedResult<WaterLevel>>;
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
  /** Kahului keeps its old key so its history and cache rows carry on. */
  tides: (stationId: string) => (stationId === KAHULUI ? 'tides:kahului' : `tides:${stationId}`),
  surf: 'surf:hawaii',
  level: (stationId: string) => (stationId === KAHULUI ? 'level:kahului' : `level:${stationId}`),
  swan: (spotId: string) => `swan:${spotId}`,
  wind: (stationId: string) => `wind:${stationId}`,
  windForecast: (spotId: string) => `windfc:${spotId}`,
  stream: (gaugeId: string) => `stream:${gaugeId}`,
  alerts: 'alerts:hawaii',
};

export const liveFeeds: Feeds = {
  buoy: (id, now) => cachedFeed(feedKey.buoy(id), 10 * MIN, () => fetchBuoy(id, now), now.getTime(), { observedAt: observed }),
  tides: (id, now) => cachedFeed(feedKey.tides(id), 60 * MIN, () => fetchTidePredictions(now, id), now.getTime()),
  surf: (now) => cachedFeed(feedKey.surf, 30 * MIN, () => fetchSurf(now), now.getTime()),
  waterLevel: (id, now) =>
    cachedFeed(feedKey.level(id), 5 * MIN, () => fetchWaterLevel(now, id), now.getTime(), { observedAt: observed }),
  swan: (spot, now) => cachedFeed(feedKey.swan(spot.id), 60 * MIN, () => fetchSwan(spot.lat, spot.lon, now, spot.island), now.getTime()),
  stationWind: (id, now) =>
    cachedFeed(feedKey.wind(id), 10 * MIN, () => fetchStationWind(id, now), now.getTime(), WIND_STATIONS[id]?.island === 'maui' ? { observedAt: observed } : {}),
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
  const tideStation = spot.tideStationId ?? KAHULUI;
  const levelStation = levelStationFor(spot);
  const [picked, tides, level, swan, station, windFc, stream, alertFeed, surfFeed] = await Promise.all([
    pickBuoy(spot, now, feeds),
    feeds.tides(tideStation, now),
    levelStation ? feeds.waterLevel(levelStation, now) : Promise.resolve(null),
    feeds.swan(spot, now),
    pickWindStation(spot, now, feeds),
    feeds.windForecast(spot, now),
    spot.streamGaugeId ? feeds.streamFlow(spot.streamGaugeId, now) : Promise.resolve(null),
    feeds.alerts(now),
    feeds.surf(now),
  ]);
  const buoy = picked.feed;
  const warnings: string[] = [...picked.warnings];

  // ---- Swell -------------------------------------------------------------
  const obs = buoy.data;
  const buoyAge = obs ? ageHours(obs.observedAt, now) : null;
  const buoyStale = buoy.status !== 'ok' || (buoyAge ?? Infinity) > BUOY_STALE_HOURS;
  if (!obs) {
    // No buoy assigned is a fact about the spot (the wave model leads), not an outage.
    if (spot.buoyId) warnings.push(`${buoy.source.name} is not reporting right now.`);
  } else if (buoyStale) warnings.push(`${buoy.source.name} last reported ${formatAge(buoyAge)} ago.`);

  // The spot's own buoy is down and a buoy on another island stands in: when
  // the wave model at the spot is up, the app leads with that instead, so say
  // the far buoy is only for reference.
  if (picked.usedBackup && swan.data && swanNow(swan.data, now)) {
    warnings[0] = `${picked.why}. Swell here comes from the PacIOOS wave model at this spot; ${buoy.source.name} is shown for reference only.`;
  }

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
  const surf = buildSurf(spot, surfFeed, now);
  const surfTable = surfTableFor(spot, surfFeed.data);
  const surfNow = surfTable && !surf.now?.stale ? surfForShores(surfTable, spot.surfShores) : null;
  const extras = {
    runoff: spot.streamGaugeId ? runoffLvl : null,
    surf: surfNow ? { ...surfNow.range, shore: surfNow.shore } : null,
    wind: windForClarity(wind.section),
    alerts: alerts.items.map((a) => ({ event: a.event, summary: a.summary })),
  };
  const ownBuoyFresh = !!obs && !picked.usedBackup && !buoyStale;
  let clarity: SpotConditions['clarity'] = null;
  if (!ownBuoyFresh && swanHour) {
    const est = estimateClarity(spot, swanAsObservation(swanHour), false, {
      ...extras,
      swellNote: 'Swell taken from the PacIOOS wave model for this spot because ' + (spot.buoyId ? 'the local buoy is unavailable' : 'no wave buoy covers it'),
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
  } else if (obs && (!spot.buoyId || (picked.usedBackup && !hasSurfTable(spot)))) {
    // A far buoy is reference only here: calling the water clear from another
    // island's swell would be a guess, so give no estimate until the model is back.
    clarity = {
      label: 'Water clarity',
      value: null,
      display: 'Unknown',
      kind: 'estimate',
      source: { name: 'Estimated by this app from the PacIOOS wave model', url: swan.source.url },
      observedAt: null,
      stale: true,
      ageHours: null,
      note: 'No estimate: the wave model is unavailable and no buoy near this spot is reporting.',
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
    const est = estimateClarity(spot, obs, buoyStale, extras);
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
  const lvl = level?.data;
  const levelAge = lvl ? ageHours(lvl.observedAt, now) : null;
  const tideNow: Reading | null = level && lvl && levelStation
    ? {
        label: `Water level now (${LEVEL_STATIONS[levelStation].name})`,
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

  // ---- Outlook (Good / Fair / Rough) --------------------------------------
  const gustFrom = extras.wind?.kind === 'measured' ? wind.section.measured : wind.section.forecast;
  // A forecast still counts while its feed is briefly down; an old issue does not.
  const windFcOld = (ageHours(windFc.data?.updatedAt ?? null, now) ?? 0) > WIND_FORECAST_STALE_HOURS;
  const outlook = buildOutlook({
    spot,
    now,
    current: {
      // An old buoy reading is shown, marked old, on the spot page; it is not enough to rank spots by.
      clarity: swanHour || !buoyStale ? (clarity?.value ?? null) : null,
      wind: extras.wind?.kind === 'forecast' && windFcOld ? null : extras.wind,
      gustMph: Number(/gusts (\d+)/.exec(gustFrom?.display ?? '')?.[1]) || null,
      surf: surfNow?.range ?? null,
    },
    swan: swanHour ? swan.data : null,
    windForecast: windFcOld ? null : windFc.data,
    surfTable: surf.now?.stale ? null : surfTable,
    runoff: extras.runoff,
    alerts: alerts.items,
    alertsChecked: alerts.status === 'ok',
  });

  return {
    spot,
    generatedAt: nowIso,
    outlook,
    clarity,
    swell,
    tide: { now: tideNow, next, source: tideSource(tideStation), status: tides.status },
    surf,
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
 * Wind for the clarity estimate: a fresh reading from a station within 5 km
 * of the spot, else the NWS forecast for this hour (airport and inland
 * stations miss what the water sees).
 */
function windForClarity(w: SpotConditions['wind']) {
  const dir = (r: Reading) => compassToDeg(/from (\w+)/.exec(r.display)?.[1] ?? '');
  const m = w.measured;
  const km = Number(/, (\d+) km from this spot/.exec(m?.note ?? '')?.[1] ?? Infinity);
  if (m && !m.stale && m.value != null && km <= 5) {
    return { mph: m.value, directionDeg: dir(m), kind: 'measured' as const };
  }
  const f = w.forecast;
  if (f && f.value != null) return { mph: f.value, directionDeg: dir(f), kind: 'forecast' as const };
  return null;
}

const DEFAULT_TABLE: Partial<Record<Spot['island'], SurfTable>> = { kauai: 'Kauai', oahu: 'Oahu', maui: 'Maui' };

const hasSurfTable = (spot: Spot) => !!(spot.surfTable ?? DEFAULT_TABLE[spot.island]);

/** The NWS table that covers a spot. Null for Molokaʻi and Lānaʻi, which NWS gives none. */
function surfTableFor(spot: Spot, all: SurfBulletin | null): SurfForecast | null {
  const t = spot.surfTable ?? DEFAULT_TABLE[spot.island];
  return (t && all?.tables[t]) || null;
}

/** NWS surf forecast for the spot's shore, current period first. */
export function buildSurf(spot: Spot, feed: FeedResult<SurfBulletin>, now: Date): SurfSection {
  if (!hasSurfTable(spot)) {
    return { now: null, periods: [], note: `NWS does not issue a surf height forecast for ${island(spot.island).name}. Use the wave model and check NWS alerts.` };
  }
  const fc = surfTableFor(spot, feed.data);
  if (!fc) return { now: null, periods: [], note: 'The NWS surf forecast is unavailable right now.' };
  const shores = spot.surfShores;
  const periods = fc.periods.map((label, i) => {
    const r = surfForShores(fc, shores, i)?.range ?? null;
    return { label, hi: r?.hi ?? null, display: r ? fmtRange(r) : '–' };
  });
  const cur = surfForShores(fc, shores, 0);
  if (!cur) return { now: null, periods, note: 'NWS gave no surf forecast for this shore.' };
  const age = ageHours(fc.issuedAt, now);
  const stale = feed.status !== 'ok' || (age ?? Infinity) > SURF_STALE_HOURS;
  return {
    now: {
      label: 'Surf forecast (NWS)',
      value: cur.range.hi,
      unit: 'ft',
      display: fmtRange(cur.range),
      kind: 'forecast',
      source: feed.source,
      observedAt: fc.issuedAt,
      stale,
      ageHours: age,
      note:
        (feed.status === 'cached' ? 'NWS feed is down; showing the last forecast we received. ' : '') +
        `Official NWS forecast for ${cur.shore.toLowerCase()}-facing shores of ${island(spot.island).name}: wave face height where waves break on exposed reefs and beaches. Sheltered water at this spot can be smaller.`,
    },
    periods,
  };
}

const fmtRange = (r: { lo: number; hi: number }) => (r.lo === r.hi ? `${r.hi} ft` : `${r.lo}–${r.hi} ft`);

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
  const none = { why: '' };
  const main: FeedResult<BuoyObservation> = spot.buoyId
    ? await feeds.buoy(spot.buoyId, now)
    : { status: 'unavailable', data: null, source: { name: 'No wave buoy near this spot', url: 'https://www.ndbc.noaa.gov/' }, fetchedAt: now.toISOString() };
  if (isFresh(main) || spot.backupBuoyIds.length === 0) return { feed: main, warnings: [] as string[], usedBackup: false, ...none };

  const backups = await Promise.all(spot.backupBuoyIds.map((id) => feeds.buoy(id, now)));
  const backup = backups.find(isFresh);
  if (!backup) return { feed: main, warnings: [] as string[], usedBackup: false, ...none };
  const why = !spot.buoyId
    ? 'No wave buoy covers this spot'
    : main.data
      ? `${main.source.name} last reported ${formatAge(ageHours(main.data.observedAt, now))} ago`
      : `${main.source.name} is offline`;
  return {
    feed: backup,
    usedBackup: true,
    why,
    warnings: [
      `${why}. Swell below is from ${backup.source.name} instead, which only roughly matches this spot.`,
    ],
  };
}

function formatAge(h: number | null): string {
  if (h === null) return 'a while';
  if (h < 1) return `${Math.round(h * 60)} min`;
  if (h < 48) return `${Math.round(h)} h`;
  return `${Math.round(h / 24)} days`;
}
