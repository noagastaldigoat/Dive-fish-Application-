-- Make a broken ingest visible. pg_net calls are asynchronous, so the
-- 'ingest-feeds' cron job always reports "succeeded" even when the API
-- answers 401/500. This job checks the latest /api/ingest response a few
-- minutes after each run and FAILS (raises) unless it was 2xx, so
-- Supabase → Integrations → Cron shows a red run for 'ingest-health'.

create or replace function public.ingest_health()
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  r record;
begin
  select status_code, error_msg, left(content, 200) as body, created
    into r
    from net._http_response
   where created > now() - interval '20 minutes'
   order by created desc
   limit 1;
  if not found then
    raise exception 'ingest: no /api/ingest response in the last 20 minutes';
  end if;
  if r.status_code is null or r.status_code < 200 or r.status_code >= 300 then
    raise exception 'ingest: /api/ingest answered HTTP % at % (%)',
      coalesce(r.status_code::text, 'none'), r.created, coalesce(r.error_msg, r.body);
  end if;
  return format('ok: HTTP %s at %s', r.status_code, r.created);
end;
$$;
revoke all on function public.ingest_health() from public, anon, authenticated;
grant execute on function public.ingest_health() to service_role;

do $$
begin
  perform cron.unschedule(jobname) from cron.job where jobname = 'ingest-health';
end $$;

-- 5 minutes after each ingest run (:00, :15, :30, :45).
select cron.schedule('ingest-health', '5,20,35,50 * * * *', $job$ select public.ingest_health(); $job$);
