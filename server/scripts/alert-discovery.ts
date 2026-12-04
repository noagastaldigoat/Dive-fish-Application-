// Temporary: zones just offshore and just inland of each spot.
import { fetchText } from '../lib/util.js';
import { SPOTS } from '../lib/spots.js';
const geo = { accept: 'application/geo+json' };
const j = async (u: string) => { try { return JSON.parse(await fetchText(u, 20000, geo)); } catch (e) { return { error: (e as Error).message }; } };
for (const s of SPOTS) {
  let { from, to } = s.exposure; if (to < from) to += 360; const mid = ((from + to) / 2) % 360;
  for (const [label, km] of [['in2', -2], ['in1', -1], ['off1', 1], ['off3', 3]] as const) {
    const d = km / 111, r = (mid * Math.PI) / 180;
    const lat = s.lat + d * Math.cos(r), lon = s.lon + (d * Math.sin(r)) / Math.cos((s.lat * Math.PI) / 180);
    const z = await j(`https://api.weather.gov/zones?point=${lat.toFixed(4)},${lon.toFixed(4)}`);
    console.log(s.id, label, lat.toFixed(4), lon.toFixed(4), JSON.stringify((z.features ?? []).map((f: any) => f.properties.id + ' ' + f.properties.name)), z.error ?? '');
  }
}
