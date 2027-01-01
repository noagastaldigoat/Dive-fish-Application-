/**
 * Starter spots for Kauaʻi, Oʻahu, Molokaʻi, Lānaʻi and Hawaiʻi Island: well
 * known public places only, and none on Niʻihau or Kahoʻolawe (closed to the
 * public).
 *
 * Checked on 2026-12-31: positions are OpenStreetMap ones unless noted, zones
 * come from api.weather.gov/zones?point= around each point, and every spot
 * has a PacIOOS wave-model cell close by. Activities and exposure arcs are
 * FIRST GUESSES to confirm with divers and fishermen on each island.
 *
 * buoyId is left out where no wave buoy sees the same swell; the app then
 * uses the wave model at the spot. backupBuoyIds are for reference only.
 */
import type { IslandId } from './islands.js';
import type { Spot } from './types.js';

type Row = Omit<Spot, 'island' | 'backupBuoyIds'> & { backupBuoyIds?: string[] };
const on = (island: IslandId, rows: Row[]): Spot[] => rows.map((r) => ({ ...r, island, backupBuoyIds: r.backupBuoyIds ?? [] }));

const APPROX = 'Approximate position.';

const KAUAI = on('kauai', [
  {
    id: 'tunnels', name: 'Tunnels (Mākua)', area: 'North Shore', activities: ['dive'], lat: 22.2238, lon: -159.5609,
    buoyId: '51208', backupBuoyIds: ['51201'], exposure: { from: 290, to: 60 }, surfShores: ['North'],
    alertZones: ['HIZ029', 'HIC007', 'PHZ110', 'PHZ111'], tideStationId: '1611683', streamGaugeId: '16108000', streamGaugeIsProxy: true,
    notes: 'Summer spot. Winter swell makes strong currents through the channels. Special fishing rules apply in Hāʻena: check DLNR.',
  },
  {
    id: 'hanalei', name: 'Hanalei Bay', area: 'North Shore', activities: ['fish'], lat: 22.21, lon: -159.5092,
    buoyId: '51208', backupBuoyIds: ['51201'], exposure: { from: 300, to: 30 }, surfShores: ['North'],
    alertZones: ['HIZ029', 'HIC007', 'PHZ111'], tideStationId: '1611683', streamGaugeId: '16103000',
    notes: 'The Hanalei River empties into the bay: brown after rain.',
  },
  {
    id: 'anini', name: 'ʻAnini Beach', area: 'North Shore', activities: ['dive', 'fish'], lat: 22.2248, lon: -159.4488,
    buoyId: '51208', backupBuoyIds: ['51201'], exposure: { from: 310, to: 60 }, surfShores: ['North'],
    alertZones: ['HIZ029', 'HIC007', 'PHZ111'], tideStationId: '1611683', streamGaugeId: '16097500', streamGaugeIsProxy: true,
  },
  {
    id: 'kealia', name: 'Keālia Beach', area: 'East Side', activities: ['fish'], lat: 22.098, lon: -159.306,
    backupBuoyIds: ['51202'], exposure: { from: 20, to: 140 }, surfShores: ['East'],
    alertZones: ['HIZ030', 'HIC007', 'PHZ111'], tideStationId: '1611443', streamGaugeId: '16071500', streamGaugeIsProxy: true,
    notes: APPROX,
  },
  {
    id: 'lydgate', name: 'Lydgate Park', area: 'East Side', activities: ['dive', 'fish'], lat: 22.0368, lon: -159.3373,
    backupBuoyIds: ['51202'], exposure: { from: 30, to: 150 }, surfShores: ['East'],
    alertZones: ['HIZ030', 'HIC007', 'PHZ111'], tideStationId: '1611443', streamGaugeId: '16060000',
    notes: 'Next to the Wailua River mouth: murky after rain.',
  },
  {
    id: 'nawiliwili', name: 'Nāwiliwili Harbor', area: 'East Side', activities: ['fish'], lat: 21.953, lon: -159.3559,
    backupBuoyIds: ['51202'], exposure: { from: 80, to: 170 }, surfShores: ['East', 'South'],
    alertZones: ['HIZ030', 'HIC007', 'PHZ111'], tideStationId: '1611400',
  },
  {
    id: 'koloa-landing', name: 'Kōloa Landing', area: 'South Shore', activities: ['dive'], lat: 21.879, lon: -159.4686,
    backupBuoyIds: ['51211'], exposure: { from: 150, to: 250 }, surfShores: ['South'],
    alertZones: ['HIZ031', 'HIC007', 'PHZ112'], tideStationId: '1611347',
  },
  {
    id: 'poipu', name: 'Poʻipū Beach', area: 'South Shore', activities: ['dive', 'fish'], lat: 21.8732, lon: -159.4529,
    backupBuoyIds: ['51211'], exposure: { from: 120, to: 250 }, surfShores: ['South'],
    alertZones: ['HIZ031', 'HIC007', 'PHZ112'], tideStationId: '1611347',
  },
  {
    id: 'salt-pond', name: 'Salt Pond Beach', area: 'South Shore', activities: ['dive', 'fish'], lat: 21.9003, lon: -159.6073,
    backupBuoyIds: ['51211'], exposure: { from: 150, to: 260 }, surfShores: ['South'],
    alertZones: ['HIZ003', 'HIC007', 'PHZ112'], tideStationId: '1611347', streamGaugeId: '16031000', streamGaugeIsProxy: true,
  },
  {
    id: 'polihale', name: 'Polihale', area: 'West Side', activities: ['fish'], lat: 22.083, lon: -159.766,
    backupBuoyIds: ['51208', '51201'], exposure: { from: 220, to: 350 }, surfShores: ['West', 'North'],
    alertZones: ['HIZ003', 'HIZ029', 'HIC007', 'PHZ112'], tideStationId: '1611401',
    notes: 'Remote, no lifeguard, strong currents and shorebreak.',
  },
]);

