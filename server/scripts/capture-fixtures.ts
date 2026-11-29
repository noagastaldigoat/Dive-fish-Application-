/**
 * Save real responses from PacIOOS SWAN, NWS and USGS next to the
 * hand-built samples in test/fixtures, so the samples can be checked against
 * (and later replaced by) the real thing.
 *
 *   npx tsx scripts/capture-fixtures.ts
 *
 * Run it from a machine that can reach those hosts (the cloud build container
 * can't). It writes *.captured.* files and prints what each parser makes of them.
 */
import { writeFileSync } from 'node:fs';
import { fetchText } from '../lib/util.js';
import { parseSwanCsv, swanUrl } from '../lib/feeds/swan.js';
import { parseGridWind, parseLatestObservation, parsePoint } from '../lib/feeds/nws.js';
import { flowUrl, parseFlow, runoffLevel } from '../lib/feeds/usgs.js';

const dir = new URL('../test/fixtures/', import.meta.url);
const save = (name: string, body: string) => writeFileSync(new URL(name, dir), body);
const now = new Date();
const geo = { accept: 'application/geo+json' };

async function step(name: string, fn: () => Promise<unknown>) {
  try {
    console.log(`✓ ${name}:`, JSON.stringify(await fn()).slice(0, 300));
  } catch (e) {
    console.log(`✗ ${name}: ${(e as Error).message}`);
  }
}

await step('SWAN Olowalu', async () => {
  const csv = await fetchText(swanUrl(20.809, -156.622, now), 20_000);
  save('swan-olowalu.captured.csv', csv);
  const fc = parseSwanCsv(csv, 20.809, -156.622);
  return fc && { cell: [fc.lat, fc.lon, fc.distanceKm], hours: fc.hours.length, first: fc.hours[0] };
});

await step('NWS PHOG latest', async () => {
  const j = await fetchText('https://api.weather.gov/stations/PHOG/observations/latest', 10_000, geo);
  save('nws-obs.captured.json', j);
  return parseLatestObservation(j);
});

await step('NWS grid for Olowalu', async () => {
  const point = parsePoint(await fetchText('https://api.weather.gov/points/20.8090,-156.6220', 10_000, geo));
  const j = await fetchText(point.forecastGridData, 15_000, geo);
  save('nws-grid.captured.json', j);
  const fc = parseGridWind(j);
  return { url: point.forecastGridData, updatedAt: fc.updatedAt, hours: fc.hours.length, first: fc.hours[0] };
});

for (const id of ['16620000', '16604500', '16614000']) {
  await step(`USGS ${id}`, async () => {
    const j = await fetchText(flowUrl(id, now), 20_000, geo);
    save(`usgs-flow-${id}.captured.json`, j);
    const f = parseFlow(j, now);
    return f && { ...f, ...runoffLevel(f) };
  });
}
