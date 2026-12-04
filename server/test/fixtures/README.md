# Test fixtures

- `51205.*`, `tide-hilo.json`, `water-level.json`: real responses captured from NDBC and NOAA CO-OPS.
- `*.sample.*`: hand-built in the documented response format of each API
  (PacIOOS ERDDAP griddap CSV, api.weather.gov, USGS Water Data OGC API),
  because the build container can't reach those hosts. Values are made up.
  Replace them with captured responses when a machine with access runs
  `npx tsx scripts/capture-fixtures.ts`.
- `nws-alerts-hi.json`, `nws-alerts-ph.json`: real NWS Honolulu alerts from
  `api.weather.gov/alerts/active?area=HI` and `?area=PH` on 2026-12-04 (High
  Surf Advisory, Small Craft Advisories), trimmed to the fields we use. The
  Small Craft "WHAT" wind and seas text is illustrative.