const OAHU = on('oahu', [
  {
    id: 'hanauma', name: 'Hanauma Bay', area: 'South Shore', activities: ['dive'], lat: 21.2696, lon: -157.6938,
    buoyId: '51211', backupBuoyIds: ['51212'], exposure: { from: 110, to: 190 }, surfShores: ['South', 'East'],
    alertZones: ['HIZ032', 'HIC003', 'PHZ115'], tideStationId: '1612301',
    notes: 'Marine Life Conservation District: no fishing. Entry is managed by the city: check opening days and reservations.',
  },
  {
    id: 'china-walls', name: 'China Walls (Portlock)', area: 'South Shore', activities: ['dive', 'fish'], lat: 21.2614, lon: -157.7117,
    buoyId: '51211', backupBuoyIds: ['51212'], exposure: { from: 150, to: 270 }, surfShores: ['South'],
    alertZones: ['HIZ032', 'HIC003', 'PHZ115'], tideStationId: '1612301',
    notes: 'Ledge entry. South swell surges up the wall and makes getting out dangerous.',
  },
  {
    id: 'waikiki', name: 'Waikīkī (Queen’s)', area: 'South Shore', activities: ['dive'], lat: 21.272, lon: -157.826,
    buoyId: '51211', backupBuoyIds: ['51212'], exposure: { from: 160, to: 260 }, surfShores: ['South'],
    alertZones: ['HIZ033', 'HIC003', 'PHZ115'], tideStationId: '1612340', streamGaugeId: '16247100',
    notes: `${APPROX} No fishing in the Waikīkī conservation district; the area beside it closes in odd-numbered years. Check DLNR.`,
  },
  {
    id: 'kewalo', name: 'Kewalo Basin', area: 'South Shore', activities: ['dive', 'fish'], lat: 21.2905, lon: -157.858,
    buoyId: '51211', backupBuoyIds: ['51212'], exposure: { from: 160, to: 250 }, surfShores: ['South'],
    alertZones: ['HIZ033', 'HIC003', 'PHZ115'], tideStationId: '1612340', streamGaugeId: '16238000', streamGaugeIsProxy: true,
    notes: 'Busy boat channel: stay clear of the harbor entrance.',
  },
  {
    id: 'electric-beach', name: 'Electric Beach (Kahe)', area: 'West Side', activities: ['dive', 'fish'], lat: 21.3537, lon: -158.131,
    buoyId: '51212', backupBuoyIds: ['51211'], exposure: { from: 200, to: 320 }, surfShores: ['West', 'South'],
    alertZones: ['HIZ006', 'HIC003', 'PHZ115'], tideStationId: '1612482',
    notes: 'Strong outflow current at the power plant pipes.',
  },
  {
    id: 'pokai', name: 'Pōkaʻī Bay', area: 'West Side', activities: ['dive', 'fish'], lat: 21.4425, lon: -158.19,
    backupBuoyIds: ['51212', '51201'], exposure: { from: 200, to: 290 }, surfShores: ['West', 'South'],
    alertZones: ['HIZ006', 'HIC003', 'PHZ115'], tideStationId: '1612482', streamGaugeId: '16211800', streamGaugeIsProxy: true,
    notes: 'Only limited line and crab-net fishing is allowed in the bay: check DLNR.',
  },
  {
    id: 'makaha', name: 'Mākaha', area: 'West Side', activities: ['dive', 'fish'], lat: 21.477, lon: -158.222,
    backupBuoyIds: ['51201', '51212'], exposure: { from: 200, to: 340 }, surfShores: ['West', 'North'],
    alertZones: ['HIZ006', 'HIC003', 'PHZ115'], tideStationId: '1612482', streamGaugeId: '16211600',
    notes: 'Heavy winter shorebreak.',
  },
  {
    id: 'mokuleia', name: 'Mokulēʻia', area: 'North Shore', activities: ['dive', 'fish'], lat: 21.5818, lon: -158.1922,
    buoyId: '51201', backupBuoyIds: ['51202'], exposure: { from: 300, to: 60 }, surfShores: ['North'],
    alertZones: ['HIZ007', 'HIC003', 'PHZ114'], tideStationId: '1612668', streamGaugeId: '16210500', streamGaugeIsProxy: true,
  },
  {
    id: 'haleiwa', name: 'Haleʻiwa', area: 'North Shore', activities: ['fish'], lat: 21.5927, lon: -158.1082,
    buoyId: '51201', backupBuoyIds: ['51202'], exposure: { from: 290, to: 20 }, surfShores: ['North', 'West'],
    alertZones: ['HIZ007', 'HIC003', 'PHZ114'], tideStationId: '1612668', streamGaugeId: '16210500',
    notes: 'Only limited line and crab-net fishing is allowed in and near the harbor: check DLNR.',
  },
  {
    id: 'waimea-bay', name: 'Waimea Bay', area: 'North Shore', activities: ['dive', 'fish'], lat: 21.64, lon: -158.066,
    buoyId: '51201', backupBuoyIds: ['51202'], exposure: { from: 290, to: 20 }, surfShores: ['North', 'West'],
    alertZones: ['HIZ007', 'HIC003', 'PHZ114'], tideStationId: '1612668', streamGaugeId: '16330000',
    notes: `${APPROX} Summer spot, deadly shorebreak in winter. Inside the Pūpūkea conservation district: shore hook-and-line only, check DLNR.`,
  },
  {
    id: 'sharks-cove', name: 'Shark’s Cove (Pūpūkea)', area: 'North Shore', activities: ['dive'], lat: 21.6513, lon: -158.0624,
    buoyId: '51201', backupBuoyIds: ['51202'], exposure: { from: 290, to: 30 }, surfShores: ['North', 'West'],
    alertZones: ['HIZ007', 'HIC003', 'PHZ114'], tideStationId: '1612668', streamGaugeId: '16330000', streamGaugeIsProxy: true,
    notes: 'Summer spot. Inside the Pūpūkea conservation district: no fishing.',
  },
  {
    id: 'kahana', name: 'Kahana Bay', area: 'Windward (East) Side', activities: ['fish'], lat: 21.5638, lon: -157.8692,
    buoyId: '51202', backupBuoyIds: ['51201'], exposure: { from: 10, to: 80 }, surfShores: ['East', 'North'],
    alertZones: ['HIZ035', 'HIC003', 'PHZ114'], tideStationId: 'TPT2777', streamGaugeId: '16296500',
    notes: 'Kahana Stream empties into the bay: murky after rain.',
  },
  {
    id: 'kailua-beach', name: 'Kailua Beach', area: 'Windward (East) Side', activities: ['fish'], lat: 21.3975, lon: -157.726,
    buoyId: '51202', backupBuoyIds: ['51201'], exposure: { from: 10, to: 110 }, surfShores: ['East'],
    alertZones: ['HIZ009', 'HIC003', 'PHZ114'], tideStationId: '1612376', streamGaugeId: '16254000',
  },
  {
    id: 'makapuu', name: 'Makapuʻu', area: 'Windward (East) Side', activities: ['fish'], lat: 21.3113, lon: -157.6602,
    buoyId: '51202', backupBuoyIds: ['51201'], exposure: { from: 10, to: 130 }, surfShores: ['East'],
    alertZones: ['HIZ032', 'HIC003', 'PHZ114'], tideStationId: '1612376', streamGaugeId: '16249000', streamGaugeIsProxy: true,
    notes: 'Powerful shorebreak and currents on trade wind swell.',
  },
]);

