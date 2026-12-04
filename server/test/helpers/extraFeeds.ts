/** SWAN / NWS / USGS test feeds built from the hand-made samples in ../fixtures. */
import { readFileSync } from 'node:fs';
import type { Feeds } from '../../lib/conditions.js';
import type { FeedStatus } from '../../lib/types.js';
import { parseSwanCsv } from '../../lib/feeds/swan.js';
import { parseGridWind, parseLatestObservation } from '../../lib/feeds/nws.js';
import { parseFlow } from '../../lib/feeds/usgs.js';
import { parseAlerts } from '../../lib/feeds/alerts.js';

export const fx = (f: string) => readFileSync(new URL(`../fixtures/${f}`, import.meta.url), 'utf8');
/** The samples are built around this moment. */
export const SAMPLE_NOW = new Date('2026-11-27T22:05:00Z');

type Extras = Pick<Feeds, 'swan' | 'stationWind' | 'windForecast' | 'streamFlow' | 'alerts'>;
const src = (name: string) => ({ name, url: '' });

export function okExtras(status: FeedStatus = 'ok'): Extras {
  return {
    swan: async () => ({ status, data: parseSwanCsv(fx('swan-olowalu.sample.csv'), 20.809, -156.622), source: src('SWAN'), fetchedAt: '' }),
    stationWind: async (id) => ({ status, data: parseLatestObservation(fx('nws-obs.sample.json')), source: src(`NWS ${id}`), fetchedAt: '' }),
    windForecast: async () => ({ status, data: parseGridWind(fx('nws-grid.sample.json')), source: src('NWS grid'), fetchedAt: '' }),
    streamFlow: async (id) => ({ status, data: parseFlow(fx('usgs-flow.sample.json'), SAMPLE_NOW), source: src(`USGS ${id}`), fetchedAt: '' }),
    // No active alerts unless a test asks for some.
    alerts: async () => ({ status, data: [], source: src('NWS alerts'), fetchedAt: '' }),
  };
}

export const downExtras: Extras = {
  swan: async () => ({ status: 'unavailable', data: null, source: src('SWAN'), fetchedAt: '', error: 'HTTP 503' }),
  stationWind: async (id) => ({ status: 'unavailable', data: null, source: src(`NWS ${id}`), fetchedAt: '', error: 'HTTP 503' }),
  windForecast: async () => ({ status: 'unavailable', data: null, source: src('NWS grid'), fetchedAt: '', error: 'HTTP 503' }),
  streamFlow: async (id) => ({ status: 'unavailable', data: null, source: src(`USGS ${id}`), fetchedAt: '', error: 'HTTP 503' }),
  alerts: async () => ({ status: 'unavailable', data: null, source: src('NWS alerts'), fetchedAt: '', error: 'HTTP 503' }),
};

/** The real 2026-12-04 High Surf + Small Craft advisories. */
export const realAlerts = () => [...parseAlerts(fx('nws-alerts-hi.json')), ...parseAlerts(fx('nws-alerts-ph.json'))];
