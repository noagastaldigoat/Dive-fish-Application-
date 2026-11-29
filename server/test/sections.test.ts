import { describe, expect, it } from 'vitest';
import { parseSwanCsv, swanNow, swanUrl } from '../lib/feeds/swan.js';
import { durationHours, parseGridWind, parseLatestObservation, parseObservationList, toMph } from '../lib/feeds/nws.js';
import { flowUrl, parseFlow, runoffLevel } from '../lib/feeds/usgs.js';
import { buildRunoff, buildSwellForecast, buildWind, nearestWindStation, windStationsByDistance, windText } from '../lib/sections.js';
import { buildConditions, type Feeds } from '../lib/conditions.js';
import { estimateClarity } from '../lib/clarity.js';
import { parseHiLo, parseLatestLevel } from '../lib/feeds/tides.js';
import { getSpot } from '../lib/spots.js';
import type { FeedResult } from '../lib/types.js';
import { SAMPLE_NOW, downExtras, fx, okExtras } from './helpers/extraFeeds.js';

const src = { name: 's', url: '' };
const ok = <T>(data: T, status: FeedResult<T>['status'] = 'ok'): FeedResult<T> => ({ status, data, source: src, fetchedAt: '' });

describe('PacIOOS SWAN parsing', () => {
  const fc = parseSwanCsv(fx('swan-olowalu.sample.csv'), 20.809, -156.622)!;

  it('skips land cells and keeps the nearest water cell', () => {
    // (20.81, 203.38) is NaN (land) even though it is closest.
    expect(fc.lat).toBeCloseTo(20.81);
    expect(fc.lon).toBeCloseTo(-156.625);
    expect(fc.hours).toHaveLength(8);
    expect(fc.hours[0]).toEqual({
      time: '2026-11-27T21:00:00.000Z', heightM: 0.6, meanPeriodS: 8.1, peakPeriodS: 14, peakDirectionDeg: 200, meanDirectionDeg: 195,
    });
  });

  it('picks the model hour covering now, and none if the run is too old', () => {
    expect(swanNow(fc, SAMPLE_NOW)!.time).toBe('2026-11-27T22:00:00.000Z');
    expect(swanNow(fc, new Date('2026-11-28T12:00:00Z'))).toBeNull();
    expect(swanNow(fc, new Date('2026-11-27T20:00:00Z'))).toBeNull();
  });

  it('returns null when every cell is land', () => {
    const csv = 'time,depth,latitude,longitude,shgt,mper,pper,pdir,mdir\nUTC,m,deg,deg,m,s,s,deg,deg\n2026-11-27T21:00:00Z,0,20.8,203.4,NaN,NaN,NaN,NaN,NaN\n';
    expect(parseSwanCsv(csv, 20.8, -156.6)).toBeNull();
  });

  it('skips harbor cells that never see waves', () => {
    const csv =
      'time,depth,latitude,longitude,shgt,mper,pper,pdir,mdir\nUTC,m,deg,deg,m,s,s,deg,deg\n' +
      '2026-11-27T21:00:00Z,0,20.9,203.53,0.0,1,1,0,0\n2026-11-27T21:00:00Z,0,20.91,203.53,1.2,9,12,330,320\n';
    expect(parseSwanCsv(csv, 20.899, -156.472)!.lat).toBeCloseTo(20.91);
  });

  it('fails loudly if the dataset changes its variables', () => {
    expect(() => parseSwanCsv('time,latitude,longitude,hs\nUTC,a,b,m\nx,1,2,3\n', 20.8, -156.6)).toThrow(/missing column shgt/);
  });

  it('builds an ERDDAP query in 0-360 longitude ending at the last model hour', () => {
    const u = decodeURI(swanUrl(20.809, -156.622, SAMPLE_NOW));
    expect(u).toContain('shgt[(2026-11-27T21:00:00Z):1:(last)][0][(20.799):1:(20.819)][(203.368):1:(203.388)]');
    expect(u).not.toMatch(/-156/);
    expect(swanUrl(20.809, -156.622, SAMPLE_NOW)).not.toMatch(/[[\]]/); // brackets must be percent-encoded
  });
});

