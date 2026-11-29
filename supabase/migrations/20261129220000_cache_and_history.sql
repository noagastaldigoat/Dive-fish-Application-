-- Cache + 7-day history for the conditions API.
--
-- Who talks to these tables: ONLY the server (Vercel functions) using the
-- Supabase secret key, which bypasses RLS. The app never talks to Supabase
-- directly, so there are deliberately no policies for anon/authenticated:
-- RLS is on and the public roles have no grants at all (defense in depth).

-- 1. Last known value per feed -------------------------------------------
-- One row per upstream feed ("buoy:51205", "tides:kahului", ...).
-- last_good keeps the most recent successful FeedResult so the API can keep
-- answering (marked "cached") while NOAA or a buoy is down, even after a
-- cold start on a new serverless instance.
create table if not exists public.feed_cache (
  feed             text primary key check (feed ~ '^[a-z]+:[A-Za-z0-9_-]+$'),
  last_good        jsonb,                 -- FeedResult with status ok|stale
  last_good_at     timestamptz,           -- when we fetched last_good
  last_attempt_at  timestamptz not null default now(),
  last_status      text not null check (last_status in ('ok', 'stale', 'unavailable')),
  last_error       text
);
comment on table public.feed_cache is
  'Latest result per upstream feed. Written by the API server only (secret key).';

-- 2. Observation history -------------------------------------------------
-- One row per distinct observation (buoy reading, measured water level).
-- unique(feed, observed_at) makes ingest idempotent: re-fetching the same
-- buoy file inserts nothing new.
create table if not exists public.readings (
  id           bigint generated always as identity primary key,
  feed         text        not null check (feed ~ '^[a-z]+:[A-Za-z0-9_-]+$'),
  observed_at  timestamptz not null,
  fetched_at   timestamptz not null default now(),
  payload      jsonb       not null,
  unique (feed, observed_at)
);
comment on table public.readings is
  'Raw observations for the 7-day history. Pruned after 30 days.';
-- The unique constraint's index (feed, observed_at) already serves
-- "this feed over the last N days" queries; no extra index needed.

-- 3. Lock down ------------------------------------------------------------
alter table public.feed_cache enable row level security;
alter table public.readings   enable row level security;

revoke all on table public.feed_cache from anon, authenticated;
revoke all on table public.readings   from anon, authenticated;
grant select, insert, update, delete on table public.feed_cache to service_role;
grant select, insert, update, delete on table public.readings   to service_role;

-- 4. Retention --------------------------------------------------------------
-- The app shows 7 days; we keep 30 for tuning the clarity estimate.
create or replace function public.prune_readings(keep interval default interval '30 days')
returns integer
language sql
security invoker
set search_path = ''
as $$
  with gone as (
    delete from public.readings where observed_at < now() - keep returning 1
  )
  select count(*)::integer from gone;
$$;
revoke all on function public.prune_readings(interval) from public, anon, authenticated;
grant execute on function public.prune_readings(interval) to service_role;
