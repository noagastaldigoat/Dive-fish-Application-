// TEMPORARY: checks which public feeds answer for each island. Removed after the run.
import { fetchStreamFlow } from '../lib/feeds/usgs.js';
import { fetchStationWind } from '../lib/feeds/nws.js';
import { fetchBuoy } from '../lib/feeds/ndbc.js';
import { parseSwanCsv, swanUrl, swanNow } from '../lib/feeds/swan.js';
import { distanceKm } from '../lib/util.js';
const UA = { 'User-Agent': 'hawaii-conditions-app/0.1 (feed check)' };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function txt(u: string, h: Record<string, string> = {}) {
  const r = await fetch(u, { headers: { ...UA, ...h }, signal: AbortSignal.timeout(12000) });
  const t = await r.text();
  if (!r.ok) throw new Error(`${r.status} ${t.slice(0, 120)}`);
  return t;
}
const j = async (u: string) => JSON.parse(await txt(u));
const say = (...a: unknown[]) => console.log('@@', ...a);
const tr = async (n: string, f: () => Promise<void>) => { try { await f(); } catch (e) { say('FAIL', n, (e as Error).message); } };
type S = [string, string, number, number, string];
const SPOTS: S[] = [
 ['oahu','Hanauma Bay',21.269,-157.694,'Hanauma Bay, Honolulu'],['oahu','China Walls',21.262,-157.711,'China Walls, Honolulu'],['oahu','Kewalo Basin',21.290,-157.858,'Kewalo Basin, Honolulu'],['oahu','Waikiki (Queens)',21.272,-157.826,'Queens Beach, Waikiki'],['oahu','Electric Beach',21.354,-158.131,'Kahe Point Beach Park'],['oahu','Pokai Bay',21.443,-158.190,'Pokai Bay'],['oahu','Makaha',21.477,-158.222,'Makaha Beach Park'],['oahu','Sharks Cove',21.650,-158.063,"Shark's Cove, Pupukea"],['oahu','Waimea Bay',21.640,-158.066,'Waimea Bay, Oahu'],['oahu','Haleiwa',21.593,-158.109,'Haleiwa Alii Beach Park'],['oahu','Mokuleia',21.581,-158.190,'Mokuleia Beach Park'],['oahu','Kahana Bay',21.556,-157.873,'Kahana Bay'],['oahu','Kailua Beach',21.399,-157.727,'Kailua Beach Park, Hawaii'],['oahu','Makapuu',21.311,-157.660,'Makapuu Beach'],
 ['kauai','Tunnels (Makua)',22.225,-159.560,'Tunnels Beach, Kauai'],['kauai','Hanalei Bay',22.211,-159.503,'Hanalei Bay'],['kauai','Anini',22.225,-159.450,'Anini Beach, Kauai'],['kauai','Kealia',22.098,-159.306,'Kealia Beach, Kauai'],['kauai','Lydgate',22.039,-159.336,'Lydgate Beach Park'],['kauai','Nawiliwili',21.953,-159.355,'Nawiliwili Harbor'],['kauai','Koloa Landing',21.877,-159.462,'Koloa Landing'],['kauai','Poipu',21.873,-159.455,'Poipu Beach Park'],['kauai','Salt Pond',21.899,-159.606,'Salt Pond Beach Park, Kauai'],['kauai','Polihale',22.083,-159.766,'Polihale State Park'],
 ['molokai','Kumimi (Murphys)',21.128,-156.744,'Kumimi Beach, Molokai'],['molokai','Halawa Bay',21.160,-156.735,'Halawa Bay, Molokai'],['molokai','Kaunakakai Wharf',21.083,-157.030,'Kaunakakai Harbor'],['molokai','Papohaku',21.178,-157.252,'Papohaku Beach'],
 ['lanai','Hulopoe Bay',20.739,-156.896,'Hulopoe Bay'],['lanai','Cathedrals',20.734,-156.920,'Cathedrals dive site Lanai'],['lanai','Kaumalapau',20.786,-156.993,'Kaumalapau Harbor'],['lanai','Shipwreck Beach',20.921,-156.910,'Shipwreck Beach, Lanai'],
 ['hawaii','Honaunau (Two Step)',19.423,-155.913,'Two Step, Honaunau'],['hawaii','Kealakekua Bay',19.479,-155.932,'Kealakekua Bay'],['hawaii','Kahaluu',19.580,-155.968,'Kahaluu Beach Park, Kailua-Kona'],['hawaii','Kailua Pier',19.639,-155.997,'Kailua Pier, Kailua-Kona'],['hawaii','Garden Eel Cove',19.737,-156.055,'Garden Eel Cove'],['hawaii','Puako',19.972,-155.848,'Puako, Hawaii'],['hawaii','Hapuna',19.992,-155.827,'Hapuna Beach'],['hawaii','Mahukona',20.184,-155.902,'Mahukona Beach Park'],['hawaii','Laupahoehoe',19.994,-155.240,'Laupahoehoe Point Beach Park'],['hawaii','Richardson',19.735,-155.014,'Richardson Ocean Park, Hilo'],['hawaii','Pohoiki',19.459,-154.842,'Pohoiki, Hawaii'],['hawaii','Punaluu',19.135,-155.504,'Punaluu Black Sand Beach'],['hawaii','South Point',18.913,-155.683,'Ka Lae, Hawaii'],
];
const near = <T extends { lat: number; lon: number }>(la: number, lo: number, xs: T[], n: number) =>
  xs.map((x) => ({ ...x, km: Math.round(distanceKm(la, lo, x.lat, x.lon)) })).sort((a, b) => a.km - b.km).slice(0, n);