describe('NWS wind parsing', () => {
  it('takes the newest observation that has wind from the recent list', () => {
    const list = JSON.stringify({
      features: [
        { properties: { timestamp: '2026-11-29T21:10:00+00:00', windSpeed: { unitCode: 'wmoUnit:km_h-1', value: null } } },
        { properties: { timestamp: '2026-11-29T20:54:00+00:00', windSpeed: { unitCode: 'wmoUnit:km_h-1', value: 16.092 }, windDirection: { value: 70 }, windGust: { value: null } } },
        { properties: { timestamp: '2026-11-29T19:54:00+00:00', windSpeed: { unitCode: 'wmoUnit:km_h-1', value: 20 }, windDirection: { value: 60 } } },
      ],
    });
    expect(parseObservationList(list)).toEqual({ observedAt: '2026-11-29T20:54:00.000Z', speedMph: 10, gustMph: null, directionDeg: 70 });
  });

  it('reads the latest station observation in mph', () => {
    expect(parseLatestObservation(fx('nws-obs.sample.json'))).toEqual({
      observedAt: '2026-11-27T21:54:00.000Z', speedMph: 20, gustMph: 29, directionDeg: 50,
    });
  });

  it('treats a station with no wind value as no reading', () => {
    const j = JSON.stringify({ properties: { timestamp: '2026-11-27T21:54:00+00:00', windSpeed: { unitCode: 'wmoUnit:km_h-1', value: null } } });
    expect(parseLatestObservation(j)).toBeNull();
  });

  it('drops the direction of calm wind', () => {
    const j = JSON.stringify({
      properties: { timestamp: '2026-11-27T21:54:00+00:00', windSpeed: { unitCode: 'wmoUnit:km_h-1', value: 0 }, windDirection: { value: 0 } },
    });
    expect(parseLatestObservation(j)!.directionDeg).toBeNull();
  });

  it('converts units and rejects unknown ones', () => {
    expect(toMph({ value: 10, unitCode: 'wmoUnit:kt' })).toBeCloseTo(11.5, 1);
    expect(toMph({ value: 10, uom: 'wmoUnit:m_s-1' })).toBeCloseTo(22.4, 1);
    expect(() => toMph({ value: 10, unitCode: 'furlongs' })).toThrow(/Unknown wind unit/);
  });

  it('expands multi-hour grid runs into hourly values', () => {
    expect(durationHours('PT3H')).toBe(3);
    expect(durationHours('P1DT6H')).toBe(30);
    const fc = parseGridWind(fx('nws-grid.sample.json'));
    expect(fc.updatedAt).toBe('2026-11-27T18:12:03.000Z');
    expect(fc.hours.map((h) => h.time.slice(11, 13))).toEqual(['21', '22', '23', '00', '01', '02']);
    expect(fc.hours[1]).toEqual({ time: '2026-11-27T22:00:00.000Z', speedMph: 17, gustMph: 24, directionDeg: 60 });
  });
});

describe('USGS stream flow', () => {
  const flow = parseFlow(fx('usgs-flow.sample.json'), SAMPLE_NOW)!;

  it('finds the latest flow, the 48 h peak and the weekly low', () => {
    expect(flow.latest.cfs).toBe(20);
    expect(flow.recentPeak).toEqual({ time: '2026-11-26T12:00:00.000Z', cfs: 180 });
    expect(flow.weekLow).toBe(12);
    expect(runoffLevel(flow)).toEqual({ level: 'high', ratio: 15 });
  });

  it('forgets a flood once it is older than 48 h', () => {
    expect(runoffLevel(parseFlow(fx('usgs-flow.sample.json'), new Date('2026-11-29T13:00:00Z'))!).level).toBe('normal');
  });

  it('ignores missing and negative values', () => {
    const j = JSON.stringify({ features: [{ properties: { time: '2026-11-27T21:00:00Z', value: null } }, { properties: { time: '2026-11-27T21:15:00Z', value: '-999' } }] });
    expect(parseFlow(j, SAMPLE_NOW)).toBeNull();
  });

  it('does not divide by a dry stream', () => {
    const f = { latest: { time: 'a', cfs: 2 }, recentPeak: { time: 'a', cfs: 2 }, weekLow: 0 };
    expect(runoffLevel(f)).toEqual({ level: 'elevated', ratio: 4 });
  });

  it('asks the new OGC API for one week of discharge', () => {
    expect(flowUrl('16620000', SAMPLE_NOW)).toBe(
      'https://api.waterdata.usgs.gov/ogcapi/v0/collections/continuous/items?f=json&monitoring_location_id=USGS-16620000' +
        '&parameter_code=00060&time=2026-11-20T22:05:00Z/2026-11-27T22:05:00Z&limit=2000',
    );
  });
});

