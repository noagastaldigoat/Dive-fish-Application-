-- Scheduled ingest: every 15 minutes Postgres (pg_cron + pg_net) calls the
-- API's /api/ingest endpoint, which fetches every feed and writes
-- feed_cache + readings. This is what fills the 7-day history even when
-- nobody opens the app, and keeps the cache warm for outages.
--
-- Why Supabase and not Vercel Cron: Vercel's free (Hobby) plan only runs
-- cron jobs once a day; buoys report every 30 minutes.
--
-- Auth: the call carries a random token that lives ONLY in Supabase Vault.
-- The API checks it by calling verify_ingest_token() with its secret key,
-- so no extra secret has to be copied into Vercel, the repo, or chat.

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

-- Random token, generated inside the database. Never in the repo.
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'ingest_token') then
    perform vault.create_secret(
      encode(extensions.gen_random_bytes(32), 'hex'),
      'ingest_token',
      'Bearer token pg_cron sends to /api/ingest'
    );
  end if;
end $$;

-- Constant-time-ish comparison is not needed here: the token is 256 random
-- bits and the endpoint only triggers a public-data refresh.
create or replace function public.verify_ingest_token(token text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return exists (
    select 1 from vault.decrypted_secrets
    where name = 'ingest_token' and decrypted_secret = token
  );
end;
$$;
revoke all on function public.verify_ingest_token(text) from public, anon, authenticated;
grant execute on function public.verify_ingest_token(text) to service_role;

-- Re-runnable: drop old jobs with the same names first.
do $$
begin
  perform cron.unschedule(jobname) from cron.job
  where jobname in ('ingest-feeds', 'prune-readings');
end $$;

select cron.schedule(
  'ingest-feeds',
  '*/15 * * * *',
  $job$
    select net.http_get(
      url := 'https://dive-fish-application-server.vercel.app/api/ingest',
      headers := jsonb_build_object(
        'Authorization',
        'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'ingest_token')
      ),
      timeout_milliseconds := 30000
    );
  $job$
);

select cron.schedule('prune-readings', '17 13 * * *', $job$ select public.prune_readings(); $job$);