const MOLOKAI = on('molokai', [
  {
    id: 'halawa', name: 'Hālawa Bay', area: 'East End', activities: ['fish'], lat: 21.1633, lon: -156.7325,
    backupBuoyIds: ['51205', '51202'], exposure: { from: 20, to: 110 }, surfShores: ['East', 'North'],
    alertZones: ['HIZ037', 'HIC009', 'PHZ117'], tideStationId: '1613155', streamGaugeId: '16400000',
    notes: 'Hālawa Stream empties into the bay: murky after rain.',
  },
  {
    id: 'kumimi', name: 'Kumimi (20 Mile Beach)', area: 'East End', activities: ['dive', 'fish'], lat: 21.1062, lon: -156.746,
    backupBuoyIds: ['51205', '51202'], exposure: { from: 60, to: 180 }, surfShores: ['East', 'South'],
    alertZones: ['HIZ038', 'HIC009', 'PHZ118', 'PHZ120'], tideStationId: '1613155', streamGaugeId: '16400000', streamGaugeIsProxy: true,
  },
  {
    id: 'kaunakakai', name: 'Kaunakakai Wharf', area: 'South Shore', activities: ['fish'], lat: 21.0831, lon: -157.0336,
    backupBuoyIds: ['51213', '51211'], exposure: { from: 130, to: 240 }, surfShores: ['South'],
    alertZones: ['HIZ041', 'HIC009', 'PHZ118'], tideStationId: '1613198', streamGaugeId: '16414200',
    notes: 'Mud flats inside the reef: runoff lingers for days.',
  },
  {
    id: 'papohaku', name: 'Pāpōhaku Beach', area: 'West End', activities: ['fish'], lat: 21.1693, lon: -157.2586,
    backupBuoyIds: ['51201'], exposure: { from: 220, to: 350 }, surfShores: ['West', 'North'],
    alertZones: ['HIZ040', 'HIC009', 'PHZ116'], tideStationId: '1613226',
    notes: 'Very strong currents and shorebreak. No lifeguard.',
  },
]);

