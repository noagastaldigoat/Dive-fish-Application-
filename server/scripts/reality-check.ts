export {};
/**
 * Phase 7 reality check: what the live app says vs the raw public sources,
 * fetched independently at the same moment.  npx tsx scripts/reality-check.ts
 */
const APP = (process.env.BASE_URL ?? 'https://dive-fish-application-server.vercel.app').replace(/\/+$/, '');
const UA = { 'User-Agent': 'maui-conditions-app/0.1 (reality check)' };
async function get(url: string, headers: Record<string, string> = {}) {
  const r = await fetch(url, { headers: { ...UA, ...headers }, signal: AbortSignal.timeout(25_000) });
  const t = await r.text();
  if (!r.ok) throw new Error(`HTTP ${r.status} ${url.slice(0, 120)} ${t.slice(0, 200)}`);
  return t;
}
const j = async (url: string, h: Record<string, string> = {}) => JSON.parse(await get(url, h));
const safe = async (name: string, f: () => Promise<unknown>) => {
  try { const v = await f(); console.log(`\n### ${name}\n` + (typeof v === 'string' ? v : JSON.stringify(v, null, 1))); }
  catch (e) { console.log(`\n### ${name}\nERROR ${(e as Error).message}`); }
};
const hst = (iso: string) => new Date(Date.parse(iso) - 10 * 3600e3).toISOString().slice(5, 16).replace('T', ' ');
console.log('Run at', new Date().toISOString(), 'HST', hst(new Date().toISOString()));

const spots = (await j(`${APP}/api/spots`)).spots as { id: string; lat: number; lon: number; name: string }[];
for (const s of spots) {
  await safe(`APP ${s.id}`, async () => {
    const c = await j(`${APP}/api/conditions?spot=${s.id}`);
    const r = (x: any) => (x ? `${x.display} [${x.kind}${x.stale ? ',STALE' : ''}] ${x.source?.name} @${x.observedAt ? hst(x.observedAt) : '-'}` : null);
    return {
      clarity: r(c.clarity), clarityReasons: c.clarity?.value?.reasons,
      sig: r(c.swell.significant), primary: r(c.swell.primary), windswell: r(c.swell.secondary), swan: r(c.swell.forecast), swanNote: c.swell.forecast?.note,
      tideNow: r(c.tide.now), tideNext: c.tide.next.map((t: any) => `${t.type} ${t.heightFt} ${hst(t.time)}`),
      windMeasured: r(c.wind.measured), windNote: c.wind.measured?.note, windFc: r(c.wind.forecast),
      runoff: r(c.runoff.reading), runoffNote: c.runoff.reading?.note ?? c.runoff.note,
      alerts: c.alerts.items.map((a: any) => a.event ?? a.headline), sun: c.sunMoon, warnings: c.warnings,
    };
  });
}

// ---- Buoys ---------------------------------------------------------------
for (const id of ['51205', '51213', '51201', '51202', '51211', '51203', '51204', '51206']) {
  await safe(`NDBC ${id} txt+spec head`, async () => {
    const t = (await get(`https://www.ndbc.noaa.gov/data/realtime2/${id}.txt`)).split('\n').slice(0, 4).join('\n');
    const s = await get(`https://www.ndbc.noaa.gov/data/realtime2/${id}.spec`).then((x) => x.split('\n').slice(0, 4).join('\n')).catch((e) => String(e));
    return t + '\n' + s;
  });
}
await safe('CDIP latest 187 Pauwela / 239 Lanai (thredds)', async () => {
  const out: string[] = [];
  for (const st of ['187', '239']) {
    try { out.push(st + ': ' + (await get(`https://thredds.cdip.ucsd.edu/thredds/dodsC/cdip/realtime/${st}p1_rt.nc.ascii?waveTime[-1:1:-1]`)).slice(-200)); }
    catch (e) { out.push(st + ': ' + (e as Error).message); }
  }
  return out.join('\n');
});

// ---- Tides ---------------------------------------------------------------
await safe('CO-OPS tide prediction stations near Maui', async () => {
  const d = await j('https://api.tidesandcurrents.noaa.gov/mdapi/prod/webapi/stations.json?type=tidepredictions');
  return d.stations.filter((x: any) => x.lat > 20.4 && x.lat < 21.2 && x.lng > -157.1 && x.lng < -155.9)
    .map((x: any) => `${x.id} ${x.name} ${x.lat},${x.lng} type=${x.type} ref=${x.reference_id ?? ''}`);
});
const day = (d: Date) => d.toISOString().slice(0, 10).replace(/-/g, '');
const now = new Date();
const b = day(new Date(now.getTime() - 12 * 3600e3)), e = day(new Date(now.getTime() + 36 * 3600e3));
const stationsJson = await j('https://api.tidesandcurrents.noaa.gov/mdapi/prod/webapi/stations.json?type=tidepredictions').catch(() => ({ stations: [] }));
const near = stationsJson.stations.filter((x: any) => x.lat > 20.4 && x.lat < 21.2 && x.lng > -157.1 && x.lng < -155.9);
for (const st of near) {
  await safe(`CO-OPS hilo ${st.id} ${st.name}`, async () => {
    const d = await j(`https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?station=${st.id}&product=predictions&datum=MLLW&units=english&time_zone=gmt&interval=hilo&format=json&application=maui_conditions&begin_date=${b}&end_date=${e}`);
    return d.error ? d.error : d.predictions.map((p: any) => `${p.type} ${p.v} ${hst(p.t.replace(' ', 'T') + ':00Z')}`).join(' | ');
  });
}
await safe('CO-OPS Kahului water level latest + prediction now', async () => {
  const wl = await j('https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?station=1615680&product=water_level&datum=MLLW&units=english&time_zone=gmt&format=json&application=maui_conditions&date=latest');
  const pr = await j('https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?station=1615680&product=predictions&datum=MLLW&units=english&time_zone=gmt&format=json&application=maui_conditions&date=latest');
  return { wl: wl.data ?? wl.error, pred: pr.predictions?.slice(0, 2) ?? pr.error };
});

