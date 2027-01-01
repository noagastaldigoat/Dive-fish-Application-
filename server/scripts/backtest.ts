/**
 * Backtest on live data. Two parts, printed as Markdown:
 *   1. Every spot's live data through the release check (lib/releaseCheck.ts).
 *   2. The last 45 days of wave model and tide predictions against what buoys
 *      and gauges measured (lib/backtest.ts).
 *   npx tsx scripts/backtest.ts [--out result.json]
 * Exits 1 only if the run itself produced nothing; bad data is a finding.
 */
import { appendFileSync, writeFileSync } from 'node:fs';
import { correctWalkForward, missedBig, pairUp, persistence, sameHours, score, type Point } from '../lib/backtest.js';
import { buildConditions, liveFeeds, type Feeds } from '../lib/conditions.js';
import { BUOYS, parseNdbcTable } from '../lib/feeds/ndbc.js';
import { parseSwanCsv } from '../lib/feeds/swan.js';
import { LEVEL_STATIONS } from '../lib/feeds/tides.js';
import { ISLANDS, type IslandId } from '../lib/islands.js';
import { checkSpot } from '../lib/releaseCheck.js';
import { buildSnapshot } from '../lib/snapshot.js';
import { SPOTS } from '../lib/spots.js';
import { M_TO_FT, fetchText, noaaGmtToIso } from '../lib/util.js';

const DAY = 86_400_000;
const now = new Date();
const lines: string[] = [];
const say = (s = '') => { lines.push(s); console.log(s); };
const f1 = (n: number) => n.toFixed(1);
const signed = (n: number) => (n >= 0 ? '+' : '') + n.toFixed(1);

// ---- 1. Every spot through the release check -------------------------------
const results: { spot: string; island: IslandId; ms: number; bytes: number; checks: ReturnType<typeof checkSpot>; clarity: string | null }[] = [];
const broke: string[] = [];
// Keep the reason behind each missing forecast: the app only shows that it is missing.
const reasons = new Map<string, string[]>();
const note = (feed: string, spot: string, e?: string) => { if (e) reasons.set(`${feed}: ${e}`, [...(reasons.get(`${feed}: ${e}`) ?? []), spot]); };
const feeds: Feeds = {
  ...liveFeeds,
  windForecast: async (s, n) => { const r = await liveFeeds.windForecast(s, n); note('wind forecast', s.id, r.error); return r; },
  swan: async (s, n) => { const r = await liveFeeds.swan(s, n); note('wave model', s.id, r.error); return r; },
};
const queue = [...SPOTS];
await Promise.all(
  Array.from({ length: 4 }, async () => {
    for (let s = queue.shift(); s; s = queue.shift()) {
      const t = Date.now();
      try {
        const c = await buildConditions(s, now, feeds);
        results.push({ spot: s.id, island: s.island, ms: Date.now() - t, bytes: JSON.stringify(buildSnapshot(c)).length, checks: checkSpot(c), clarity: c.clarity?.display ?? null });
      } catch (e) {
        broke.push(`${s.id}: ${(e as Error).message}`);
      }
    }
  }),
);
const all = results.flatMap((r) => r.checks.map((c) => ({ ...c, spot: r.spot, island: r.island })));
const count = (k: string, xs = all) => xs.filter((c) => c.result === k).length;
say('## Live data check');
say(`${results.length} of ${SPOTS.length} spots built. ${count('pass')} checks passed, ${count('flag')} flagged, ${count('fail')} failed, ${count('na')} not applicable.`);
say(`Snapshot size: ${Math.round(results.reduce((s, r) => s + r.bytes, 0) / Math.max(results.length, 1))} bytes on average.`);
say('\n| Island | Spots | Pass | Flag | Fail |\n|---|---|---|---|---|');
for (const i of ISLANDS) {
  const xs = all.filter((c) => c.island === i.id);
  say(`| ${i.name} | ${results.filter((r) => r.island === i.id).length} | ${count('pass', xs)} | ${count('flag', xs)} | ${count('fail', xs)} |`);
}
say('\n| Result | Check | Why | Spots |\n|---|---|---|---|');
const groups = new Map<string, string[]>();
for (const c of all.filter((x) => x.result === 'fail' || x.result === 'flag')) {
  const k = `${c.result} | ${c.check} | ${c.why}`;
  groups.set(k, [...(groups.get(k) ?? []), c.spot]);
}
for (const [k, spots] of [...groups].sort()) say(`| ${k} | ${spots.join(', ')} |`);
for (const [why, spots] of reasons) say(`- ${why} (${spots.length}: ${spots.join(', ')})`);
for (const b of broke) say(`- did not build: ${b}`);

