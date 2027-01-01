import { island } from '../lib/islands.js';
import { describe, expect, it } from 'vitest';
import { alertLevel, alertsForSpot, nearPolygon, parseAlerts, sentenceCase, type ParsedAlert } from '../lib/feeds/alerts.js';
import { buildAlerts, buildConditions, type Feeds } from '../lib/conditions.js';
import { SPOTS, getSpot } from '../lib/spots.js';
import { fixtureFeeds } from '../lib/fixtureFeeds.js';
import { fx, realAlerts } from './helpers/extraFeeds.js';

// The fixtures' advisories run until 2026-12-05 18:00 HST (2026-12-06 04:00 UTC).
const DURING = new Date('2026-12-04T20:00:00Z');
const AFTER = new Date('2026-12-06T05:00:00Z');
const spot = (id: string) => getSpot(id)!;
const events = (id: string, now = DURING) => alertsForSpot(realAlerts(), spot(id), now).map((a) => a.event);

describe('parseAlerts (real NWS Honolulu response, 2026-12-04)', () => {
  const [hsa] = parseAlerts(fx('nws-alerts-hi.json'));

  it('reads the High Surf Advisory', () => {
    expect(hsa.event).toBe('High Surf Advisory');
    expect(hsa.level).toBe('advisory');
    expect(hsa.severity).toBe('Minor');
    expect(hsa.headline).toBe('High surf advisory now in effect until 6 PM HST Saturday');
    expect(hsa.summary).toBe('For north facing shores, surf 14 to 18 feet. For west facing shores, surf 10 to 14 feet.');
    expect(hsa.instruction).toBe("Heed all advice from ocean safety officials. When in doubt, don't go out.");
    expect(hsa.zones).toContain('HIZ045');
    expect(hsa.polygons).toEqual([]);
  });

  it('uses "ends" (end of the hazard), not "expires" (end of this message)', () => {
    expect(hsa.starts).toBe('2026-12-04T13:46:00.000Z');
    expect(hsa.ends).toBe('2026-12-06T04:00:00.000Z');
  });

  it('skips tests, exercises and cancellations', () => {
    const base = JSON.parse(fx('nws-alerts-hi.json'));
    const f = base.features[0];
    const variant = (p: Record<string, unknown>) => ({ ...f, properties: { ...f.properties, ...p } });
    const json = JSON.stringify({ features: [variant({ status: 'Test' }), variant({ status: 'Exercise' }), variant({ messageType: 'Cancel' })] });
    expect(parseAlerts(json)).toEqual([]);
  });

  it('reads zones from affectedZones when geocode is missing', () => {
    const f = JSON.parse(fx('nws-alerts-hi.json')).features[0];
    delete f.properties.geocode;
    expect(parseAlerts(JSON.stringify({ features: [f] }))[0].zones).toContain('HIZ017');
  });
});

describe('alertLevel and sentenceCase', () => {
  it('ranks by event name', () => {
    expect(alertLevel('High Surf Warning')).toBe('warning');
    expect(alertLevel('Tsunami Warning')).toBe('warning');
    expect(alertLevel('Flash Flood Watch')).toBe('watch');
    expect(alertLevel('Wind Advisory')).toBe('advisory');
    expect(alertLevel('Special Weather Statement')).toBe('statement');
  });
  it('keeps HST, AM/PM and day names readable', () => {
    expect(sentenceCase('SMALL CRAFT ADVISORY REMAINS IN EFFECT UNTIL 6 PM HST SATURDAY')).toBe(
      'Small craft advisory remains in effect until 6 PM HST Saturday',
    );
  });
});

