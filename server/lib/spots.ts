import type { Spot } from './types.js';

/**
 * Starter set of Maui spots. Coordinates are approximate entry points and the
 * exposure arcs are first guesses from the coastline; both should be reviewed
 * with local divers and fishermen before launch.
 *
 * buoyId picks the closest relevant swell buoy. Maui has no buoy off the south
 * or east shore, so south-side spots use the Lanai buoy as a proxy (noted in
 * the app as lower confidence).
 */
// Backups when Maui's own buoys are down (both were offline in Nov 2026).
// Other islands' buoys only roughly match what reaches Maui, so the app says
// which buoy it used and why.
const NORTH_BACKUPS = ['51201', '51202']; // Waimea Bay (NW swell), Mokapu Point (N/NE)
const SOUTH_BACKUPS = ['51211']; // Pearl Harbor entrance (south swell)

// Runoff gauges (USGS). Olowalu and Honolua streams aren't gauged, so they
// borrow Honokōhau (same West Maui mountains, same storms) as a rain proxy.
// South Maui gulches aren't gauged at all and run only after big storms.

// Tides: NOAA subordinate prediction stations (Lahaina for West Maui, Mākena
// for South Maui). Honolua is 13 km north of Lahaina, the nearest station.
// Surf shores follow how NWS Honolulu words its Maui surf forecast; Olowalu
// faces SSW and takes south swells, so it reads the South row.

// NWS alert zones (checked against api.weather.gov/zones?point= on 2026-12-04,
// 1-2 km inland and offshore of each entry point):
//   HIZ017 Maui Windward West   HIZ018 Maui Leeward West   HIZ045 Maui Central Valley North
//   HIZ049 South Maui/Upcountry HIC009 Maui County
//   PHZ117 Maui County Windward Waters  PHZ118 Maui County Leeward Waters
//   PHZ120 Pailolo Channel  PHZ121 Alenuihaha Channel
// Molokini is offshore (PHZ118 only); it also takes South Maui's shore zone,
// since a south swell big enough for a surf advisory there reaches the crater.

export const SPOTS: Spot[] = [
  {
    id: 'olowalu',
    name: 'Olowalu',
    area: 'West Maui',
    activities: ['dive', 'fish'],
    lat: 20.809,
    lon: -156.622,
    buoyId: '51213',
    backupBuoyIds: SOUTH_BACKUPS,
    exposure: { from: 170, to: 270 },
    alertZones: ['HIZ018', 'HIC009', 'PHZ118'],
    tideStationId: 'TPT2799',
    surfShores: ['South'],
    streamGaugeId: '16620000',
    streamGaugeIsProxy: true,
    notes: 'Shallow reef; clouds up fast after rain in the valley. Swell from the Lanai buoy is a proxy.',
  },
  {
    id: 'honolua',
    name: 'Honolua Bay',
    area: 'West Maui',
    activities: ['dive'],
    lat: 21.014,
    lon: -156.638,
    buoyId: '51205',
    backupBuoyIds: NORTH_BACKUPS,
    exposure: { from: 280, to: 20 },
    alertZones: ['HIZ017', 'HIC009', 'PHZ118', 'PHZ120'],
    tideStationId: 'TPT2799',
    surfShores: ['North', 'West'],
    streamGaugeId: '16620000',
    streamGaugeIsProxy: true,
    notes: 'Best in summer. Any NW swell turns it murky and dangerous.',
  },
  {
    id: 'makena',
    name: 'Mākena Landing',
    area: 'South Maui',
    activities: ['dive', 'fish'],
    lat: 20.654,
    lon: -156.443,
    buoyId: '51213',
    backupBuoyIds: SOUTH_BACKUPS,
    exposure: { from: 160, to: 280 },
    alertZones: ['HIZ049', 'HIC009', 'PHZ118'],
    tideStationId: '1615202',
    surfShores: ['South'],
  },
  {
    id: 'ahihi',
    name: 'ʻĀhihi-Kīnaʻu',
    area: 'South Maui',
    activities: ['dive'],
    lat: 20.601,
    lon: -156.422,
    buoyId: '51213',
    backupBuoyIds: SOUTH_BACKUPS,
    exposure: { from: 150, to: 270 },
    alertZones: ['HIZ049', 'HIC009', 'PHZ121', 'PHZ118'],
    tideStationId: '1615202',
    surfShores: ['South', 'West'],
    notes: 'Natural Area Reserve: no fishing or taking of marine life.',
  },
  {
    id: 'molokini',
    name: 'Molokini Crater',
    area: 'Offshore South Maui',
    activities: ['dive'],
    lat: 20.633,
    lon: -156.496,
    buoyId: '51213',
    backupBuoyIds: SOUTH_BACKUPS,
    exposure: { from: 120, to: 300 },
    alertZones: ['HIZ049', 'HIC009', 'PHZ118'],
    tideStationId: '1615202',
    surfShores: ['South'],
    notes: 'Boat access only. Marine Life Conservation District.',
  },
  {
    id: 'kanaha',
    name: 'Kanahā',
    area: 'North Shore',
    activities: ['fish'],
    lat: 20.901,
    lon: -156.442,
    buoyId: '51205',
    backupBuoyIds: NORTH_BACKUPS,
    exposure: { from: 300, to: 90 },
    alertZones: ['HIZ045', 'HIC009', 'PHZ117'],
    surfShores: ['North', 'East'],
    streamGaugeId: '16604500',
    streamGaugeIsProxy: true,
  },
  {
    id: 'kahului-breakwall',
    name: 'Kahului Breakwall',
    area: 'North Shore',
    activities: ['fish'],
    lat: 20.899,
    lon: -156.472,
    buoyId: '51205',
    backupBuoyIds: NORTH_BACKUPS,
    exposure: { from: 315, to: 45 },
    alertZones: ['HIZ045', 'HIC009', 'PHZ117'],
    surfShores: ['North'],
    streamGaugeId: '16604500',
  },
];

export function getSpot(id: string): Spot | undefined {
  return SPOTS.find((s) => s.id === id);
}
