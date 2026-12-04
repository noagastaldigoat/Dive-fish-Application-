// Temporary: find which NWS zones each spot falls in and what alerts look like.
import { fetchText } from '../lib/util.js';
import { SPOTS } from '../lib/spots.js';
const geo = { accept: 'application/geo+json' };
const j = async (u: string) => { try { return JSON.parse(await fetchText(u, 20000, geo)); } catch (e) { return { error: (e as Error).message }; } };
for (const s of SPOTS) {
  const z = await j(`https://api.weather.gov/zones?point=${s.lat},${s.lon}`);
  const p = await j(`https://api.weather.gov/points/${s.lat.toFixed(4)},${s.lon.toFixed(4)}`);
  console.log(s.id, JSON.stringify((z.features ?? []).map((f: any) => [f.properties.id, f.properties.type, f.properties.name])), z.error ?? '',
    'points:', p.properties?.forecastZone, p.properties?.county, p.properties?.fireWeatherZone);
}
for (const q of ['area=HI', 'area=PH', 'zone=PHZ119', 'point=20.809,-156.622']) {
  const a = await j(`https://api.weather.gov/alerts/active?${q}`);
  console.log('ALERTS', q, a.error ?? '', (a.features ?? []).length);
  for (const f of (a.features ?? []).slice(0, 12)) {
    const p = f.properties;
    console.log('  ', p.event, '|', p.severity, p.urgency, p.status, p.messageType, '|', p.onset, '→', p.ends ?? p.expires, '| geom:', !!f.geometry, '|', JSON.stringify(p.geocode?.UGC), '|', p.areaDesc);
  }
}
const mz = await j('https://api.weather.gov/zones?type=marine&area=PH');
console.log('MARINE', JSON.stringify((mz.features ?? []).map((f: any) => [f.properties.id, f.properties.name])), mz.error ?? '');
const pz = await j('https://api.weather.gov/zones?type=forecast&area=HI');
console.log('PUBLIC', JSON.stringify((pz.features ?? []).map((f: any) => [f.properties.id, f.properties.name])), pz.error ?? '');
const old = await j('https://api.weather.gov/alerts?area=HI&limit=200');
const byEvent: Record<string, number> = {};
for (const f of old.features ?? []) byEvent[f.properties.event] = (byEvent[f.properties.event] ?? 0) + 1;
console.log('RECENT EVENTS', JSON.stringify(byEvent), old.error ?? '');
const surf = (old.features ?? []).find((f: any) => /Surf/.test(f.properties.event));
if (surf) console.log('SURF SAMPLE', JSON.stringify({ geometry: !!surf.geometry, ...surf.properties, description: surf.properties.description?.slice(0, 600) }, null, 1).slice(0, 4000));
