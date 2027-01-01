// TEMPORARY second pass: coordinates, zone types, gauge names. Removed after the run.
const UA = { 'User-Agent': 'hawaii-conditions-app/0.1 (feed check)' };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const j = async (u: string) => { const r = await fetch(u, { headers: UA, signal: AbortSignal.timeout(12000) }); if (!r.ok) throw new Error(`${r.status}`); return r.json() as any; };
const say = (...a: unknown[]) => console.log('@@', ...a);
const tr = async (n: string, f: () => Promise<void>) => { try { await f(); } catch (e) { say('FAIL', n, (e as Error).message); } };
const Q = ['Waimea Bay Beach Park','Waimea Bay, Pupukea','Queens Surf Beach','Kapiolani Regional Park beach','Kealia Beach','Keālia Beach, Kauai','Murphy Beach','Kumimi Beach','Murphys Beach, Molokai','Halawa Beach Park, Molokai','Hālawa Bay','Hulopoe Beach Park','Hulopoʻe Beach','Manele Harbor','Kaiolohia','Shipwreck Beach','Kahaluu Beach Park','Kahaluʻu Beach','Kailua Pier','Kamakahonu Beach','Keahole Point','Garden Eel','Laupahoehoe Point','Laupāhoehoe Beach Park','Richardson Beach','Richardson Ocean Park','Punaluu Beach','Punaluʻu Beach Park','South Point Park','Ka Lae','Koloa Landing','Puako Bay','Waikoloa Anaehoomalu Bay','Honolua'];
const G = '16103000 16108000 16097500 16060000 16071500 16031000 16330000 16325000 16210500 16296500 16254000 16249000 16211600 16211800 16238000 16247100 16212490 16400000 16414200 16717000 16717700 16704000 16759600 16770500 16756100 16751500'.split(' ');
await Promise.all([
  (async () => { for (const q of Q) { await tr(q, async () => { const r = await j(`https://nominatim.openstreetmap.org/search?format=json&limit=4&countrycodes=us&viewbox=-160.6,22.4,-154.7,18.8&bounded=1&q=${encodeURIComponent(q)}`); for (const x of r) say('GEO', q, '|', (+x.lat).toFixed(4), (+x.lon).toFixed(4), x.class + '/' + x.type, x.display_name.slice(0, 90)); if (!r.length) say('GEO', q, 'none'); }); await sleep(1100); } })(),
  (async () => { for (const p of ['21.269,-157.694', '19.479,-155.932']) await tr('z', async () => { for (const f of (await j(`https://api.weather.gov/zones?point=${p}`)).features) say('ZT', p, f.properties.id, f.properties.type, f.properties.name); }); })(),
  ...G.map((g) => tr(g, async () => { const a = await j(`https://api.waterdata.usgs.gov/ogcapi/v0/collections/monitoring-locations/items/USGS-${g}?f=json`); say('GAUGE', g, a.properties.monitoring_location_name, a.geometry.coordinates.join(',')); })),
]);
