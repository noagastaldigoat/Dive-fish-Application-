/**
 * Runs the real migrations in supabase/migrations against a plain Postgres
 * (CI service container, or your own) and checks the security and data
 * rules. Skipped unless DATABASE_URL is set, e.g.
 *   DATABASE_URL=postgres://postgres@localhost:5432/postgres npm test
 */
import { readFileSync, readdirSync } from 'node:fs';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const url = process.env.DATABASE_URL;
const root = new URL('../../supabase/', import.meta.url);
const migrations = readdirSync(new URL('migrations/', root)).filter((f) => f.endsWith('.sql')).sort();
// Hosted Supabase ships pg_cron/pg_net; the stubs file stands in for them.
const forPlainPostgres = (sql: string) => sql.replace(/^create extension if not exists pg_(cron|net).*$/gm, '');

describe.skipIf(!url)('Supabase migrations (real Postgres)', () => {
  let db: pg.Client;
  const q = (sql: string, params: unknown[] = []) => db.query(sql, params);
  const as = async (role: string, sql: string) => {
    await q('begin');
    try {
      await q(`set local role ${role}`);
      return await q(sql);
    } finally {
      await q('rollback');
    }
  };

  beforeAll(async () => {
    db = new pg.Client({ connectionString: url });
    await db.connect();
    await q('drop schema if exists public cascade; create schema public; drop schema if exists vault cascade; drop schema if exists cron cascade; drop schema if exists net cascade;');
    await q(readFileSync(new URL('tests/supabase-stubs.sql', root), 'utf8'));
    for (const m of migrations) await q(forPlainPostgres(readFileSync(new URL(`migrations/${m}`, root), 'utf8')));
  });
  afterAll(() => db?.end());

  it('applies cleanly a second time (re-runnable)', async () => {
    for (const m of migrations) await q(forPlainPostgres(readFileSync(new URL(`migrations/${m}`, root), 'utf8')));
    const jobs = await q('select jobname, schedule from cron.job order by jobname');
    expect(jobs.rows).toEqual([
      { jobname: 'ingest-feeds', schedule: '*/15 * * * *' },
      { jobname: 'ingest-health', schedule: '5,20,35,50 * * * *' },
      { jobname: 'prune-readings', schedule: '17 13 * * *' },
      { jobname: 'snapshot-hawaii', schedule: '9 0-5,15-23 * * *' },
      { jobname: 'snapshot-kauai', schedule: '10 0-5,15-23 * * *' },
      { jobname: 'snapshot-lanai', schedule: '12 0-5,15-23 * * *' },
      { jobname: 'snapshot-maui', schedule: '7 0-5,15-23 * * *' },
      { jobname: 'snapshot-molokai', schedule: '11 0-5,15-23 * * *' },
      { jobname: 'snapshot-oahu', schedule: '8 0-5,15-23 * * *' },
    ]);
    const secrets = await q(`select decrypted_secret from vault.decrypted_secrets where name = 'ingest_token'`);
    expect(secrets.rows).toHaveLength(1);
    expect(secrets.rows[0].decrypted_secret).toMatch(/^[0-9a-f]{64}$/);
  });

  it('has RLS on every public table', async () => {
    const r = await q(`select relname, relrowsecurity from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r'`);
    expect(r.rows.length).toBeGreaterThan(0);
    for (const t of r.rows) expect(t.relrowsecurity, t.relname).toBe(true);
  });

  it.each(['anon', 'authenticated'])('denies the public %s role everything', async (role) => {
    await expect(as(role, 'select * from public.readings')).rejects.toThrow(/permission denied/);
    await expect(as(role, 'select * from public.feed_cache')).rejects.toThrow(/permission denied/);
    await expect(as(role, `insert into public.readings(feed, observed_at, payload) values ('buoy:1', now(), '{}')`)).rejects.toThrow(/permission denied/);
    await expect(as(role, `select public.verify_ingest_token('x')`)).rejects.toThrow(/permission denied/);
    await expect(as(role, `select public.prune_readings()`)).rejects.toThrow(/permission denied/);
    await expect(as(role, 'select * from public.spot_snapshots')).rejects.toThrow(/permission denied/);
    await expect(as(role, 'select * from public.field_reports')).rejects.toThrow(/permission denied/);
  });

  it('lets the server (service_role) read and write', async () => {
    await q('begin');
    await q('set local role service_role');
    await q(`insert into public.readings(feed, observed_at, payload) values ('buoy:51205', now(), '{}')`);
    await q(`insert into public.feed_cache(feed, last_status) values ('buoy:51205', 'ok')`);
    const r = await q('select count(*)::int as n from public.readings');
    await q('rollback');
    expect(r.rows[0].n).toBe(1);
  });

  it('ignores duplicate observations', async () => {
    await q('begin');
    await q(`insert into public.readings(feed, observed_at, payload) values ('buoy:1', '2026-11-29T00:00Z', '{}')`);
    const dup = await q(`insert into public.readings(feed, observed_at, payload) values ('buoy:1', '2026-11-29T00:00Z', '{}') on conflict (feed, observed_at) do nothing`);
    await q('rollback');
    expect(dup.rowCount).toBe(0);
  });

  it('rejects malformed feed keys and statuses', async () => {
    await expect(q(`insert into public.readings(feed, observed_at, payload) values ('Robert''); drop', now(), '{}')`)).rejects.toThrow(/check/);
    await expect(q(`insert into public.feed_cache(feed, last_status) values ('buoy:1', 'great')`)).rejects.toThrow(/check/);
  });

  it('verifies the ingest token from Vault', async () => {
    const t = (await q(`select decrypted_secret as t from vault.decrypted_secrets where name = 'ingest_token'`)).rows[0].t;
    const ok = await as('service_role', `select public.verify_ingest_token('${t}') as ok`);
    const bad = await as('service_role', `select public.verify_ingest_token('nope') as ok`);
    expect(ok.rows[0].ok).toBe(true);
    expect(bad.rows[0].ok).toBe(false);
  });

  it('keeps readings and snapshots 400 days (13 months), and never prunes field reports', async () => {
    await q('begin');
    await q(`insert into public.readings(feed, observed_at, payload) values ('buoy:1', now() - interval '401 days', '{}'), ('buoy:1', now() - interval '60 days', '{}')`);
    await q(`insert into public.spot_snapshots(spot_id, taken_at, model_version, payload) values
      ('olowalu', date_trunc('hour', now() - interval '401 days'), 'clarity-v0', '{}'),
      ('olowalu', date_trunc('hour', now() - interval '60 days'), 'clarity-v0', '{}')`);
    await q(`insert into public.field_reports(spot_id, observed_at, clarity, source) values ('olowalu', now() - interval '500 days', 3, 'import')`);
    const n = await q('select public.prune_readings() as n');
    const left = await q(`select (select count(*) from public.readings)::int as r, (select count(*) from public.spot_snapshots)::int as s, (select count(*) from public.field_reports)::int as f`);
    await q('rollback');
    expect(n.rows[0].n).toBe(2);
    expect(left.rows[0]).toEqual({ r: 1, s: 1, f: 1 });
  });

  it('keeps one snapshot per spot per hour, on the hour', async () => {
    await q('begin');
    try {
      await q(`insert into public.spot_snapshots(spot_id, taken_at, model_version, payload) values ('olowalu', '2026-12-17T19:00Z', 'clarity-v0', '{}')`);
      const dup = await q(`insert into public.spot_snapshots(spot_id, taken_at, model_version, payload) values ('olowalu', '2026-12-17T19:00Z', 'clarity-v0', '{}') on conflict (spot_id, taken_at) do nothing`);
      expect(dup.rowCount).toBe(0);
    } finally {
      await q('rollback');
    }
    await expect(q(`insert into public.spot_snapshots(spot_id, taken_at, model_version, payload) values ('olowalu', '2026-12-17T19:07Z', 'clarity-v0', '{}')`)).rejects.toThrow(/check/);
  });

  it('checks field reports: scale, something observed, tester code, no duplicates', async () => {
    const ins = (cols: string, vals: string) => q(`insert into public.field_reports(spot_id, observed_at, source, ${cols}) values ('olowalu', '2026-12-15T19:30Z', 'field-check', ${vals}) on conflict do nothing`);
    await expect(ins('clarity', '6')).rejects.toThrow(/check/);
    await expect(ins('notes', `'nothing seen'`)).rejects.toThrow(/check/);
    await expect(ins('clarity, reporter_code', `3, 'Kai Smith'`)).rejects.toThrow(/check/);
    await q('begin');
    try {
      expect((await ins('clarity, reporter_code', `3, 't-abc123'`)).rowCount).toBe(1);
      expect((await ins('clarity, reporter_code', `4, 't-abc123'`)).rowCount).toBe(0);
    } finally {
      await q('rollback');
    }
  });

  it('ingest_health fails loudly unless the latest ingest call was 2xx', async () => {
    // Not in a transaction: each failing call would abort it.
    try {
      await q('delete from net._http_response');
      await expect(q('select public.ingest_health()')).rejects.toThrow(/no \/api\/ingest response/);
      await q(`insert into net._http_response(status_code, content) values (401, '{"error":"Unauthorized"}')`);
      await expect(q('select public.ingest_health()')).rejects.toThrow(/HTTP 401/);
      await q(`insert into net._http_response(status_code, content, created) values (200, '{}', now() + interval '1 second')`);
      const ok = await q('select public.ingest_health() as r');
      expect(ok.rows[0].r).toMatch(/^ok: HTTP 200/);
    } finally {
      await q('delete from net._http_response');
    }
  });
});