const now = new Date();
const PART = process.env.PART ?? '';
if (PART === 'general') {

await tr('erddap', async () => {
  const c = await txt('https://pae-paha.pacioos.hawaii.edu/erddap/search/index.csv?page=1&itemsPerPage=100&searchFor=swan');
  const ids = [...new Set([...c.matchAll(/\bswan_[a-z_0-9]+/g)].map((m) => m[0]))];
  say('SWAN ids', ids.join(' '));
  for (const id of ids) await tr(id, async () => {
    const d = await txt(`https://pae-paha.pacioos.hawaii.edu/erddap/griddap/${id}.das`);
    const g = (k: string) => new RegExp(`${k} "?([^";]+)`).exec(d)?.[1];
    say('SWAN', id, g('geospatial_lat_min'), g('geospatial_lat_max'), g('geospatial_lon_min'), g('geospatial_lon_max'), 'res', g('geospatial_lat_resolution'), 'end', g('time_coverage_end'));
  });
});
await tr('buoys', async () => {
  const t = await txt('https://www.ndbc.noaa.gov/activestations.xml');
  for (const m of t.matchAll(/<station id="(\w+)" lat="([-\d.]+)" lon="([-\d.]+)"[^>]*name="([^"]*)"[^>]*type="(\w+)"/g)) {
    const [la, lo] = [+m[2], +m[3]];
    if (la > 18 && la < 23.5 && lo > -161.5 && lo < -153.5 && m[5] === 'buoy') {
      const f = await fetchBuoy(m[1]);
      say('BUOY', m[1], la, lo, m[4], f.status, f.data?.observedAt ?? f.error, f.data?.waveHeightM ?? '');
    }
  }
});
let tide: any[] = [];
await tr('tides', async () => {
  const a = await j('https://api.tidesandcurrents.noaa.gov/mdapi/prod/webapi/stations.json?type=tidepredictions');
  tide = a.stations.filter((s: any) => s.lat > 18 && s.lat < 23 && s.lng > -161 && s.lng < -154).map((s: any) => ({ id: s.id, name: s.name, lat: s.lat, lon: s.lng, type: s.type }));
  for (const s of tide) say('TIDE', s.id, s.type, s.lat, s.lon, s.name);
  const w = await j('https://api.tidesandcurrents.noaa.gov/mdapi/prod/webapi/stations.json?type=waterlevels');
  for (const s of w.stations.filter((s: any) => s.state === 'HI')) say('LEVEL', s.id, s.name, s.lat, s.lng);
});
let wind: any[] = [];
await tr('wind', async () => {
  const all: any[] = [];
  let u = 'https://api.weather.gov/stations?state=HI&limit=500';
  for (let p = 0; p < 5 && u; p++) { const a = await j(u); if (!a.features.length) break; all.push(...a.features); u = a.pagination?.next; }
  say('WIND stations', all.length);
  const st = all.map((f) => ({ id: f.properties.stationIdentifier, name: f.properties.name, lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0] }));
  const use = st.filter((x) => SPOTS.some((s) => distanceKm(s[2], s[3], x.lat, x.lon) <= 12) || /^PH/.test(x.id));
  for (let i = 0; i < use.length; i += 8) await Promise.all(use.slice(i, i + 8).map(async (x) => { const f = await fetchStationWind(x.id); say('WIND', x.id, x.lat.toFixed(4), x.lon.toFixed(4), x.name, f.status, f.data ? `${f.data.observedAt} ${f.data.speedMph}` : f.error); }));
});
let gauges: any[] = [];
await tr('usgs', async () => {
  let u = 'https://api.waterdata.usgs.gov/ogcapi/v0/collections/latest-continuous/items?f=json&parameter_code=00060&bbox=-160.6,18.8,-154.7,22.4&limit=500';
  const a = await j(u);
  for (const f of a.features) { const p = f.properties, [lo, la] = f.geometry.coordinates; if (Date.now() - Date.parse(p.time) < 3 * 86400000) gauges.push({ id: p.monitoring_location_id.replace('USGS-', ''), lat: la, lon: lo, t: p.time, v: p.value }); }
  for (const g of gauges) say('GAUGE', g.id, g.lat.toFixed(4), g.lon.toFixed(4), g.v);
  say('USGS live discharge gauges', gauges.length, 'of', a.features.length);
});
await tr('srf', async () => {
  const l = await j('https://api.weather.gov/products/types/SRF/locations/HFO');
  const p = await j(l['@graph'][0]['@id']);
  say('SRF', p.issuanceTime, JSON.stringify(p.productText.split('\n').filter((x: string) => /^(HIZ|[A-Z][A-Za-z ,]+-$)|Facing/.test(x))));
});
}
const DS: Record<string, string[]> = { oahu: ['swan_oahu'], kauai: ['swan_kauai'], molokai: ['swan_maui'], lanai: ['swan_maui'], hawaii: ['swan_bigi', 'swan_hawaii', 'swan_bigisland'] };
const names = new Map<string, string>();
const mine = SPOTS.filter((s) => s[0] === PART);
await Promise.all([(async () => { for (const [isl, n, la, lo, q] of mine) {
  await tr(`geo ${n}`, async () => {
    const r = await j(`https://nominatim.openstreetmap.org/search?format=json&limit=1&viewbox=-160.6,22.4,-154.7,18.8&bounded=1&q=${encodeURIComponent(q)}`);
    say('GEO', isl, n, r[0] ? `${(+r[0].lat).toFixed(4)},${(+r[0].lon).toFixed(4)} off ${distanceKm(la, lo, +r[0].lat, +r[0].lon).toFixed(1)}km ${r[0].display_name.slice(0, 70)}` : 'none');
  });
  await sleep(1100);
} })(), (async () => { for (let i = 0; i < mine.length; i += 3) await Promise.all(mine.slice(i, i + 3).map(async ([isl, n, la, lo]) => {
  await tr(`zones ${n}`, async () => {
    const z = new Set<string>();
    for (const [dy, dx] of [[0, 0], [0.012, 0], [-0.012, 0], [0, 0.012], [0, -0.012]]) {
      const a = await j(`https://api.weather.gov/zones?point=${(la + dy).toFixed(4)},${(lo + dx).toFixed(4)}`);
      for (const f of a.features) if (/^(HIZ|HIC|PHZ)/.test(f.properties.id)) { z.add(f.properties.id); names.set(f.properties.id, f.properties.name); }
    }
    say('ZONES', isl, n, [...z].join(','));
  });
  for (const ds of DS[isl]) await tr(`swan ${n} ${ds}`, async () => {
    const fc = parseSwanCsv(await txt(swanUrl(la, lo, now).replace('swan_maui', ds)), la, lo);
    const h = fc && swanNow(fc, now);
    say('SWANPT', isl, n, ds, fc ? `cell ${fc.distanceKm}km hours ${fc.hours.length} now ${h?.heightM?.toFixed(2)}m` : 'no cell');
  });
})); })()]);
say('ZONENAMES', JSON.stringify([...names]));
