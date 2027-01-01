/**
 * The main Hawaiian islands and the sources that differ from one to the next.
 *
 * Checked against the live feeds on 2026-12-31. Two islands have no spots on
 * purpose: Niʻihau is privately owned and Kahoʻolawe is a closed reserve.
 */
export type IslandId = 'kauai' | 'oahu' | 'molokai' | 'lanai' | 'maui' | 'hawaii';

/** Tables in the NWS Honolulu surf forecast. There is none for Molokaʻi or Lānaʻi. */
export const SURF_TABLES = ['Kauai', 'Oahu', 'Maui', 'Big Island Windward and Southeast', 'Big Island Leeward'] as const;
export type SurfTable = (typeof SURF_TABLES)[number];

export interface Island {
  id: IslandId;
  name: string;
  /** PacIOOS SWAN dataset. The Maui grid also covers Molokaʻi and Lānaʻi. */
  swan: { dataset: string; name: string; url: string };
  /** County zone used by NWS for county-wide alerts. */
  countyZone: string;
}

const SWAN_MAUI = { dataset: 'swan_maui', name: 'PacIOOS SWAN Maui wave model', url: 'https://www.pacioos.hawaii.edu/waves/model-maui/' };

/** West to east, the order the app lists them in. */
export const ISLANDS: Island[] = [
  {
    id: 'kauai',
    name: 'Kauaʻi',
    swan: { dataset: 'swan_kauai', name: 'PacIOOS SWAN Kauaʻi wave model', url: 'https://www.pacioos.hawaii.edu/waves/model-kauai/' },
    countyZone: 'HIC007',
  },
  {
    id: 'oahu',
    name: 'Oʻahu',
    swan: { dataset: 'swan_oahu', name: 'PacIOOS SWAN Oʻahu wave model', url: 'https://www.pacioos.hawaii.edu/waves/model-oahu/' },
    countyZone: 'HIC003',
  },
  { id: 'molokai', name: 'Molokaʻi', swan: SWAN_MAUI, countyZone: 'HIC009' },
  { id: 'lanai', name: 'Lānaʻi', swan: SWAN_MAUI, countyZone: 'HIC009' },
  { id: 'maui', name: 'Maui', swan: SWAN_MAUI, countyZone: 'HIC009' },
  {
    id: 'hawaii',
    name: 'Hawaiʻi Island',
    swan: { dataset: 'swan_bigi', name: 'PacIOOS SWAN Hawaiʻi Island wave model', url: 'https://www.pacioos.hawaii.edu/waves/model-bigisland/' },
    countyZone: 'HIC001',
  },
];

export function island(id: IslandId): Island {
  return ISLANDS.find((i) => i.id === id)!;
}