describe('section builders', () => {
  it('labels the swell model as a forecast with source and time', () => {
    const { forecast, forecastHours } = buildSwellForecast(ok(parseSwanCsv(fx('swan-olowalu.sample.csv'), 20.809, -156.622)!), SAMPLE_NOW);
    expect(forecast).toMatchObject({ kind: 'forecast', observedAt: '2026-11-27T22:00:00.000Z', stale: false, display: '2.1 ft @ 14 s from SSW' });
    expect(forecast!.note).toMatch(/not a measurement/);
    expect(forecastHours[0].time).toBe('2026-11-27T22:00:00.000Z');
    expect(forecastHours).toHaveLength(7);
  });

  it('returns nothing (not an error) when the model is down', () => {
    expect(buildSwellForecast({ status: 'unavailable', data: null, source: src, fetchedAt: '' }, SAMPLE_NOW)).toEqual({ forecast: null, forecastHours: [] });
  });

  it('uses the nearest wind station', () => {
    expect(nearestWindStation(getSpot('honolua')!).id).toBe('059HI');
    expect(windStationsByDistance(getSpot('honolua')!).at(-1)!.id).toBe('PHOG');
    expect(nearestWindStation(getSpot('makena')!).id).toBe('KPDH1');
  });

  it('shows measured and forecast wind with gusts and says how far the station is', () => {
    const { section, warnings } = buildWind(
      getSpot('makena')!,
      ok(parseLatestObservation(fx('nws-obs.sample.json'))!),
      ok(parseGridWind(fx('nws-grid.sample.json'))),
      SAMPLE_NOW,
      'PHOG',
    );
    expect(section.measured).toMatchObject({ kind: 'measured', display: '20 mph, gusts 29, from NE', stale: false });
    expect(section.measured!.note).toMatch(/Kahului Airport, \d+ km from this spot/);
    expect(section.forecast).toMatchObject({ kind: 'forecast', display: '17 mph, gusts 24, from ENE' });
    expect(section.hours[0].time).toBe('2026-11-27T22:00:00.000Z');
    expect(warnings).toEqual([]);
  });

  it('flags an old forecast and an old station reading', () => {
    const later = new Date('2026-11-28T01:30:00Z');
    const { section, warnings } = buildWind(getSpot('makena')!, ok(parseLatestObservation(fx('nws-obs.sample.json'))!), ok(parseGridWind(fx('nws-grid.sample.json'))), later);
    expect(section.measured!.stale).toBe(true);
    expect(warnings[0]).toMatch(/last reported 4 h ago/);
    const muchLater = new Date('2026-11-28T07:30:00Z');
    expect(buildWind(getSpot('makena')!, { status: 'unavailable', data: null, source: src, fetchedAt: '' }, ok(parseGridWind(fx('nws-grid.sample.json'))), muchLater).section.forecast).toBeNull();
  });

  it('formats calm and gust-free wind', () => {
    expect(windText(0, null, null)).toBe('Calm');
    expect(windText(10, 10, 90)).toBe('10 mph, from E');
  });

  it('describes runoff, and says why when there is none', () => {
    const r = buildRunoff(getSpot('honolua')!, ok(parseFlow(fx('usgs-flow.sample.json'), SAMPLE_NOW)!), SAMPLE_NOW);
    expect(r.reading).toMatchObject({ kind: 'measured', value: 'high', display: 'High' });
    expect(r.reading!.note).toMatch(/20 ft³\/s now, peak 180 ft³\/s in the last 48 h \(15× this week's low\)/);
    expect(r.reading!.note).toMatch(/Different stream/);
    expect(buildRunoff(getSpot('makena')!, null, SAMPLE_NOW)).toEqual({ reading: null, note: 'No stream gauge near this spot.' });
    expect(buildRunoff(getSpot('kanaha')!, { status: 'unavailable', data: null, source: { name: 'USGS 16604500', url: '' }, fetchedAt: '' }, SAMPLE_NOW).note).toMatch(/not reporting/);
  });
});

describe('clarity with runoff', () => {
  const calm = {
    observedAt: '', waveHeightM: 0.3, dominantPeriodS: 8, meanDirectionDeg: 200,
    swell: { heightM: 0.3, periodS: 8, directionDeg: 200 }, windWave: null, waterTempC: null,
  };
  it('downgrades for high runoff and says so', () => {
    const e = estimateClarity(getSpot('olowalu')!, calm, false, { runoff: 'high' });
    expect(e.score).toBe(3);
    expect(e.reasons.join(' ')).toMatch(/running high/);
  });
  it('keeps the old wording for callers that do not pass runoff', () => {
    expect(estimateClarity(getSpot('olowalu')!, calm, false).reasons).toContain('Rain and stream runoff are not included yet');
  });
});

describe('buildConditions with the new feeds', () => {
  const now = SAMPLE_NOW;
  const base = (buoyTime: string | null, extras = okExtras()): Feeds => ({
    ...extras,
    buoy: async (id) =>
      buoyTime === null
        ? { status: 'unavailable', data: null, source: { name: `NDBC ${id}`, url: '' }, fetchedAt: '', error: 'HTTP 404' }
        : {
            status: 'ok',
            data: { observedAt: buoyTime, waveHeightM: 2, dominantPeriodS: 14, meanDirectionDeg: 315, swell: { heightM: 2, periodS: 14, directionDeg: 315 }, windWave: null, waterTempC: null },
            source: { name: `NDBC ${id}`, url: '' },
            fetchedAt: '',
          },
    tides: async () => ok(parseHiLo(fx('tide-hilo.json'))),
    waterLevel: async () => ok(parseLatestLevel(fx('water-level.json'))!),
  });

  it('falls back to the SWAN model for clarity when every buoy is down', async () => {
    const c = await buildConditions(getSpot('olowalu')!, now, base(null));
    expect(c.swell.primary).toBeNull();
    expect(c.swell.forecast!.kind).toBe('forecast');
    expect(c.clarity!.value).not.toBeNull();
    expect(c.clarity!.source.name).toMatch(/PacIOOS wave model/);
    expect(c.clarity!.value!.reasons.join(' ')).toMatch(/local buoy is unavailable/);
    // Olowalu borrows the Honokōhau gauge, which shows a recent flood.
    expect(c.clarity!.value!.reasons.join(' ')).toMatch(/running high/);
    expect(c.runoff.reading!.value).toBe('high');
    expect(c.wind.measured!.kind).toBe('measured');
  });

  it('prefers the model at the spot over a backup buoy on another island', async () => {
    const times: Record<string, string> = { '51205': '2026-10-13T18:56:00.000Z', '51201': '2026-11-27T21:56:00.000Z' };
    const feeds = base('');
    const c = await buildConditions(getSpot('honolua')!, now, { ...feeds, buoy: async (id) => ({ ...(await feeds.buoy(id, now)), data: times[id] ? { ...(await feeds.buoy(id, now)).data!, observedAt: times[id] } : null }) });
    expect(c.swell.primary!.source.name).toBe('NDBC 51201');
    expect(c.clarity!.source.name).toMatch(/PacIOOS wave model/);
  });

  it('keeps using a fresh local buoy for clarity', async () => {
    const c = await buildConditions(getSpot('honolua')!, now, base('2026-11-27T21:56:00.000Z'));
    expect(c.clarity!.source.name).toMatch(/buoy swell/);
    expect(c.swell.forecast).not.toBeNull();
  });

  it('still answers, with warnings, when SWAN, NWS and USGS are all down', async () => {
    const c = await buildConditions(getSpot('kanaha')!, now, base('2026-11-27T21:56:00.000Z', downExtras));
    expect(c.swell.forecast).toBeNull();
    expect(c.swell.forecastHours).toEqual([]);
    expect(c.wind).toEqual({ measured: null, forecast: null, hours: [] });
    expect(c.runoff.reading).toBeNull();
    expect(c.clarity!.value!.reasons.join(' ')).toMatch(/No stream gauge data/);
    expect(c.warnings).toEqual(
      expect.arrayContaining([
        'The swell forecast model is unavailable right now.',
        'Wind forecast is unavailable right now.',
        expect.stringMatching(/Measured wind .* is not reporting/),
      ]),
    );
  });

  it('uses the next wind station when the nearest is down, and says which', async () => {
    const extras = okExtras();
    const c = await buildConditions(getSpot('honolua')!, now, {
      ...base('2026-11-27T21:56:00.000Z', extras),
      stationWind: async (id, t) =>
        id !== 'PHOG' ? { status: 'unavailable', data: null, source: { name: `NWS ${id}`, url: '' }, fetchedAt: '' } : extras.stationWind(id, t),
    });
    expect(c.wind.measured!.source.name).toBe('NWS PHOG');
    expect(c.wind.measured!.note).toMatch(/Kahului Airport, \d+ km/);
  });

  it('skips a stale nearby station when a farther one is fresh', async () => {
    const extras = okExtras();
    const c = await buildConditions(getSpot('makena')!, now, {
      ...base('2026-11-27T21:56:00.000Z', extras),
      stationWind: async (id, t) => ({ ...(await extras.stationWind(id, t)), status: id === 'KPDH1' ? 'stale' : 'ok' }),
    });
    expect(c.wind.measured!.source.name).not.toBe('NWS KPDH1');
    expect(c.wind.measured!.stale).toBe(false);
  });

  it('lets a few-hours-old stream reading count, but not a days-old one', async () => {
    const stale = { ...okExtras(), streamFlow: okExtras('stale').streamFlow };
    const c = await buildConditions(getSpot('honolua')!, now, base('2026-11-27T21:56:00.000Z', stale));
    expect(c.runoff.reading!.stale).toBe(true);
    expect(c.clarity!.value!.reasons.join(' ')).toMatch(/running high/);

    const later = new Date('2026-11-29T00:00:00Z');
    const c2 = await buildConditions(getSpot('honolua')!, later, base('2026-11-28T23:56:00.000Z', stale));
    expect(c2.clarity!.value!.reasons.join(' ')).toMatch(/No stream gauge data/);
  });
});