// ---- 2. Forecast against measurement ---------------------------------------
say('\n## Wave model against buoys, last 45 days (total wave height, ft)');
say('Model values are the archived hourly PacIOOS SWAN run at the buoy. "Yesterday" is the same hour 24 h before. "Corrected" subtracts the average error of the 14 days before each day.\n');
say('| Buoy | Hours | Model avg error | Model bias | Yesterday avg error | Corrected avg error | Hours ≥ 8 ft | Model said < 5 ft |\n|---|---|---|---|---|---|---|---|');
const waves: unknown[] = [];
const BUOY_ISLAND: Record<string, IslandId> = { '51201': 'oahu', '51202': 'oahu', '51211': 'oahu', '51212': 'oahu', '51206': 'hawaii', '51208': 'kauai', '51205': 'maui', '51213': 'maui' };
const problems: string[] = [];
let positions = new Map<string, { lat: number; lon: number }>();
try {
  const xml = await fetchText('https://www.ndbc.noaa.gov/activestations.xml', 20_000);
  positions = new Map([...xml.matchAll(/<station id="(\w+)" lat="([-\d.]+)" lon="([-\d.]+)"/g)].map((m) => [m[1], { lat: +m[2], lon: +m[3] }]));
} catch (e) {
  problems.push(`buoy positions: ${(e as Error).message}`);
}
for (const id of Object.keys(BUOYS)) {
  try {
    const pos = positions.get(id);
    if (!pos) throw new Error('no position listed');
    const rows = parseNdbcTable(await fetchText(`https://www.ndbc.noaa.gov/data/realtime2/${id}.txt`, 20_000));
    const measured: Point[] = rows.flatMap((r) => (r.WVHT === 'MM' ? [] : [{ time: new Date(Date.UTC(+r.YY, +r.MM - 1, +r.DD, +r.hh, +r.mm)).toISOString(), value: Number(r.WVHT) * M_TO_FT }]));
    if (!measured.length) throw new Error('no wave rows');
    // A small box around the buoy, from the archive of the same model the app uses.
    const t = `[(${new Date(now.getTime() - 45 * DAY).toISOString().slice(0, 13)}:00:00Z):1:(${now.toISOString().slice(0, 13)}:00:00Z)]`;
    const x = pos.lon + 360;
    const box = `[0][(${(pos.lat - 0.01).toFixed(3)}):1:(${(pos.lat + 0.01).toFixed(3)})][(${(x - 0.01).toFixed(3)}):1:(${(x + 0.01).toFixed(3)})]`;
    const ds = ISLANDS.find((i) => i.id === BUOY_ISLAND[id])!.swan.dataset;
    const url = `https://pae-paha.pacioos.hawaii.edu/erddap/griddap/${ds}.csv?${encodeURI(['shgt', 'mper', 'pper', 'pdir', 'mdir'].map((v) => `${v}${t}${box}`).join(','))}`;
    const fc = parseSwanCsv(await fetchText(url, 90_000), pos.lat, pos.lon);
    if (!fc) throw new Error('no model cell at the buoy');
    const model = fc.hours.flatMap((h) => (h.heightM === null ? [] : [{ time: h.time, value: h.heightM * M_TO_FT }]));
    const pairs = pairUp(model, measured);
    const before = persistence(pairs);
    const fixed = correctWalkForward(pairs);
    // Same hours for all three, or the comparison is unfair.
    const m = score(sameHours(pairs, before, fixed));
    const y = score(sameHours(before, fixed));
    const c = score(sameHours(fixed, before));
    const miss = missedBig(pairs, 8, 5);
    if (!m || !y || !c) throw new Error(`only ${pairs.length} matching hours`);
    say(`| ${id} ${BUOYS[id].name} | ${m.n} | ${f1(m.mae)} | ${signed(m.bias)} | ${f1(y.mae)} | ${f1(c.mae)} | ${miss.big} | ${miss.missed} |`);
    waves.push({ id, cellKm: fc.distanceKm, from: pairs[0].time, to: pairs.at(-1)!.time, allHours: score(pairs), model: m, yesterday: y, corrected: c, miss });
  } catch (e) {
    problems.push(`${id} ${BUOYS[id].name}: ${(e as Error).message}`);
  }
}

