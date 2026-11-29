/**
 * Print a live check of every external feed (see lib/feedCheck.ts).
 *   npx tsx scripts/feed-check.ts
 * Exits 1 if any fetch or parse failed, so it can run as a CI check.
 */
import { runFeedCheck } from '../lib/feedCheck.js';

const r = await runFeedCheck();
console.log(JSON.stringify(r, null, 1));
const bad = (c: (typeof r.checks)[number]) => !c.name.endsWith('(info)') && (!c.ok || c.parsed === null);
for (const c of r.checks) console.log(`${bad(c) ? '✗' : '✓'} ${c.name} (${c.ms} ms)${c.ok ? '' : ` ${c.error}`}`);
process.exit(r.checks.some(bad) ? 1 : 0);
