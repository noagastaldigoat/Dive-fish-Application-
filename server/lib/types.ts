/**
 * Shared shapes for everything the API returns.
 *
 * Product rule: every number shown to a diver or fisherman says what kind of
 * number it is (measured / forecast / estimate / computed), where it came from,
 * and how old it is. Nothing is shown without those three things.
 */

import type { IslandId, SurfTable } from './islands.js';

export type ReadingKind = 'measured' | 'forecast' | 'estimate' | 'computed';

export interface Source {
  /** Short human name, e.g. "NOAA CO-OPS Kahului (1615680)". */
  name: string;
  /** Link a curious user can open to check the raw data. */
  url: string;
}

export interface Reading<T = number> {
  label: string;
  value: T | null;
  unit?: string;
  /** Pre-formatted text for display, e.g. "4.6 ft @ 14 s from NW". */
  display: string;
  kind: ReadingKind;
  source: Source;
  /** When the value was observed or is valid for (ISO 8601, UTC). */
  observedAt: string | null;
  /** True when the value is older than the source's freshness limit. */
  stale: boolean;
  /** Age of observedAt in hours at response time (null for forecasts). */
  ageHours: number | null;
  note?: string;
}

export type FeedStatus = 'ok' | 'stale' | 'cached' | 'unavailable';

export interface FeedResult<T> {
  status: FeedStatus;
  data: T | null;
  source: Source;
  fetchedAt: string;
  error?: string;
}

export type Activity = 'dive' | 'fish';

export interface Spot {
  id: string;
  name: string;
  island: IslandId;
  /** Side of the island; the words north/south/east/west drive the area filter. */
  area: string;
  activities: Activity[];
  lat: number;
  lon: number;
  /**
   * NDBC id of the wave buoy that best represents swell reaching this spot.
   * Omitted where no buoy does: the wave model at the spot leads there.
   */
  buoyId?: string;
  /** Buoys to fall back on, in order, when buoyId is offline or stale. Less representative. */
  backupBuoyIds: string[];
  /** Compass directions (deg true) of open ocean this spot is exposed to. */
  exposure: { from: number; to: number };
  /** Short local-knowledge notes shown on the spot page. */
  notes?: string;
  /**
   * USGS stream gauge whose flow best signals runoff at this spot. Omitted
   * where no stream drains near the spot or none is gauged.
   */
  streamGaugeId?: string;
  /** True when that gauge is on a different stream (a rough rain proxy). */
  streamGaugeIsProxy?: boolean;
  /**
   * NWS zones whose alerts apply here: the shore zone (HIZ…), its county
   * (HIC…) and the coastal waters off the spot (PHZ…).
   */
  alertZones: string[];
  /** NOAA tide prediction station nearest in timing (see TIDE_STATIONS). Default Kahului (Maui only). */
  tideStationId?: string;
  /**
   * Which shore rows of the NWS surf forecast cover this spot. A spot open to
   * more than one takes the biggest.
   */
  surfShores: ('North' | 'West' | 'South' | 'East')[];
  /** Which NWS surf table to read, where an island has two (Hawaiʻi Island). */
  surfTable?: SurfTable;
}

export interface TideEvent {
  time: string; // ISO UTC
  heightFt: number;
  type: 'high' | 'low';
}

export interface ClarityEstimate {
  rating: 'Murky' | 'Poor' | 'Fair' | 'Good' | 'Excellent';
  /** 1 (Murky) … 5 (Excellent). */
  score: number;
  confidence: 'Low' | 'Medium' | 'High';
  reasons: string[];
}

/** One hour of forecast (swell model or wind), for the hourly strip. */
export interface ForecastHour {
  time: string; // ISO UTC
  /** Swell: height in ft. Wind: sustained speed in mph. */
  value: number | null;
  /** Wind only: gust in mph. */
  gust?: number | null;
  periodS?: number | null;
  directionDeg: number | null;
  display: string;
}

export interface WindSection {
  /** Measured at the nearest NWS airport station. */
  measured: Reading | null;
  /** NWS forecast for this hour at the spot's grid cell. */
  forecast: Reading | null;
  /** Next 48 h of the NWS forecast. */
  hours: ForecastHour[];
}

export interface RunoffSection {
  reading: Reading<'normal' | 'elevated' | 'high'> | null;
  /** Why there is no reading, when there isn't one. */
  note?: string;
}

export type AlertLevel = 'warning' | 'watch' | 'advisory' | 'statement';

/** One NWS watch, warning or advisory that applies to the spot. */
export interface NwsAlert {
  id: string;
  /** "High Surf Advisory", "Flash Flood Warning", … */
  event: string;
  level: AlertLevel;
  /** NWS/CAP severity: Extreme, Severe, Moderate, Minor, Unknown. */
  severity: string;
  /** "High surf advisory now in effect until 6 PM HST Saturday" */
  headline: string;
  /** The "WHAT" line: "For north facing shores, surf 14 to 18 feet." */
  summary: string | null;
  instruction: string | null;
  /** Every area the alert covers, as NWS lists them. */
  areas: string;
  starts: string | null; // ISO UTC
  ends: string | null; // ISO UTC
  sentAt: string | null;
  url: string;
}

export interface AlertsSection {
  items: NwsAlert[];
  /** ok = checked just now; cached = NWS down, showing the last check; unavailable = can't say. */
  status: FeedStatus;
  /** When the NWS alert list was last fetched successfully. */
  checkedAt: string | null;
  source: Source;
}

export interface SurfSection {
  /** NWS surf forecast (face height) for this spot's shore, current period. */
  now: Reading | null;
  /** Each forecast period NWS lists, for the spot's shore. */
  periods: { label: string; display: string; hi: number | null }[];
  /** Why there is no reading, when there isn't one. */
  note?: string;
}

/** Our estimate for one activity at one time. Never means "safe". */
export type Rating = 'Good' | 'Fair' | 'Rough';

/** One step of Home's time strip: now, then the next daytime planning hours. */
export interface OutlookSlot {
  time: string; // ISO UTC
  now: boolean;
  /** null = not enough data to rate it. */
  rating: Record<Activity, Rating | null>;
  clarity: ClarityEstimate['rating'] | null;
  wind: { mph: number; gustMph: number | null; directionDeg: number | null; kind: 'measured' | 'forecast' } | null;
  /** NWS face height on the spot's shore; null where NWS gives none. */
  surf: { lo: number; hi: number } | null;
}

export interface SpotConditions {
  spot: Spot;
  generatedAt: string;
  clarity: Reading<ClarityEstimate> | null;
  swell: {
    significant: Reading | null;
    primary: Reading | null;
    secondary: Reading | null;
    /** PacIOOS SWAN model value at this spot for the current hour. */
    forecast: Reading | null;
    /** Next 72 h of the SWAN model at this spot. */
    forecastHours: ForecastHour[];
  };
  /** Official NWS surf forecast for this spot's shore. */
  surf: SurfSection;
  wind: WindSection;
  runoff: RunoffSection;
  /** NWS watches, warnings and advisories for this spot's zones. */
  alerts: AlertsSection;
  tide: {
    now: Reading | null;
    next: TideEvent[];
    source: Source;
    status: FeedStatus;
  };
  sunMoon: {
    sunrise: string | null;
    sunset: string | null;
    moonPhase: string;
    moonIllumination: number;
    source: Source;
  };
  /** Good / Fair / Rough now and for the next planning hours. */
  outlook: OutlookSlot[];
  /** Feeds that are down or stale, so the app can show a banner. */
  warnings: string[];
  disclaimer: string;
}
