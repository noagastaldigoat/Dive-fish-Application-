/**
 * Offline "demo mode" feeds built from real NOAA responses saved in
 * test/fixtures. Use with DATA_MODE=fixtures when you have no network or want
 * repeatable screenshots. Every reading is still labelled with its real source
 * and its real (old) timestamp, so the app shows it as stale.
 */
// Tide fixture times were converted to GMT (the live feed requests GMT).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Feeds } from './conditions.js';
import { buoySource, parseSpec, parseStandard } from './feeds/ndbc.js';
import { parseHiLo, parseLatestLevel, levelSource, tideSource } from './feeds/tides.js';
import { parseSwanCsv, swanSource } from './feeds/swan.js';
import { gridSource, parseGridWind, parseLatestObservation, stationSource } from './feeds/nws.js';
import { gaugeSource, parseFlow } from './feeds/usgs.js';
import { alertsSource, parseAlerts } from './feeds/alerts.js';
import { parseSurfBulletin, surfSource } from './feeds/surf.js';
import type { Source } from './types.js';

// The SWAN, NWS and USGS samples are hand-built (see test/fixtures/README.md),
// so their source names say "sample data" to keep the demo honest.
const sample = (s: Source): Source => ({ ...s, name: `${s.name} (sample data)` });
// The samples were built around this time; parse them as if it were now.
const SAMPLE_NOW = new Date('2026-11-27T22:05:00Z');

const dir = fileURLToPath(new URL('../test/fixtures/', import.meta.url));
const read = (f: string) => readFileSync(dir + f, 'utf8');

export const fixtureFeeds: Feeds = {
  async buoy(id, now) {
    // Only Pauwela was captured; reuse it for any buoy in demo mode.
    const obs = parseStandard(read('51205.txt'))!;
    const spec = parseSpec(read('51205.spec'))!;
    return {
      status: 'stale',
      data: { ...obs, swell: spec.swell, windWave: spec.windWave },
      source: buoySource(id),
      fetchedAt: now.toISOString(),
    };
  },
  async tides(id, now) {
    // Only Kahului was captured; reuse it for every station in demo mode.
    return { status: 'ok', data: parseHiLo(read('tide-hilo.json')), source: sample(tideSource(id)), fetchedAt: now.toISOString() };
  },
  async surf(now) {
    // Real NWS SRF from 2026-12-07 3 PM HST (30-40 ft north-shore warning).
    const fc = parseSurfBulletin(read('nws-srf.txt'), '2026-12-08T01:03:00Z');
    return { status: 'stale', data: fc, source: sample(surfSource()), fetchedAt: now.toISOString() };
  },
  async waterLevel(id, now) {
    return { status: 'ok', data: parseLatestLevel(read('water-level.json')), source: levelSource(id), fetchedAt: now.toISOString() };
  },
  async swan(spot, now) {
    // One sample grid (Olowalu); reused for every spot in demo mode.
    const fc = parseSwanCsv(read('swan-olowalu.sample.csv'), 20.809, -156.622);
    return { status: 'stale', data: fc, source: sample(swanSource(spot.island)), fetchedAt: now.toISOString() };
  },
  async stationWind(id, now) {
    const obs = parseLatestObservation(read('nws-obs.sample.json'));
    return { status: 'stale', data: obs, source: sample(stationSource(id)), fetchedAt: now.toISOString() };
  },
  async windForecast(spot, now) {
    const fc = parseGridWind(read('nws-grid.sample.json'));
    return { status: 'stale', data: fc, source: sample(gridSource(spot.lat, spot.lon)), fetchedAt: now.toISOString() };
  },
  async streamFlow(id, now) {
    const flow = parseFlow(read('usgs-flow.sample.json'), SAMPLE_NOW);
    return { status: 'stale', data: flow, source: sample(gaugeSource(id)), fetchedAt: now.toISOString() };
  },
  async alerts(now) {
    // Real High Surf + Small Craft advisories from 2026-12-04, with their end
    // moved into the future so the demo always shows them.
    const later = new Date(now.getTime() + 24 * 3_600_000).toISOString();
    const data = [...parseAlerts(read('nws-alerts-hi.json')), ...parseAlerts(read('nws-alerts-ph.json'))].map((a) => ({ ...a, ends: later }));
    return { status: 'ok', data, source: sample(alertsSource()), fetchedAt: now.toISOString() };
  },
};
