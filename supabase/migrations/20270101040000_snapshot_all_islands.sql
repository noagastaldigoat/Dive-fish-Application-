-- Snapshots for all six islands: one job per island group, a minute apart.
-- 67 spots in a single call could run past the 60 s function limit, and one
-- slow island would then lose the hour for all of them. Same hours, endpoint
-- and Vault token as 'snapshot-spots', which these replace. All finish well
-- before the :15 ingest run, so ingest_health still reads an ingest response.
do $$
declare
  r record;
begin
  perform cron.unschedule(jobname) from cron.job where jobname like 'snapshot-%';
  for r in
    select * from (values ('maui', 7), ('oahu', 8), ('hawaii', 9), ('kauai', 10), ('molokai', 11), ('lanai', 12)) as v(island, minute)
  loop
    perform cron.schedule(
      'snapshot-' || r.island,
      r.minute || ' 0-5,15-23 * * *',
      format($job$
        select net.http_get(
          url := 'https://dive-fish-application-server.vercel.app/api/snapshot?island=%s',
          headers := jsonb_build_object(
            'Authorization',
            'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'ingest_token')
          ),
          timeout_milliseconds := 60000
        );
      $job$, r.island)
    );
  end loop;
end $$;