describe('alertsForSpot: which Maui spots the 2026-12-04 advisories reach', () => {
  it('north shore spots get the High Surf Advisory and the Small Craft Advisory', () => {
    // Kanahā's entry point is just offshore (marine zone PHZ117); a point
    // query would have missed the shore advisory for HIZ045.
    expect(events('kanaha')).toEqual(['High Surf Advisory', 'Small Craft Advisory']);
    expect(events('kahului-breakwall')).toEqual(['High Surf Advisory', 'Small Craft Advisory']);
  });

  it('Honolua (Maui Windward West) gets the surf advisory and the Pailolo Channel one', () => {
    expect(events('honolua')).toEqual(['High Surf Advisory', 'Small Craft Advisory']);
  });

  it('south and west Maui shores were not under the surf advisory', () => {
    expect(events('olowalu')).toEqual([]);
    expect(events('makena')).toEqual([]);
    expect(events('molokini')).toEqual([]);
    // ʻĀhihi borders the Alenuihaha Channel, which had a Small Craft Advisory.
    expect(events('ahihi')).toEqual(['Small Craft Advisory']);
  });

  it('drops alerts once they have ended', () => {
    for (const s of SPOTS) expect(events(s.id, AFTER)).toEqual([]);
  });

  it('lists warnings before advisories', () => {
    const warn: ParsedAlert = { ...realAlerts()[0], id: 'w', event: 'High Surf Warning', level: 'warning' };
    const list = alertsForSpot([...realAlerts(), warn], spot('kanaha'), DURING).map((a) => a.event);
    expect(list[0]).toBe('High Surf Warning');
  });

  it('does not leak matching internals to the app', () => {
    const [a] = alertsForSpot(realAlerts(), spot('kanaha'), DURING);
    expect(a).not.toHaveProperty('zones');
    expect(a).not.toHaveProperty('polygons');
  });

  it('every spot has a shore or water zone and its county', () => {
    for (const s of SPOTS) {
      expect(s.alertZones).toContain(island(s.island).countyZone);
      expect(s.alertZones.some((z) => z.startsWith('PHZ'))).toBe(true);
    }
  });
});

describe('polygon alerts (Flash Flood Warnings)', () => {
  // A small box around ʻĪao Valley, west of Wailuku.
  const iao: [number, number][] = [
    [-156.56, 20.87], [-156.5, 20.87], [-156.5, 20.9], [-156.56, 20.9], [-156.56, 20.87],
  ];
  const ffw: ParsedAlert = {
    ...realAlerts()[0], id: 'ffw', event: 'Flash Flood Warning', level: 'warning', zones: ['HIC009'], polygons: [iao],
  };

  it('match by distance, not by county', () => {
    // Same county, but Mākena is ~25 km away: no warning there.
    expect(alertsForSpot([ffw], spot('makena'), DURING)).toEqual([]);
    // Kahului Breakwall is ~2 km from the box's edge: within reach.
    expect(alertsForSpot([ffw], spot('kahului-breakwall'), DURING).map((a) => a.event)).toEqual(['Flash Flood Warning']);
  });

  it('nearPolygon: inside, near, and far', () => {
    expect(nearPolygon(20.88, -156.53, iao)).toBe(true);
    expect(nearPolygon(20.88, -156.475, iao)).toBe(true); // ~2.6 km east
    expect(nearPolygon(20.65, -156.44, iao)).toBe(false);
  });
});

describe('buildAlerts and the spot page', () => {
  const s = spot('kanaha');
  const src = { name: 'NWS', url: '' };

  it('never claims "no alerts" when NWS could not be reached', () => {
    const sec = buildAlerts(s, { status: 'unavailable', data: null, source: src, fetchedAt: '' }, DURING);
    expect(sec).toMatchObject({ items: [], status: 'unavailable', checkedAt: null });
  });

  it('passes through a cached list with its status', () => {
    const sec = buildAlerts(s, { status: 'cached', data: realAlerts(), source: src, fetchedAt: '2026-12-04T19:00:00Z' }, DURING);
    expect(sec.status).toBe('cached');
    expect(sec.items).toHaveLength(2);
  });

  it('conditions include alerts, and an outage adds a warning telling people where to look', async () => {
    const down: Feeds = { ...fixtureFeeds, alerts: async () => ({ status: 'unavailable', data: null, source: src, fetchedAt: '', error: 'HTTP 503' }) };
    const c = await buildConditions(s, DURING, down);
    expect(c.alerts.status).toBe('unavailable');
    expect(c.warnings.join(' ')).toMatch(/NWS alerts could not be checked.*weather\.gov\/hfo/);

    const ok = await buildConditions(s, DURING, fixtureFeeds);
    expect(ok.alerts.items.map((a) => a.event)).toEqual(['High Surf Advisory', 'Small Craft Advisory']);
    expect(ok.warnings.join(' ')).not.toMatch(/NWS alerts/);
  });
});