const LANAI = on('lanai', [
  {
    id: 'hulopoe', name: 'Hulopoʻe Bay', area: 'South Shore', activities: ['dive'], lat: 20.739, lon: -156.896,
    buoyId: '51213', backupBuoyIds: ['51211'], exposure: { from: 130, to: 230 }, surfShores: ['South'],
    alertZones: ['HIZ044', 'HIC009', 'PHZ118'], tideStationId: '1614465',
    notes: `${APPROX} Marine Life Conservation District: check DLNR before fishing.`,
  },
  {
    id: 'cathedrals', name: 'Cathedrals', area: 'South Shore', activities: ['dive'], lat: 20.734, lon: -156.92,
    buoyId: '51213', backupBuoyIds: ['51211'], exposure: { from: 130, to: 260 }, surfShores: ['South'],
    alertZones: ['HIZ044', 'HIC009', 'PHZ118'], tideStationId: '1614465',
    notes: `${APPROX} Boat access.`,
  },
  {
    id: 'kaumalapau', name: 'Kaumālapaʻu Harbor', area: 'West Side', activities: ['fish'], lat: 20.7872, lon: -156.9915,
    buoyId: '51213', backupBuoyIds: ['51211'], exposure: { from: 190, to: 310 }, surfShores: ['West', 'South'],
    alertZones: ['HIZ043', 'HIC009', 'PHZ118'], tideStationId: '1614465',
    notes: 'Working harbor: stay clear of the barge.',
  },
  {
    id: 'shipwreck', name: 'Shipwreck Beach (Kaiolohia)', area: 'North Shore', activities: ['fish'], lat: 20.9174, lon: -156.9081,
    backupBuoyIds: ['51205', '51202'], exposure: { from: 320, to: 90 }, surfShores: ['North', 'East'],
    alertZones: ['HIZ042', 'HIC009', 'PHZ118'], tideStationId: '1613077',
  },
]);

