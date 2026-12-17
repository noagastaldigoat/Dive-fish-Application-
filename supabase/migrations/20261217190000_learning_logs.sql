-- Learning logs (phase 1 of the backtesting plan).
--
-- A backtest can only be as honest as what was saved at the time, so this
-- adds the two logs the app was missing and keeps raw data long enough to
-- compare a season with the one before:
--
--   spot_snapshots  what the app showed for each spot every hour, with every
--                   input behind it, how old each input was and the rules
--                   version ("point in time": never filled in later).
--   field_reports   what divers and fishermen actually saw (the only truth
--                   for clarity: no instrument measures it at Maui spots).
--
-- Same lockdown as the other tables: server-only via the secret key, RLS on,
-- no grants for anon/authenticated. Reporters are stored by a tester code,
-- never by name.

-- 1. What the app said ------------------------------------------------------
create table if not exists public.spot_snapshots (
  id             bigint generated always as identity primary key,
  spot_id        text        not null check (spot_id ~ '^[a-z0-9-]+$'),
  -- Start of the UTC hour the snapshot stands for; one row per spot per hour.
  taken_at       timestamptz not null check (date_trunc('hour', taken_at) = taken_at),
  -- Rules/model version that produced the ratings (e.g. 'clarity-v0').
  model_version  text        not null check (length(model_version) between 1 and 40),
  payload        jsonb       not null,
  created_at     timestamptz not null default now(),
  unique (spot_id, taken_at)
);
comment on table public.spot_snapshots is
  'Hourly per-spot record of what the app showed and every input behind it. Server only.';
create index if not exists spot_snapshots_taken_at on public.spot_snapshots (taken_at);

-- 2. What people saw ----------------------------------------------------------
create table if not exists public.field_reports (
  id              bigint generated always as identity primary key,
  spot_id         text        not null check (spot_id ~ '^[a-z0-9-]+$'),
  observed_at     timestamptz not null,
  activity        text        check (activity in ('dive', 'fish', 'shore')),
  -- Same 5-step scale as the app: 1 Murky (<5 ft) … 5 Excellent (50+ ft).
  clarity         smallint    check (clarity between 1 and 5),
  visibility_ft   numeric(5,1) check (visibility_ft between 0 and 200),
  wave_ft         numeric(4,1) check (wave_ft between 0 and 60),
  wind_on_water   text        check (wind_on_water in ('glassy', 'ripples', 'some-whitecaps', 'lots-whitecaps')),
  tide            text        check (tide in ('rising', 'falling', 'slack')),
  tide_turn_at    timestamptz,
  water_color     text        check (water_color in ('clear-blue', 'green-hazy', 'brown')),
  -- What the app showed the reporter, as they wrote it down (free text).
  app_said        jsonb,
  notes           text        check (length(notes) <= 2000),
  reporter_code   text        check (reporter_code ~ '^[A-Za-z0-9_-]{1,40}$'),
  source          text        not null check (source in ('field-check', 'app', 'import')),
  -- The original message, kept so a parsing mistake can be fixed later.
  raw             text        check (length(raw) <= 4000),
  created_at      timestamptz not null default now(),
  -- At least one thing observed, or the row says nothing.
  check (clarity is not null or visibility_ft is not null or wave_ft is not null or wind_on_water is not null or water_color is not null)
);
comment on table public.field_reports is
  'Ground truth from divers and fishermen. Server only; reporters by tester code, never name.';
create index if not exists field_reports_spot_time on public.field_reports (spot_id, observed_at);
-- The same report pasted twice is one report.
create unique index if not exists field_reports_dedupe
  on public.field_reports (spot_id, observed_at, coalesce(reporter_code, ''));

-- 3. Lock down ------------------------------------------------------------
alter table public.spot_snapshots enable row level security;
alter table public.field_reports  enable row level security;
revoke all on table public.spot_snapshots from anon, authenticated;
revoke all on table public.field_reports  from anon, authenticated;
grant select, insert, update, delete on table public.spot_snapshots to service_role;
grant select, insert, update, delete on table public.field_reports  to service_role;

-- 4. Retention: 13 months (one season compared with the year before) -------
-- Same function name and signature, so the existing nightly job keeps
-- working; it now also prunes snapshots. Field reports are never pruned.
create or replace function public.prune_readings(keep interval default interval '400 days')
returns integer
language sql
security invoker
set search_path = ''
as $$
  with gone_r as (
    delete from public.readings where observed_at < now() - keep returning 1
  ), gone_s as (
    delete from public.spot_snapshots where taken_at < now() - keep returning 1
  )
  select ((select count(*) from gone_r) + (select count(*) from gone_s))::integer;
$$;
revoke all on function public.prune_readings(interval) from public, anon, authenticated;
grant execute on function public.prune_readings(interval) to service_role;
comment on table public.readings is
  'Raw observations: 7-day history and backtests. Pruned after 400 days.';

-- 5. Hourly snapshot job ------------------------------------------------------
-- :07 past each hour from 5 AM to 7 PM Hawaii time (15:00-05:00 UTC), when
-- people dive and fish; each snapshot also holds forecasts up to 72 h ahead,
-- so night hours add little but storage. Between the :00 and :15 ingest
-- runs, with the same Vault token, as its own job so a slow snapshot can
-- never hold up ingest. ingest_health still checks the latest response
-- before :20 and :05, which is always an ingest call.
do $$
begin
  perform cron.unschedule(jobname) from cron.job where jobname = 'snapshot-spots';
end $$;

select cron.schedule(
  'snapshot-spots',
  '7 0-5,15-23 * * *',
  $job$
    select net.http_get(
      url := 'https://dive-fish-application-server.vercel.app/api/snapshot',
      headers := jsonb_build_object(
        'Authorization',
        'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'ingest_token')
      ),
      timeout_milliseconds := 60000
    );
  $job$
);
