/**
 * Phase 1 learning logs: hourly spot snapshots and field-check reports.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildConditions } from '../lib/conditions.js';
import { fixtureFeeds } from '../lib/fixtureFeeds.js';
import { getSpot } from '../lib/spots.js';
import { SPOTS } from '../lib/spots.js';
import { MODEL_VERSION, SWELL_LEADS, WIND_LEADS, buildSnapshot, hourStart } from '../lib/snapshot.js';
import { healthHandler, snapshotHandler } from '../lib/handlers.js';
import { clearCache } from '../lib/cache.js';
import { parseFieldCheck, reporterCode, spotIdFromName, splitReports, toInsertSql } from '../lib/fieldReports.js';
import { memoryStore } from './helpers/memoryStore.js';
import type { Spot } from '../lib/types.js';

const TOKEN = 'a'.repeat(64);
const NOW = new Date('2026-11-27T22:05:00Z');
const req = (auth?: string) => new Request('http://x/api/snapshot', { headers: auth ? { authorization: auth } : {} });

beforeEach(() => {
  clearCache();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('buildSnapshot', () => {
  it('records what the app showed, with sources, times and the rules version', async () => {
    const c = await buildConditions(getSpot('olowalu')!, NOW, fixtureFeeds);
    const s = buildSnapshot(c);
    expect(s.spot_id).toBe('olowalu');
    expect(s.taken_at).toBe('2026-11-27T22:00:00.000Z');
    expect(s.model_version).toBe(MODEL_VERSION);
    expect(s.payload.generatedAt).toBe(NOW.toISOString());
    expect(s.payload.clarity?.v).toBe(c.clarity?.display);
    expect(s.payload.clarity?.reasons).toEqual(c.clarity?.value?.reasons);
    expect(s.payload.clarity?.src).toBe(c.clarity?.source.name);
    expect(s.payload.warnings).toEqual(c.warnings);
    expect(s.payload.swellLeads).toHaveLength(SWELL_LEADS.length);
    expect(s.payload.windLeads).toHaveLength(WIND_LEADS.length);
    // The model hour 3 h ahead is stored as [ft, period, direction].
    const h3 = c.swell.forecastHours.find((h) => h.time === '2026-11-28T01:00:00.000Z');
    if (h3) expect(s.payload.swellLeads[1]).toEqual([h3.value, h3.periodS, h3.directionDeg]);
  });

  it('stays compact (release-check findings included): storage is budgeted at about 3 KB a row', async () => {
    const c = await buildConditions(getSpot('honolua')!, NOW, fixtureFeeds);
    expect(JSON.stringify(buildSnapshot(c).payload).length).toBeLessThan(3300);
  });

  it('rounds to the start of the UTC hour', () => {
    expect(hourStart(new Date('2026-12-17T19:59:59.999Z'))).toBe('2026-12-17T19:00:00.000Z');
  });
});

describe('/api/snapshot', () => {
  const build = (spot: Spot, now: Date) => buildConditions(spot, now, fixtureFeeds);

  it('rejects calls without the Vault token', async () => {
    const store = memoryStore(TOKEN);
    expect((await snapshotHandler(req(), store, build, NOW)).status).toBe(401);
    expect((await snapshotHandler(req(`Bearer ${'b'.repeat(64)}`), store, build, NOW)).status).toBe(401);
    expect(store.snapshots.size).toBe(0);
  });

  it('returns 503 when the database is not configured', async () => {
    expect((await snapshotHandler(req(`Bearer ${TOKEN}`), null, build, NOW)).status).toBe(503);
  });

  it('saves one row per spot per hour, and a rerun in the same hour adds nothing', async () => {
    const store = memoryStore(TOKEN);
    const res = await snapshotHandler(req(`Bearer ${TOKEN}`), store, build, NOW);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ saved: SPOTS.length, failed: [] });
    await snapshotHandler(req(`Bearer ${TOKEN}`), store, build, new Date(NOW.getTime() + 20 * 60_000));
    expect(store.snapshots.size).toBe(SPOTS.length);
  });

  it('keeps the other spots when one fails', async () => {
    const store = memoryStore(TOKEN);
    const flaky = (spot: Spot, now: Date) => (spot.id === 'kanaha' ? Promise.reject(new Error('boom')) : build(spot, now));
    const body = await (await snapshotHandler(req(`Bearer ${TOKEN}`), store, flaky, NOW)).json();
    expect(body.failed).toEqual(['kanaha']);
    expect(store.snapshots.size).toBe(SPOTS.length - 1);
  });

  it('answers 503 when the rows cannot be saved', async () => {
    const store = memoryStore(TOKEN);
    const orig = store.addSnapshots;
    store.addSnapshots = async () => { throw new Error('Supabase 500: x'); };
    expect((await snapshotHandler(req(`Bearer ${TOKEN}`), store, build, NOW)).status).toBe(503);
    store.addSnapshots = orig;
  });

  it('health reports snapshot age without failing on it', async () => {
    const store = memoryStore(TOKEN);
    await store.saveFeed('buoy:1', { status: 'ok', data: null, source: { name: '', url: '' }, fetchedAt: new Date().toISOString() });
    const body = await (await healthHandler(store)).json();
    expect(body).toMatchObject({ ingest: 'ok', snapshot: 'none yet' });
  });
});

const REPORT = `FIELD CHECK · Mākena Landing · 2026-12-15 09:30 · Diving
App said: clarity Good, surf 1–2 ft, wind 8 mph ENE, tide Low 10:14a
Saw: clarity Fair (~25 ft), waves 1 ft, wind Light ripples, tide Rising (turned ~10:05), water Clear blue
Notes: slight surge, at the drop-off
From: Kai`;

describe('field-check reports', () => {
  it('reads the text the field-check page makes', () => {
    const r = parseFieldCheck(REPORT);
    if (!r.ok) throw new Error(r.error);
    expect(r.row).toMatchObject({
      spot_id: 'makena',
      observed_at: '2026-12-15T19:30:00.000Z', // 09:30 HST
      activity: 'dive',
      clarity: 3,
      visibility_ft: 25,
      wave_ft: 1,
      wind_on_water: 'ripples',
      tide: 'rising',
      tide_turn_at: '2026-12-15T20:05:00.000Z',
      water_color: 'clear-blue',
      app_said: { clarity: 'Good', surf: '1–2 ft', wind: '8 mph ENE', tide: 'Low 10:14a' },
      notes: 'slight surge, at the drop-off',
      source: 'field-check',
    });
  });

  it('never stores the reporter name', () => {
    const r = parseFieldCheck(REPORT);
    if (!r.ok) throw new Error(r.error);
    expect(r.row.reporter_code).toMatch(/^t-[0-9a-f]{6}$/);
    expect(r.row.reporter_code).toBe(reporterCode(' kai '));
    expect(JSON.stringify(r.row)).not.toMatch(/Kai/);
  });

  it('treats "?" as not observed and rejects a report that saw nothing', () => {
    const r = parseFieldCheck('FIELD CHECK · Olowalu · 2026-12-15 09:30\nSaw: clarity ?, waves ?, wind ?, tide ?, water ?');
    expect(r.ok).toBe(false);
  });

  it('rejects unknown spots and unreadable times', () => {
    expect(parseFieldCheck('FIELD CHECK · Atlantis · 2026-12-15 09:30\nSaw: clarity Good')).toMatchObject({ ok: false, error: /Unknown spot/ });
    expect(parseFieldCheck('FIELD CHECK · Olowalu · yesterday\nSaw: clarity Good')).toMatchObject({ ok: false, error: /Unreadable time/ });
  });

  it('matches spot names without Hawaiian diacritics', () => {
    expect(spotIdFromName('Ahihi-Kinau')).toBe('ahihi');
    expect(spotIdFromName('Kanahā')).toBe('kanaha');
  });

  it('splits a pasted batch and writes safe, re-runnable SQL', () => {
    const batch = `${REPORT}\n\nFIELD CHECK · Olowalu · 2026-12-16 08:00 · Fishing\nSaw: clarity Good, water Clear blue\nNotes: O'ahu boat's wake`;
    const parts = splitReports(batch);
    expect(parts).toHaveLength(2);
    const rows = parts.map((t) => parseFieldCheck(t)).flatMap((r) => (r.ok ? [r.row] : []));
    const sql = toInsertSql(rows);
    expect(sql).toMatch(/on conflict do nothing;/);
    expect(sql).toContain("O''ahu boat''s wake");
    expect(sql).not.toContain('From:');
  });
});
