import { describe, expect, it } from 'vitest';
import { SPOTS } from '../lib/spots.js';
import { ISLANDS, island, type IslandId } from '../lib/islands.js';
import { BUOYS } from '../lib/feeds/ndbc.js';
import { TIDE_STATIONS } from '../lib/feeds/tides.js';
import { STREAM_GAUGES } from '../lib/feeds/usgs.js';

/** [south, north, west, east] limits of each island and the water just off it. */
const BOX: Record<IslandId, [number, number, number, number]> = {
  kauai: [21.85, 22.25, -159.8, -159.28],
  oahu: [21.24, 21.72, -158.3, -157.64],
  molokai: [21.03, 21.23, -157.33, -156.7],
  lanai: [20.72, 20.94, -157.07, -156.8],
  maui: [20.55, 21.05, -156.7, -155.95], // with Molokini
  hawaii: [18.9, 20.28, -156.08, -154.8],
};

describe('spot list', () => {
  it('has unique ids', () => {
    const ids = SPOTS.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('covers every island for both divers and fishermen', () => {
    for (const { id } of ISLANDS) {
      const here = SPOTS.filter((s) => s.island === id);
      expect(here.some((s) => s.activities.includes('dive')), id).toBe(true);
      expect(here.some((s) => s.activities.includes('fish')), id).toBe(true);
    }
  });

  it.each(SPOTS.map((s) => [s.id, s] as const))('%s is well formed', (_id, s) => {
    const [south, north, west, east] = BOX[s.island];
    expect(s.lat).toBeGreaterThan(south);
    expect(s.lat).toBeLessThan(north);
    expect(s.lon).toBeGreaterThan(west);
    expect(s.lon).toBeLessThan(east);
    expect(s.activities.length).toBeGreaterThan(0);
    expect(s.surfShores.length).toBeGreaterThan(0);
    expect(s.alertZones).toContain(island(s.island).countyZone);
    expect(s.alertZones.some((z) => z.startsWith('HIZ'))).toBe(true);
    expect(s.alertZones.some((z) => z.startsWith('PHZ'))).toBe(true);
    for (const v of [s.exposure.from, s.exposure.to]) expect(v >= 0 && v < 360).toBe(true);
    // Only Maui may fall back to Kahului's tides.
    if (s.island !== 'maui') expect(s.tideStationId).toBeDefined();
    if (s.tideStationId) expect(TIDE_STATIONS[s.tideStationId]).toBeDefined();
    if (s.streamGaugeId) expect(STREAM_GAUGES[s.streamGaugeId]).toBeDefined();
    for (const b of [...(s.buoyId ? [s.buoyId] : []), ...s.backupBuoyIds]) expect(BUOYS[b]).toBeDefined();
    if (s.island === 'hawaii') expect(s.surfTable).toBeDefined();
  });
});
