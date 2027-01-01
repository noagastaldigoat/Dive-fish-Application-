/** Small choices kept on this phone: favorite spots, and Dive or Fish. */
import { useSyncExternalStore } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Activity } from './types';

function stored<T>(key: string, initial: T, valid: (v: unknown) => v is T) {
  let value = initial;
  let touched = false;
  const listeners = new Set<() => void>();
  const tell = () => listeners.forEach((l) => l());
  // A server render has no storage, and a blocked store must not stop the app.
  if (typeof window !== 'undefined') {
    AsyncStorage.getItem(key)
      .then((raw) => {
        const v: unknown = raw ? JSON.parse(raw) : null;
        // A choice made before the saved one was read wins.
        if (touched || !valid(v)) return;
        value = v;
        tell();
      })
      .catch(() => {});
  }
  const subscribe = (l: () => void) => {
    listeners.add(l);
    return () => void listeners.delete(l);
  };
  return {
    get: () => value,
    set(v: T) {
      touched = true;
      value = v;
      tell();
      AsyncStorage.setItem(key, JSON.stringify(v)).catch(() => {});
    },
    use: () => useSyncExternalStore(subscribe, () => value, () => initial),
  };
}

const favorites = stored<string[]>('favorites', [], (v): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string'));
const mode = stored<Activity>('mode', 'dive', (v): v is Activity => v === 'dive' || v === 'fish');

export const useFavorites = favorites.use;
export function toggleFavorite(id: string) {
  const now = favorites.get();
  favorites.set(now.includes(id) ? now.filter((x) => x !== id) : [...now, id]);
}

export type MapStyle = 'satellite' | 'roads' | 'chart';
const mapStyle = stored<MapStyle>('mapStyle', 'satellite', (v): v is MapStyle => v === 'satellite' || v === 'roads' || v === 'chart');
export const useMapStyle = mapStyle.use;
export const setMapStyle = mapStyle.set;

const windUnit = stored<'kt' | 'mph'>('windUnit', 'kt', (v): v is 'kt' | 'mph' => v === 'kt' || v === 'mph');
export const useWindUnit = windUnit.use;
export const setWindUnit = windUnit.set;

export const useMode = mode.use;
export const setMode = mode.set;
