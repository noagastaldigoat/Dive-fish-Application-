/**
 * Post-deploy smoke test against a running API (production by default).
 *   npm run smoke                       # https://dive-fish-application-server.vercel.app
 *   BASE_URL=http://localhost:3001 npm run smoke
 * Exits non-zero on the first failed check.
 */
const BASE = (process.env.BASE_URL ?? 'https://dive-fish-application-server.vercel.app').replace(/\/+$/, '');
let failed = 0;

async function check(name: string, path: string, test: (status: number, body: any) => string | null) {
  try {
    const res = await fetch(BASE + path, { signal: AbortSignal.timeout(20_000) });
    const body = await res.json().catch(() => null);
    const problem = test(res.status, body);
    console.log(`${problem ? 'FAIL' : 'ok  '}  ${name}${problem ? ` - ${problem}` : ''}`);
    if (problem) failed++;
  } catch (e) {
    console.log(`FAIL  ${name} - ${(e as Error).message}`);
    failed++;
  }
}

await check('database + 15-min ingest healthy', '/api/health', (s, b) =>
  s === 200 ? null : b ? `database: ${b.database}; ingest: ${b.ingest ?? 'n/a'}` : `HTTP ${s}`,
);
await check('spots list', '/api/spots', (s, b) => (s !== 200 ? `HTTP ${s}` : b?.spots?.length ? null : 'no spots'));
await check('conditions are labelled', '/api/conditions?spot=olowalu', (s, b) => {
  if (s !== 200) return `HTTP ${s}`;
  if (!/not a guarantee/.test(b?.disclaimer ?? '')) return 'missing disclaimer';
  const r = b.swell?.primary ?? b.swell?.significant ?? b.tide?.now;
  if (r && (!r.kind || !r.source?.name)) return 'reading without kind/source';
  return null;
});
await check('history has 7 days', '/api/history?spot=olowalu', (s, b) =>
  s === 503 ? 'database not configured (set SUPABASE_URL + SUPABASE_SECRET_KEY in Vercel)' : s !== 200 ? `HTTP ${s}` : b?.days?.length === 7 ? null : 'wrong day count',
);
await check('ingest rejects anonymous calls', '/api/ingest', (s) => (s === 401 || s === 503 ? null : `expected 401, got ${s}`));
await check('unknown spot is a 404', '/api/conditions?spot=nope', (s) => (s === 404 ? null : `HTTP ${s}`));

console.log(failed ? `\n${failed} check(s) failed against ${BASE}` : `\nAll checks passed against ${BASE}`);
process.exit(failed ? 1 : 0);
export {};
