import { describe, expect, it } from 'vitest';
import { SPOTS } from '../lib/spots.js';
import { TIDE_STATIONS } from '../lib/feeds/tides.js';
import { STREAM_GAUGES } from '../lib/feeds/usgs.js';

describe('spot list', () => {
  it('has unique ids', () => {
    const ids = SPOTS.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it.each(SPOTS.map((s) => [s.id, s] as const))('%s is well formed', (_id, s) => {
    // Maui and Molokini
    expect(s.lat).toBeGreaterThan(20.55);
    expect(s.lat).toBeLessThan(21.05);
    expect(s.lon).toBeGreaterThan(-156.7);
    expect(s.lon).toBeLessThan(-155.95);
    expect(s.activities.length).toBeGreaterThan(0);
    expect(s.surfShores.length).toBeGreaterThan(0);
    expect(s.alertZones).toContain('HIC009');
    expect(s.alertZones.some((z) => z.startsWith('PHZ'))).toBe(true);
    for (const v of [s.exposure.from, s.exposure.to]) expect(v >= 0 && v < 360).toBe(true);
    if (s.tideStationId) expect(TIDE_STATIONS[s.tideStationId]).toBeDefined();
    if (s.streamGaugeId) expect(STREAM_GAUGES[s.streamGaugeId]).toBeDefined();
  });
});
