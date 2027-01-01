# Architecture

**Status:** Proposed (PR for review) · **Date:** 2026-11-29 · **Owner:** Martin

Clearside shows divers and shore fishermen the conditions at a spot in one place. This page explains how the system is built and the one big decision it makes now: where the cache and the 7-day history live.

## The system at a glance

```
 iPhone / Android / web (Expo app)                      Public data sources
 ┌──────────────────────────────┐                      ┌──────────────────────┐
 │ mobile/                      │                      │ NDBC buoys (30 min)  │
 │ keeps its own saved copy     │                      │ NOAA CO-OPS tides    │
 │ for no-signal beaches        │                      │ (later: NWS, USGS,   │
 └──────────────┬───────────────┘                      │  PacIOOS, DOH)       │
                │ HTTPS, JSON                          └──────────▲───────────┘
                ▼                                                 │ fetch, 8 s timeout
 ┌─────────────────────────────────────────────────────────────────┴──────────┐
 │ Vercel: server/  (dive-fish-application-server.vercel.app)                 │
 │   /api/spots        spot list                                              │
 │   /api/conditions   one spot, now      ─┐                                  │
 │   /api/history      one spot, 7 days    ├─ cache.ts: memory → Supabase →   │
 │   /api/ingest       refresh all feeds  ─┘           live → last good       │
 │   web app + /mockups (static)                                              │
 └──────────────────────────────┬─────────────────────────────────────▲───────┘
                                │ REST, secret key, 2.5 s timeout      │ every 15 min
                                ▼                                      │ (Bearer token)
 ┌─────────────────────────────────────────────────────────────────────┴───────┐
 │ Supabase Postgres (wcidjntfrwkgcfydgozy, free plan)                          │
 │   feed_cache   last result per feed (the outage fallback)                    │
 │   readings     every observation, kept 30 days (the history)                 │
 │   pg_cron      ingest-feeds */15 · prune-readings daily 3:17 am HST          │
 │   Vault        ingest_token (random, never leaves the database)              │
 └──────────────────────────────────────────────────────────────────────────────┘
```

**The app gets all ocean data from our API.** It never reads Supabase tables or NOAA directly. The one exception is sign-in: the app uses Supabase Auth with the publishable key (see Accounts below). That keeps keys off phones, lets us fix a broken source in one place without an app store release, and means one cache serves every user.

## How a request is answered

