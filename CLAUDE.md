# Clearside

Fishing and diving conditions for Maui spots: water clarity, swell, tides, wind, runoff and alerts. People use this to decide whether to get in the water, so being honest about the data matters more than looking complete.

The owner is not an engineer. Explain changes and trade-offs in plain language, and show screenshots for visual changes.

## Product rules (don't break these)

- Every reading is labelled Measured, Forecast, Estimate, Calculated or Official, with its source and time.
- Never show old data as current. Cached or stale values keep their original time and get the "Old data" treatment.
- Never invent a value. If a source is missing or down, say so on screen. Never show "no alerts" unless NWS was actually checked.
- Water clarity is an uncalibrated rule of thumb: always an Estimate, confidence capped at Low. It refuses to guess when its inputs are more than 12 h old.
- If a backup buoy or borrowed stream gauge is used, tell the user.
- Keep the safety disclaimer on every spot page.
- Sign-in is optional; don't put existing features behind it.

## Layout

- `mobile/`: Expo / React Native app (iPhone, Android, web). Screens are in `src/app/`. **Read `mobile/AGENTS.md` before changing anything here**; Expo APIs change every release.
- `server/`: conditions API on Vercel, which also builds and serves the web app. Endpoints in `api/`, one parser per data source in `lib/feeds/`, spots in `lib/spots.ts`.
- `supabase/migrations/`: feed cache, 7-day history, ingest schedule.
- `docs/architecture.md`: how it works and why. Read it before changing caching, ingest, auth or the database.
- `docs/deploy-checklist.md`: deploying, rollback and troubleshooting.

## Commands

```bash
# server/
npm run dev                      # API on :3001, live data
DATA_MODE=fixtures npm run dev   # saved samples, works offline
npm test && npm run typecheck

# mobile/
npx expo start                   # press w for web
npm run typecheck                # no lint or unit tests are set up here
npx expo install <package>       # use this, not npm install, to add packages
```

Migration tests (`server/test/db.test.ts`) are skipped unless `DATABASE_URL` points at a Postgres. Use a throwaway local one, never production. CI always runs them.

Run the checks for each folder you touched before calling work done.

## Conventions

- The app gets ocean data only from our API, never directly from NOAA or Supabase tables. Supabase in the app is for sign-in only.
- The API must keep working when Supabase is down.
- Colors, fonts and radii come from `mobile/src/design/tokens.ts`; reuse the components in `mobile/src/design/`.
- New or changed feed parsers need tests against real saved responses in `server/test/fixtures/`.
- Days and times are Hawaii time, not the server's.
- Spell Hawaiian place names with ʻokina and kahakō (Hoʻokipa, Māʻalaea).
- Spot coordinates and swell-exposure arcs are first guesses. Don't present them as verified.

## Database and secrets

- Merging to `main` deploys to production: Vercel builds the site and Supabase applies new migrations.
- Never edit or delete a merged migration; add a new one with a later timestamp. It must be safe to run twice.
- New tables need RLS on and no public grants. Per-user tables also need `user_id = auth.uid()` policies.
- The Supabase secret key lives only in Vercel. Never put it in the repo, in `mobile/`, or in any `EXPO_PUBLIC_` variable.
