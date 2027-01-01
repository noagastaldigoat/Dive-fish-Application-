import AsyncStorage from '@react-native-async-storage/async-storage';
import type { IslandId, Spot } from './types';

/** West to east, as on a chart. Same ids as server/lib/islands.ts. */
export const ISLANDS: { id: IslandId; name: string }[] = [
  { id: 'kauai', name: 'Kauaʻi' },
  { id: 'oahu', name: 'Oʻahu' },
  { id: 'molokai', name: 'Molokaʻi' },
  { id: 'lanai', name: 'Lānaʻi' },
  { id: 'maui', name: 'Maui' },
  { id: 'hawaii', name: 'Hawaiʻi' },
];
export const DEFAULT_ISLAND: IslandId = 'maui';

export const isIsland = (v: unknown): v is IslandId => ISLANDS.some((i) => i.id === v);
export const islandName = (id: IslandId) => ISLANDS.find((i) => i.id === id)!.name;
export const islandOf = (s: Spot): IslandId => s.island ?? DEFAULT_ISLAND;

const KEY = 'island';
/** The island picked last time on this phone. */
export async function savedIsland(): Promise<IslandId> {
  const v = await AsyncStorage.getItem(KEY).catch(() => null);
  return isIsland(v) ? v : DEFAULT_ISLAND;
}
export const saveIsland = (id: IslandId) => void AsyncStorage.setItem(KEY, id).catch(() => {});

/** Lets "hookipa" find "Hoʻokipa" and "makaha" find "Mākaha". */
export const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f\u02bb\u2018\u2019']/g, '').toLowerCase();