`/api/conditions?spot=olowalu` needs three feeds (the spot's buoy, tide predictions, water level). For each feed, `server/lib/cache.ts` tries in order:

1. **Memory** on this server instance, if fetched within the feed's TTL (buoy 10 min, water level 5 min, tides 60 min).
2. **Supabase `feed_cache`**, if another instance or the ingest job fetched it within the TTL. This is what makes cold starts fast and keeps NOAA traffic low.
3. **Live fetch** from the source. A success is written to `feed_cache` and, for observations, to `readings`.
4. If the live fetch fails: the **last good value** from memory, then from `feed_cache`, marked `status: "cached"` with its original time. The app shows it as old data, never as current.
5. Nothing anywhere: the reading is missing and the spot page says which source is down.

**Islands.** `server/lib/islands.ts` holds what differs per island (wave model dataset, county alert zone, surf table); every wind station, level gauge and spot names its island, so one island's readings never show on another. Spots no buoy represents leave out `buoyId` and lead with the wave model. The ingest job refreshes buoys, tides, water levels, surf and alerts statewide, but wind and streams only for Maui; the other islands' are fetched when a spot is opened. To add a spot, add a row in `spots.ts` (Maui) or `spotsOtherIslands.ts`; `test/spots.test.ts` checks it.

On top of that, buoy fallback (`pickBuoy`) switches to an Oahu buoy when a Maui buoy is offline and says so on screen.

**Supabase is never on the critical path.** Every database call has a 2.5 s timeout and its errors are logged and skipped. If Supabase is down, the API behaves exactly as it did before this change (live data plus in-memory cache). Only `/api/history` returns a 503, which is not cached by the CDN.

## Good, Fair, Rough (the outlook)

`/api/conditions` also returns `outlook`: one slot for now and four for the next planning hours (7 AM, 10 AM, 1 PM, 4 PM Hawaii time), each with a rating for diving and one for fishing. Home and Favorites rank spots by it. The rules are in `server/lib/outlook.ts`: fixed limits on the clarity estimate, the NWS surf forecast and wind. Later slots rerun the clarity rule with that hour's forecasts. The limits are a first proposal, not checked with locals. A missing input gives no rating or caps it at Fair, and an official alert for that shore makes it Rough.

## The map's swell arrows

`/api/map?area=maui` returns one hour of a PacIOOS SWAN grid, thinned to a point every 2 km (`server/lib/feeds/swellGrid.ts`), plus the planning hours. `t` picks one of those hours. It is cached in memory and on the CDN, not in the database. Wind arrows come from each spot's own `/api/conditions`, so the map and the spot page always agree. The coastline is GSHHG, built into `mobile/src/lib/coast.ts` by `mobile/scripts/build-coast.py`. The Satellite and Roads styles are USGS The National Map tiles (USGSImageryTopo and USGSTopo, public domain, no key); phones load those tiles straight from USGS, and the chart shows through if they fail.

## The wind view

Map shows: Wind draws straight streaks over colors by speed. `/api/wind` returns one hour of the NWS gridded forecast for Hawaiʻi (NDFD: speed, gust and direction, about 2.5 km, every 3 hours for 3 days), which `server/lib/grib2.ts` unpacks from the GRIB2 files NWS publishes. NWS drops each hour once it passes, so the ingest job keeps the coming hour in `feed_cache` (`windmap:HHz`, eight rows that are written over) and "now" is blended between that one and the next. Drawing is in `mobile/src/components/WindLayer.web.tsx` (canvas); the native version draws still streaks.

We first used the University of Hawaiʻi WRF model. On Jan 1 2027 it was about 20% too strong over open water compared with NWS, and showed 22 mph at Māʻalaea while the station measured calm. `feed-check` now prints the map next to every station's latest reading.

## How the history fills up

A pg_cron job in Supabase calls `GET /api/ingest` every 15 minutes. The endpoint fetches every buoy plus the tides and stores them, whether or not anyone opened the app. `readings` has `unique (feed, observed_at)`, so refetching the same buoy report stores nothing new. Expect about 48 rows per buoy per day, roughly 10,000 rows a month across 7 feeds, which is tiny for the free plan's 500 MB.

`/api/history?spot=…` reads 8 days of buoy rows and builds 7 Hawaii calendar days (oldest first). For each day it uses the spot's own buoy if it reported, otherwise the first backup buoy that did, and notes the switch. The day's swell is the biggest daytime (6 am to 6 pm) primary swell; the clarity estimate comes from that same reading and is labelled Estimate, Low confidence. Days with no data say "No buoy readings stored for this day." History starts empty and fills from the first ingest run after deploy.

## Accounts (sign-in)

Signing in is optional; every screen works signed out. The app uses Supabase Auth **email sign-in links**: enter an email, tap the link, and you land back on `/account` signed in (the web app reads the session from the link). It needs no passwords and no OAuth setup, which is why it was picked over Google sign-in for now; Google/Apple can be added later without changing the rest. The session is stored on the device (AsyncStorage) and refreshed while the app is open. Links point at the web app, so when the native apps ship we'll add a deep link or switch to 6-digit codes (that needs an edited email template, which Supabase only allows with custom SMTP).

Accounts don't unlock any data yet. When we add per-user features (saved spots, alerts), each new table gets RLS policies like `user_id = auth.uid()`. The ocean-data tables stay server-only.

Supabase's built-in email sender only delivers to members of the Supabase organization and a few emails per hour. That's fine for Martin; before outside testers sign in, set up custom SMTP (Resend, Postmark, etc.) in Supabase → Authentication → Emails.

## Security

| Concern | How it's handled |
| --- | --- |
| Database access | RLS is on for every table, with **no** policies, and `anon` / `authenticated` have every privilege revoked. Only the `service_role` (the server's secret key) can read or write. A CI test proves the public roles get "permission denied". |
| Keys | The **secret** key lives only in Vercel env vars (`SUPABASE_SECRET_KEY`, added by hand in Vercel project settings): never in `mobile/`, never in an `EXPO_PUBLIC_` variable, never in the repo. The app ships only the **publishable** key, which is public by design and can't read the data tables (no grants, RLS on). |
| Ingest endpoint | Requires `Authorization: Bearer <token>`. The token is 256 random bits generated inside Postgres and stored in Supabase Vault. The API checks it through `verify_ingest_token()`, which only `service_role` can execute. Nothing to copy between dashboards, nothing in chat or git. Fails closed if the check errors. |
| Bad data | Check constraints on feed keys and statuses; parsers treat NOAA's "MM" as missing and never invent values. |
| Abuse | Unauthenticated ingest calls cost one database lookup and get a 401. Public endpoints are cached at Vercel's CDN for 2 minutes. |

## Monitoring

Three layers, none needing a new account:

| What | Catches | Where you see it |
| --- | --- | --- |
| `GET /api/health` | Database unreachable or wrong key; 15-min ingest stalled (no fetch for 35+ min) | Open the URL: `{"database":"ok","ingest":"ok"}` or what's wrong. Never shows a secret |
| `ingest-health` pg_cron job (5 min after each ingest) | `/api/ingest` answered non-2xx (pg_net calls are async, so `ingest-feeds` itself always looks green) | Supabase → Integrations → Cron: red runs |
| **Production monitor** GitHub Action, hourly | Anything the smoke test checks: health, spots, labelled conditions, 7-day history, ingest auth, 404s | GitHub emails the repo owner when a scheduled run fails |

Plus CI on every PR, a "Live feeds" workflow that checks every parser against today's real NOAA/PacIOOS/NWS/USGS responses, and weekly Dependabot PRs for the server and GitHub Actions.

## Decision record: where the cache and history live

**ADR-001 · Status: Proposed · Deciders: Martin**

**Context.** Both Maui buoys have been offline for weeks, NOAA has outages, and Vercel functions keep memory only for minutes, so the current in-memory cache forgets everything on a cold start. Divers asked for a 7-day history, which needs readings stored over time even when nobody opens the app. Constraints: free tiers, one non-engineer owner, few moving parts.

| Option | Complexity | Cost | Fit |
| --- | --- | --- | --- |
| **A. Supabase Postgres + pg_cron (chosen)** | Low. Two tables, SQL migrations deployed by the existing GitHub integration | Free plan | Durable, shared by all instances, SQL for history, cron every 15 min included |
| B. Vercel KV/Redis + Vercel Cron | Low | Free tier, but Hobby cron runs **once a day** | Fine for last-good cache, poor for history and useless for a 15-min schedule |
| C. Keep memory only, history from phone storage | Lowest | Free | Each phone would only know what it saw; no history for new users, nothing survives cold starts |

**Decision.** Option A. Supabase holds the shared cache and the history; Supabase's pg_cron triggers ingest; the Vercel API stays the only thing the app talks to.

**Consequences.**
- Easier: outage fallback survives restarts; history and future clarity calibration (Hui O Ka Wai Ola samples) can be plain SQL; new feeds only need a key and an `observedAt`.
- Harder: one more service to watch. Free Supabase projects pause after 7 days with no activity; the 15-minute ingest keeps it active.
- Revisit: if Supabase free limits or pausing become an issue, or when we add accounts (that's when RLS policies for real users would appear).

## Testing

| Layer | What | Where |
| --- | --- | --- |
| Parsers | Real NOAA samples (buoy .txt/.spec, tides) | `server/test/feeds.test.ts` |
| Rules | Labels, stale data, clarity refusal, buoy fallback | `server/test/feeds.test.ts` |
| Cache | DB hit on cold start, last good on outage, Supabase down, dedupe | `server/test/cache.test.ts` |
| Store client | Correct REST calls and key headers | `server/test/store.test.ts` |
| History | Hawaii days, daytime peak, backup buoys | `server/test/history.test.ts` |
| Endpoints | Ingest auth (401/503/fail-closed), history 404/503 | `server/test/handlers.test.ts` |
| Database | Migrations run twice cleanly on real Postgres 17; RLS on; anon denied; dedupe; prune; token check | `server/test/db.test.ts` (CI service container) |
| Production | `npm run smoke` against the live URL | `server/scripts/smoke.ts` |

All of it runs on every pull request in GitHub Actions. Deploy steps are in [deploy-checklist.md](deploy-checklist.md).

## Learning logs (backtesting, phase 1)

The app can only learn from what it saved at the time, so two logs record it ([plan](https://claude.ai/artifact/2o7sSkAESQLbDTQZ8h2uJN)):

- **`spot_snapshots`**: every hour from 5 AM to 7 PM Hawaii time, `/api/snapshot` (called by one pg_cron job per island, `snapshot-maui` at :07 to `snapshot-lanai` at :12) builds each spot's conditions exactly as the app shows them and saves the rating plus every input: source, time, age and staleness of each value, the SWAN swell and NWS wind forecasts at fixed lead times, the NWS surf forecast, alerts, runoff, tide the warnings shown, and every release-check finding (`server/lib/releaseCheck.ts`: missing, old or impossible values, sources that disagree, NWS warnings not respected). `model_version` (`clarity-v0` today, in `server/lib/snapshot.ts`) says which rules produced it; bump it whenever the clarity rules change. One row per spot per hour; a rerun in the same hour adds nothing. Nothing is filled in afterwards, so a backtest sees only what was known then.
- **`field_reports`**: what divers and fishermen saw (clarity on the app's 5-step scale, visibility in feet, waves, wind on the water, tide, water colour, what the app said). Testers are stored by a short code (`t-xxxxxx`, a hash of the name), never by name. Field-check messages are loaded with `npx tsx scripts/import-field-checks.ts < messages.txt > reports.sql`, then run in the Supabase SQL editor; re-running adds nothing twice.

Raw readings and snapshots are kept 400 days (a season next to the one before); field reports are never pruned. Storage estimate: about 2.7 KB per snapshot × 22 spots × 15 hours × 365 days ≈ 330 MB a year before Postgres compression, plus about 95 MB of readings. That fits the free 500 MB plan for year one only with compression; move to Supabase Pro before the paid launch, as planned. `/api/health` reports `snapshot` age for information; it never fails the health check.

## Not built yet

Rain gauges, in-app dive reports, scoring the snapshots against reports and measurements (phase 2), and calibrating the clarity estimate.

## NWS alerts

`server/lib/feeds/alerts.ts` fetches every active Hawaii alert in two calls (`/alerts/active?area=HI` for land zones and counties, `?area=PH` for coastal waters), cached 5 minutes and refreshed by the 15-minute ingest so the last good list survives an NWS outage. Each spot lists its NWS zones in `spots.ts` (`alertZones`: shore zone, Maui County HIC009, nearby marine zones). We match by zone rather than `?point=` because several spot entry points sit just offshore in a marine zone, and a point query there misses the High Surf Advisory issued for the shore next to it. Alerts with a polygon (Flash Flood Warnings) match only spots inside or within 3 km of it. If the list can't be fetched and there is no cached copy, the spot page says "NWS alerts could not be checked" and links to weather.gov/hfo; it never shows "no alerts" it didn't verify.