const LEEWARD = 'Big Island Leeward' as const;
const WINDWARD = 'Big Island Windward and Southeast' as const;
const HAWAII = on('hawaii', [
  {
    id: 'mahukona', name: 'Māhukona', area: 'Kohala (West)', activities: ['dive', 'fish'], lat: 20.1835, lon: -155.902,
    exposure: { from: 210, to: 340 }, surfShores: ['West'], surfTable: LEEWARD,
    alertZones: ['HIZ026', 'HIC001', 'PHZ123'], tideStationId: '1617277',
  },
  {
    id: 'hapuna', name: 'Hāpuna Beach', area: 'Kohala (West)', activities: ['dive', 'fish'], lat: 19.9922, lon: -155.8258,
    exposure: { from: 230, to: 330 }, surfShores: ['West'], surfTable: LEEWARD,
    alertZones: ['HIZ026', 'HIC001', 'PHZ123'], tideStationId: '1617433',
  },
  {
    id: 'puako', name: 'Puakō Reef', area: 'Kohala (West)', activities: ['dive', 'fish'], lat: 19.972, lon: -155.848,
    exposure: { from: 240, to: 350 }, surfShores: ['West'], surfTable: LEEWARD,
    alertZones: ['HIZ026', 'HIC001', 'PHZ123'], tideStationId: '1617433',
    notes: `${APPROX} No nets except throw net on this reef: check DLNR.`,
  },
  {
    id: 'garden-eel-cove', name: 'Garden Eel Cove', area: 'Kona (West)', activities: ['dive'], lat: 19.737, lon: -156.055,
    exposure: { from: 230, to: 350 }, surfShores: ['West'], surfTable: LEEWARD,
    alertZones: ['HIZ023', 'HIC001', 'PHZ123'], tideStationId: '1617846',
    notes: `${APPROX} Manta ray night dive site.`,
  },
  {
    id: 'kailua-pier', name: 'Kailua Pier', area: 'Kona (West)', activities: ['dive', 'fish'], lat: 19.6392, lon: -155.9968,
    exposure: { from: 180, to: 290 }, surfShores: ['West', 'South'], surfTable: LEEWARD,
    alertZones: ['HIZ023', 'HIC001', 'PHZ123'], tideStationId: '1617846', streamGaugeId: '16759600', streamGaugeIsProxy: true,
    notes: 'Kailua Bay is a fishing management area with zones: check DLNR.',
  },
  {
    id: 'kahaluu', name: 'Kahaluʻu Beach', area: 'Kona (West)', activities: ['dive'], lat: 19.5793, lon: -155.9675,
    exposure: { from: 200, to: 300 }, surfShores: ['West', 'South'], surfTable: LEEWARD,
    alertZones: ['HIZ023', 'HIC001', 'PHZ123'], tideStationId: '1617846', streamGaugeId: '16759600', streamGaugeIsProxy: true,
    notes: 'Special fishing rules apply in the bay: check DLNR.',
  },
  {
    id: 'kealakekua', name: 'Kealakekua Bay', area: 'Kona (West)', activities: ['dive'], lat: 19.4771, lon: -155.9271,
    exposure: { from: 190, to: 280 }, surfShores: ['West', 'South'], surfTable: LEEWARD,
    alertZones: ['HIZ023', 'HIC001', 'PHZ123'], tideStationId: '1618021',
    notes: 'Marine Life Conservation District: check DLNR before fishing. Kayak landings need a permit.',
  },
  {
    id: 'two-step', name: 'Two Step (Hōnaunau)', area: 'Kona (West)', activities: ['dive', 'fish'], lat: 19.4228, lon: -155.9125,
    exposure: { from: 200, to: 310 }, surfShores: ['West', 'South'], surfTable: LEEWARD,
    alertZones: ['HIZ023', 'HIC001', 'PHZ123'], tideStationId: '1618021',
  },
  {
    id: 'south-point', name: 'South Point (Ka Lae)', area: 'Kaʻū (South)', activities: ['fish'], lat: 18.913, lon: -155.683,
    exposure: { from: 90, to: 300 }, surfShores: ['South', 'West'], surfTable: LEEWARD,
    alertZones: ['HIZ051', 'HIC001', 'PHZ123'], tideStationId: '1618578',
    notes: `${APPROX} Cliffs, extreme currents and wind. Do not swim here.`,
  },
  {
    id: 'punaluu', name: 'Punaluʻu Black Sand Beach', area: 'Kaʻū (South)', activities: ['fish'], lat: 19.135, lon: -155.504,
    exposure: { from: 80, to: 200 }, surfShores: ['South', 'East'], surfTable: WINDWARD,
    alertZones: ['HIZ052', 'HIC001', 'PHZ122'], tideStationId: '1618578', streamGaugeId: '16770500', streamGaugeIsProxy: true,
    notes: `${APPROX} Keep well away from resting turtles.`,
  },
  {
    id: 'pohoiki', name: 'Pohoiki (Isaac Hale)', area: 'Puna (East)', activities: ['fish'], lat: 19.4598, lon: -154.843,
    backupBuoyIds: ['51206'], exposure: { from: 50, to: 190 }, surfShores: ['East', 'South'], surfTable: WINDWARD,
    alertZones: ['HIZ052', 'HIC001', 'PHZ122'], tideStationId: '1617760',
  },
  {
    id: 'richardson', name: 'Richardson Beach (Hilo)', area: 'Hilo (East)', activities: ['dive', 'fish'], lat: 19.7356, lon: -155.0134,
    buoyId: '51206', exposure: { from: 320, to: 80 }, surfShores: ['East', 'North'], surfTable: WINDWARD,
    alertZones: ['HIZ053', 'HIC001', 'PHZ122'], tideStationId: '1617760', streamGaugeId: '16704000', streamGaugeIsProxy: true,
  },
  {
    id: 'laupahoehoe', name: 'Laupāhoehoe Point', area: 'Hāmākua (East)', activities: ['fish'], lat: 19.9933, lon: -155.2404,
    backupBuoyIds: ['51206'], exposure: { from: 320, to: 100 }, surfShores: ['North', 'East'], surfTable: WINDWARD,
    alertZones: ['HIZ053', 'HIC001', 'PHZ122'], tideStationId: '1617760', streamGaugeId: '16717700', streamGaugeIsProxy: true,
    notes: 'Exposed, rough entry on almost any swell.',
  },
]);

export const OTHER_ISLAND_SPOTS: Spot[] = [...KAUAI, ...OAHU, ...MOLOKAI, ...LANAI, ...HAWAII];