// ---- Wind ----------------------------------------------------------------
const geo = { accept: 'application/geo+json' };
for (const s of spots) {
  await safe(`NWS stations for grid of ${s.id} (nearest 8, latest obs)`, async () => {
    const p = await j(`https://api.weather.gov/points/${s.lat.toFixed(4)},${s.lon.toFixed(4)}`, geo);
    const st = await j(p.properties.observationStations, geo);
    const rows: string[] = [`grid ${p.properties.gridId} ${p.properties.gridX},${p.properties.gridY}`];
    for (const f of st.features.slice(0, 8)) {
      const id = f.properties.stationIdentifier; const [lon, lat] = f.geometry.coordinates;
      const km = Math.round(Math.hypot((lat - s.lat) * 111, (lon - s.lon) * 104));
      try {
        const o = await j(`https://api.weather.gov/stations/${id}/observations?limit=3`, geo);
        const x = o.features.find((q: any) => q.properties.windSpeed?.value !== null)?.properties;
        rows.push(`${id} ${f.properties.name} ${km}km: ${x ? `${Math.round(x.windSpeed.value * 0.621)} mph g${x.windGust?.value == null ? '-' : Math.round(x.windGust.value * 0.621)} dir ${x.windDirection?.value} @${hst(x.timestamp)}` : 'no wind'}`);
      } catch (er) { rows.push(`${id} ${km}km ERR ${(er as Error).message.slice(0, 60)}`); }
    }
    return rows;
  });
}

// ---- SWAN + official surf forecast ----------------------------------------
await safe('NWS Surf Zone/Surf forecast (SRF) HFO latest', async () => {
  const list = await j('https://api.weather.gov/products/types/SRF/locations/HFO', geo);
  const p = await j(list['@graph'][0]['@id'], geo);
  return p.productText;
});
await safe('NWS Coastal Waters (CWF) HFO latest, Maui part', async () => {
  const list = await j('https://api.weather.gov/products/types/CWF/locations/HFO', geo);
  const p = await j(list['@graph'][0]['@id'], geo);
  const t: string = p.productText; const i = t.indexOf('Maui County Windward'); return t.slice(0, 600) + '\n...\n' + t.slice(Math.max(0, i - 50), i + 2500);
});
await safe('PacIOOS Hui water quality (Maui turbidity) last rows', async () => {
  return (await get('https://pae-paha.pacioos.hawaii.edu/erddap/tabledap/hui_water_quality.csv?time,station_id,latitude,longitude,turbidity&time%3E=2026-09-01&orderBy(%22time%22)')).split('\n').slice(-25).join('\n');
});

// ---- SWAN cells around each spot (is the nearest cell representative?) ------
await safe('SWAN cells within ~2.5 km (current hour, Hs ft)', async () => {
  const out: string[] = [];
  const t = new Date(Math.floor(Date.now() / 3600e3) * 3600e3).toISOString().replace('.000', '');
  for (const s of spots) {
    const B = 0.022;
    const q = `shgt[(${t})][0][(${(s.lat - B).toFixed(3)}):1:(${(s.lat + B).toFixed(3)})][(${(s.lon + 360 - B).toFixed(3)}):1:(${(s.lon + 360 + B).toFixed(3)})]`;
    try {
      const csv = (await get(`https://pae-paha.pacioos.hawaii.edu/erddap/griddap/swan_maui.csv?${encodeURI(q)}`)).trim().split('\n').slice(2);
      const cells = csv.map((l) => l.split(',')).filter((p) => p[4] !== 'NaN').map((p) => ({ lat: +p[2], lon: +p[3] - 360, ft: +p[4] * 3.28084 }))
        .map((c) => ({ ...c, km: Math.hypot((c.lat - s.lat) * 111, (c.lon - s.lon) * 104) })).sort((a, b) => a.km - b.km);
      const band = (lo: number, hi: number) => { const x = cells.filter((c) => c.km >= lo && c.km < hi).map((c) => c.ft); return x.length ? `${Math.min(...x).toFixed(1)}-${Math.max(...x).toFixed(1)}` : '-'; };
      out.push(`${s.id}: nearest ${cells[0]?.ft.toFixed(1)} ft @${cells[0]?.km.toFixed(1)}km | 0-0.6km ${band(0, 0.6)} | 0.6-1.2km ${band(0.6, 1.2)} | 1.2-2.5km ${band(1.2, 2.5)}`);
    } catch (e) { out.push(`${s.id}: ${(e as Error).message.slice(0, 150)}`); }
  }
  return out;
});
await safe('Hui water quality dataset variables', async () => (await get('https://pae-paha.pacioos.hawaii.edu/erddap/info/hui_water_quality/index.csv')).split('\n').filter((l) => l.startsWith('variable')).join('\n'));
