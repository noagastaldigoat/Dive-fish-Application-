# Deploy checklist

How changes reach production, and what to check before and after. Production = `main` branch.

| What | Deploys how | Rollback |
| --- | --- | --- |
| API + web app (`server/`, `mobile/` web build) | Vercel builds every merge to `main` | Vercel → Deployments → previous deployment → **Instant Rollback** |
| Database (`supabase/migrations/`) | Supabase GitHub integration applies **new** migration files on merge to `main` | Write a new migration that undoes the change (never edit or delete a merged migration) |
| Phone apps | Not shipped yet (EAS / TestFlight later) | n/a |

## One-time setup (Supabase cache + history)

Do these once, in this order. Steps 1-2 should be done **before** merging the PR that adds `supabase/migrations/`.

1. [ ] **Supabase → GitHub integration** (Project Settings → Integrations → GitHub): repository `noagastaldigoat/dive-fish-application-`, **Working directory** `.`, **Production branch** `main`, **Deploy to production** on. Automatic branching can stay off (free plan has no preview branches).
2. [ ] **Vercel env vars, added by hand** (the Vercel Marketplace "Supabase" integration only creates *new* projects, so don't install it): Supabase → Project Settings → API Keys → copy the secret key (`sb_secret_…`). In Vercel → *dive-fish-application--server* → Settings → Environment Variables, add `SUPABASE_URL` = `https://wcidjntfrwkgcfydgozy.supabase.co` and `SUPABASE_SECRET_KEY` = that key (mark it Sensitive), for Production and Preview. Never prefix the secret with `NEXT_PUBLIC_` or `EXPO_PUBLIC_`.
3. [ ] **Supabase → Authentication → URL Configuration**: Site URL `https://dive-fish-application-server.vercel.app`; Redirect URLs add `https://dive-fish-application-server.vercel.app/**` and `http://localhost:8081/**`.
4. [ ] Merge the PR. Then run the checks below, plus: open `/account` on the live site, request a sign-in link, open it on the same device, and confirm "Signed in as" shows it.

## Every deploy

**Before merging**

- [ ] CI is green on the PR (typecheck, unit tests, migration tests on Postgres 17, mobile typecheck).
- [ ] If the PR adds a migration: it's a **new** file with a later timestamp, it re-runs cleanly (the CI test applies every migration twice), and any new table has RLS on with no public grants.
- [ ] No secrets in the diff (`git diff main | grep -iE "sb_secret|service_role|eyJhbGci"` returns nothing).
- [ ] New env vars, if any, are already set in Vercel **before** merge (env vars only apply to new deployments).
- [ ] Spot-check the Vercel preview of the PR (previews need a Vercel login).

**Right after merging (5 minutes)**

- [ ] Vercel → Deployments: the `main` deployment is **Ready**.
- [ ] If a migration was included: Supabase → Database → Migrations lists it, or the GitHub integration's check on the merge commit is green.
- [ ] Open `/api/health`: it should say `"database":"ok"`.
- [ ] Run the smoke test: `cd server && npm run smoke`. All lines should say `ok`.
- [ ] Open the live app on a phone, pick a north and a south spot, and check that each reading has a source and time and that the outage banner (if any) makes sense.

**Within 30 minutes of the first Supabase deploy**

- [ ] Supabase → Integrations → Cron: job `ingest-health` succeeds (it fails whenever the last `/api/ingest` call wasn't 2xx; `ingest-feeds` itself always shows succeeded because the HTTP call is asynchronous).
- [ ] Supabase → SQL editor: `select feed, last_status, last_attempt_at, last_error from feed_cache order by feed;` shows one row per feed with a recent `last_attempt_at`. (`buoy:51205` and `buoy:51213` will say `unavailable` / `stale` while the Maui buoys are offline. That's expected.)
- [ ] `select feed, count(*), max(observed_at) from readings group by feed;` grows by about 2 rows per buoy per hour.
- [ ] Supabase → Advisors → Security: no errors.

## After merging the learning-logs PR (phase 1)

- [ ] Supabase → Database → Migrations lists `20261217190000_learning_logs`.
- [ ] Supabase → Integrations → Cron: six `snapshot-<island>` jobs are scheduled, minutes 7 to 12 of hours `0-5,15-23`, and `snapshot-spots` is gone.
- [ ] After the next :07 to :12 runs (5 AM to 7 PM Hawaii time): `select count(*), max(taken_at) from spot_snapshots;` shows one row per spot for that hour, and `select status_code, left(content, 200) from net._http_response order by created desc limit 5;` shows 200s whose `saved` numbers add up to 67.
- [ ] `/api/health` says `"snapshot":"ok"` during the day.
- [ ] Load field checks: `cd server && npx tsx scripts/import-field-checks.ts < messages.txt > reports.sql`, paste `reports.sql` in the SQL editor, then `select spot_id, observed_at, clarity from field_reports order by observed_at desc;`.

## Ongoing

- [ ] The **Production monitor** workflow (GitHub → Actions) runs hourly; GitHub emails the repo owner when it fails. Check that GitHub → Settings → Notifications → Actions has "Send notifications for failed workflows only" enabled.
- [ ] Merge Dependabot PRs when CI is green (server and GitHub Actions only; update Expo with `npx expo install --fix`).

## If something goes wrong

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| `/api/health` says `unreachable: check SUPABASE_URL` or `rejected` | Typo, extra text or wrong project in the Vercel value | Fix the value in Vercel (it should be exactly `https://wcidjntfrwkgcfydgozy.supabase.co`), then Redeploy |
| `/api/history` returns 503 "database is not configured" | Vercel env vars missing or deployed before they were added | Check step 2, then Vercel → Deployments → latest → **Redeploy** |
| Cron job `ingest-health` fails / `/api/ingest` returns 503 | The API can't reach Supabase | Open `/api/health`; it names the bad setting |
| Cron runs but `/api/ingest` returns 401 | The API can't verify the token (wrong project's key, or migration 2 not applied) | Check `SUPABASE_URL` points at `wcidjntfrwkgcfydgozy`; check the migration list |
| Cron job fails with a timeout | NOAA very slow; the job waits up to 30 s | Usually transient; the next run catches up. Check `feed_cache.last_error` |
| App shows "Old data" everywhere | Sources down, cache working as designed | Check NDBC/NOAA status pages; nothing to roll back |
| The `snapshot-*` jobs run but `spot_snapshots` stays empty | `/api/snapshot` answered 401/503 or timed out (limit 60 s) | `select status_code, content from net._http_response order by created desc` names it; a 503 with `failed` lists the spots that broke. Ingest and the app are not affected |
| Bad API deploy | Code bug | Vercel **Instant Rollback**, then fix forward in a PR. The database doesn't need to roll back: the old API ignores the new tables |
| Bad migration | SQL bug that got past CI | New migration that reverts it. Don't edit merged migration files: the integration won't re-run them |

To pause ingest without a deploy: `select cron.unschedule('ingest-feeds');` in the SQL editor (re-enable by re-running the schedule block in `supabase/migrations/20261129220100_ingest_schedule.sql`).
