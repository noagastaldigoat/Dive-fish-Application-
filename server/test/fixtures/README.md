# Test fixtures

- `51205.*`, `tide-hilo.json`, `water-level.json`: real responses captured from NDBC and NOAA CO-OPS.
- `*.sample.*`: hand-built in the documented response format of each API
  (PacIOOS ERDDAP griddap CSV, api.weather.gov, USGS Water Data OGC API),
  because the build container can't reach those hosts. Values are made up.
  Replace them with captured responses when a machine with access runs
  `npx tsx scripts/capture-fixtures.ts`.
