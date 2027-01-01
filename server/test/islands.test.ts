import { describe, expect, it } from 'vitest';
import { buildConditions, buildSurf, type Feeds } from '../lib/conditions.js';
import { parseSurfBulletin } from '../lib/feeds/surf.js';
import { swanUrl } from '../lib/feeds/swan.js';
import { levelSource, levelStationFor, parseHiLo, parseLatestLevel, tideSource } from '../lib/feeds/tides.js';
import { WIND_STATIONS } from '../lib/feeds/nws.js';
import { historyFeeds, summarizeHistory } from '../lib/history.js';
import { windStationsByDistance } from '../lib/sections.js';
import { SPOTS, getSpot } from '../lib/spots.js';
import type { FeedResult } from '../lib/types.js';
import { SAMPLE_NOW, SRF_ISSUED, downExtras, fx, okExtras } from './helpers/extraFeeds.js';

const spot = (id: string) => getSpot(id)!;
const bulletin = parseSurfBulletin(fx('nws-srf.txt'), SRF_ISSUED)!;
const surfFeed = { status: 'ok' as const, data: bulletin, source: { name: 'NWS', url: '' }, fetchedAt: '' };
const AT = new Date('2026-12-08T07:00:00Z');
const noBuoy = async (id: string): Promise<FeedResult<never>> => ({ status: 'unavailable', data: null, source: { name: id, url: '' }, fetchedAt: '' });
const base: Feeds = {
  ...okExtras(),
  buoy: noBuoy,
  tides: async (id) => ({ status: 'ok', data: parseHiLo(fx('tide-hilo.json')), source: tideSource(id), fetchedAt: '' }),
  waterLevel: async (id) => ({ status: 'ok', data: parseLatestLevel(fx('water-level.json')), source: levelSource(id), fetchedAt: '' }),
};

describe('each island reads its own sources', () => {
  it('surf comes from the right NWS table (2026-12-07 warning)', () => {
    expect(Object.keys(bulletin.tables)).toHaveLength(5);
    expect(buildSurf(spot('tunnels'), surfFeed, AT).now!.display).toBe('30–40 ft'); // Kauai north
    expect(buildSurf(spot('polihale'), surfFeed, AT).now!.note).toMatch(/shores of Kauaʻi/);
    // Hawaiʻi Island has two tables, and they differ.
    expect(buildSurf(spot('two-step'), surfFeed, AT).now!.value).toBe(Math.max(bulletin.tables['Big Island Leeward']!.shores.West![0]!.hi, bulletin.tables['Big Island Leeward']!.shores.South![0]!.hi));
    expect(buildSurf(spot('laupahoehoe'), surfFeed, AT).now!.value).toBe(Math.max(bulletin.tables['Big Island Windward and Southeast']!.shores.North![0]!.hi, bulletin.tables['Big Island Windward and Southeast']!.shores.East![0]!.hi));
  });

  it('Molokaʻi and Lānaʻi say NWS has no surf table, never Maui’s numbers', () => {
    for (const id of ['papohaku', 'hulopoe']) {
      const s = buildSurf(spot(id), surfFeed, AT);
      expect(s.now).toBeNull();
      expect(s.note).toMatch(/does not issue a surf height forecast for (Molokaʻi|Lānaʻi)/);
    }
  });

  it('the wave model dataset follows the island', () => {
    const ds = (id: string) => /griddap\/(\w+)\.csv/.exec(swanUrl(spot(id).lat, spot(id).lon, AT, spot(id).island))![1];
    expect([ds('tunnels'), ds('hanauma'), ds('halawa'), ds('hulopoe'), ds('olowalu'), ds('two-step')]).toEqual([
      'swan_kauai', 'swan_oahu', 'swan_maui', 'swan_maui', 'swan_maui', 'swan_bigi',
    ]);
  });

  it('wind never comes from another island and always ends at an airport', () => {
    for (const s of SPOTS) {
      const list = windStationsByDistance(s);
      expect(list.every((w) => WIND_STATIONS[w.id].island === s.island), s.id).toBe(true);
      expect(WIND_STATIONS[list.at(-1)!.id].airport, s.id).toBe(true);
    }
    expect(windStationsByDistance(spot('richardson')).at(-1)!.id).toBe('PHTO');
    expect(windStationsByDistance(spot('two-step')).at(-1)!.id).toBe('PHKO');
  });

  it('measured water level comes from the nearest gauge on the island, or none', async () => {
    expect([levelStationFor(spot('hanauma')), levelStationFor(spot('kailua-beach')), levelStationFor(spot('richardson'))]).toEqual(['1612340', '1612480', '1617760']);
    const [hilo, molokai] = await Promise.all(['richardson', 'papohaku'].map((id) => buildConditions(spot(id), SAMPLE_NOW, base)));
    expect(hilo.tide.now!.label).toBe('Water level now (Hilo)');
    expect(molokai.tide.now).toBeNull();
  });
});

describe('spots with no wave buoy', () => {
  it('lead with the wave model and do not report an outage', async () => {
    const c = await buildConditions(spot('two-step'), SAMPLE_NOW, base);
    expect(c.swell.primary).toBeNull();
    expect(c.swell.forecast).not.toBeNull();
    expect(c.clarity!.value!.reasons.join(' ')).toMatch(/because no wave buoy covers it/);
    expect(c.warnings.join(' ')).not.toMatch(/buoy/i);
  });

  it('give no clarity estimate when the model is down too', async () => {
    const c = await buildConditions(spot('two-step'), SAMPLE_NOW, { ...base, ...downExtras });
    expect(c.clarity).toBeNull();
    expect(c.warnings.join(' ')).toMatch(/swell forecast model is unavailable/);
  });

  it('never call the water clear from a far buoy alone', async () => {
    const calm = { observedAt: SAMPLE_NOW.toISOString(), waveHeightM: 0.3, dominantPeriodS: 8, meanDirectionDeg: 200, swell: null, windWave: null, waterTempC: null };
    const far: Feeds = {
      ...base,
      ...downExtras,
      // Lānaʻi's own buoy is down; the Oʻahu ones answer.
      buoy: async (id) => (id === '51213' ? noBuoy(id) : { status: 'ok', data: calm, source: { name: `NDBC ${id}`, url: '' }, fetchedAt: '' }),
    };
    for (const id of ['kumimi', 'hulopoe']) {
      const c = await buildConditions(spot(id), SAMPLE_NOW, far);
      expect(c.swell.significant).not.toBeNull(); // still shown, for reference
      expect(c.clarity).toMatchObject({ value: null, display: 'Unknown' });
    }
  });

  it('say so in the 7-day history', () => {
    expect(historyFeeds(spot('two-step'))).toEqual([]);
    expect(summarizeHistory(spot('two-step'), [], SAMPLE_NOW)[0].note).toBe('No wave buoy covers this spot.');
  });
});