say('\n## Tide predictions against gauges, last 30 days\n');
say('| Gauge | Highs and lows | Height avg error (ft) | Height bias (ft) | Time avg error (min) | Within 30 min |\n|---|---|---|---|---|---|');
const tides: unknown[] = [];
for (const [id, g] of Object.entries(LEVEL_STATIONS)) {
  try {
    const ymd = (d: Date) => d.toISOString().slice(0, 10).replace(/-/g, '');
    const base = `https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?station=${id}&datum=MLLW&units=english&time_zone=gmt&format=json&application=maui_conditions&begin_date=${ymd(new Date(now.getTime() - 30 * DAY))}&end_date=${ymd(now)}`;
    const [p, w] = await Promise.all([fetchText(`${base}&product=predictions&interval=hilo`, 30_000), fetchText(`${base}&product=water_level`, 30_000)]);
    const events = (JSON.parse(p).predictions ?? []) as { t: string; v: string; type: 'H' | 'L' }[];
    const raw = ((JSON.parse(w).data ?? []) as { t: string; v: string }[]).filter((d) => d.v !== '').map((d) => ({ t: Date.parse(noaaGmtToIso(d.t)), v: Number(d.v) }));
    // 30-min average first: harbor slosh moves the raw 6-min peak around.
    const smooth = raw.map((d, i) => { const w5 = raw.slice(Math.max(0, i - 2), i + 3); return { t: d.t, v: w5.reduce((s, q) => s + q.v, 0) / w5.length }; });
    const hits = events.flatMap((e) => {
      const t = Date.parse(noaaGmtToIso(e.t));
      const near = smooth.filter((d) => Math.abs(d.t - t) <= 2 * 3_600_000);
      if (near.length < 38) return []; // a gap, or still in the future
      const best = near.reduce((a, b) => ((e.type === 'H' ? b.v > a.v : b.v < a.v) ? b : a));
      return [{ forecast: Number(e.v), actual: best.v, min: Math.abs(best.t - t) / 60_000 }];
    });
    const s = score(hits);
    if (!s) throw new Error('no matching highs and lows');
    const min = hits.reduce((a, h) => a + h.min, 0) / hits.length;
    const in30 = hits.filter((h) => h.min <= 30).length / hits.length;
    say(`| ${g.name} | ${s.n} | ${s.mae.toFixed(2)} | ${(s.bias >= 0 ? '+' : '') + s.bias.toFixed(2)} | ${Math.round(min)} | ${Math.round(in30 * 100)}% |`);
    tides.push({ id, ...s, min, in30 });
  } catch (e) {
    problems.push(`${g.name} gauge: ${(e as Error).message}`);
  }
}
if (problems.length) say(`\nNot scored:\n${problems.map((p) => `- ${p}`).join('\n')}`);

const out = process.argv[process.argv.indexOf('--out') + 1];
if (process.argv.includes('--out') && out) writeFileSync(out, JSON.stringify({ ranAt: now.toISOString(), results, broke, waves, tides, problems }));
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n');
process.exitCode = results.length ? 0 : 1;
