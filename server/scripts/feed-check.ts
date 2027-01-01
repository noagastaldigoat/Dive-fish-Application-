/**
 * Print a live check of every external feed (see lib/feedCheck.ts).
 *   npx tsx scripts/feed-check.ts
 * Exits 1 if any fetch or parse failed, so it can run as a CI check.
 */
import { runFeedCheck } from '../lib/feedCheck.js';

const r = await runFeedCheck();
const bad = (c: (typeof r.checks)[number]) => !c.name.endsWith('(info)') && (!c.ok || c.parsed === null);
for (const c of r.checks) console.log(`${bad(c) ? '✗' : '✓'} ${c.name} (${c.ms} ms)${c.ok ? '' : ` ${c.error}`}`);
// One line per spot: what someone opening it right now would see.
for (const s of r.spots) {
  console.log(
    ['SPOT', `${s.island}/${s.spot}`, s.swellForecast, s.windMeasured, `${s.windHours} h wind`, s.surf, s.runoff, `${s.nextTides.length} tides`, s.clarity, `alerts ${s.alertsStatus}`, s.warnings.join(' / ')].join(' | '),
  );
}
console.log(JSON.stringify(r));
// Not process.exit(): it cuts off output still waiting in the pipe.
process.exitCode = r.checks.some(bad) ? 1 : 0;
