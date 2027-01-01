import AsyncStorage from '@react-native-async-storage/async-storage';
import type { ClarityEstimate, Reading, Spot, SpotConditions } from './types';

import { Platform } from 'react-native';

/** The live API on Vercel. */
export const PRODUCTION_API_URL = 'https://dive-fish-application-server.vercel.app';

/**
 * Where the conditions API lives.
 * - EXPO_PUBLIC_API_URL wins if set (e.g. http://192.168.1.20:3001 to test a local server from a phone).
 * - Web: same site as the page (the web app is served by the API's Vercel project),
 *   except on localhost, where the local server runs on port 3001.
 * - iPhone/Android: the live Vercel API.
 */
function resolveApiUrl(): string {
  if (process.env.EXPO_PUBLIC_API_URL) return process.env.EXPO_PUBLIC_API_URL;
  if (Platform.OS === 'web') {
    const host = typeof window !== 'undefined' ? window.location.hostname : '';
    return host === 'localhost' || host === '127.0.0.1' ? 'http://localhost:3001' : '';
  }
  return PRODUCTION_API_URL;
}

export const API_URL = resolveApiUrl();

export interface Loaded<T> {
  data: T;
  /** True when the network failed and this came from the phone's saved copy. */
  offline: boolean;
  savedAt: string;
}

async function getWithOfflineCopy<T>(path: string): Promise<Loaded<T>> {
  const key = `cache:${path}`;
  try {
    const res = await fetch(`${API_URL}${path}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as T;
    const savedAt = new Date().toISOString();
    AsyncStorage.setItem(key, JSON.stringify({ data, savedAt })).catch(() => {});
    return { data, offline: false, savedAt };
  } catch (e) {
    const saved = await AsyncStorage.getItem(key).catch(() => null);
    if (saved) {
      const { data, savedAt } = JSON.parse(saved) as { data: T; savedAt: string };
      return { data, offline: true, savedAt };
    }
    throw e;
  }
}

export const getSpots = () => getWithOfflineCopy<{ spots: Spot[] }>('/api/spots');
export const getConditions = (id: string) =>
  getWithOfflineCopy<SpotConditions>(`/api/conditions?spot=${encodeURIComponent(id)}`);

export type SwellArea = 'kauai' | 'oahu' | 'maui' | 'hawaii';
/** Swell over the water around an island (same shape as mapHandler in server/lib/handlers.ts). */
export interface SwellMap {
  area: SwellArea;
  slots: { time: string; now: boolean }[];
  /** points: [lat, lon, height ft, peak period s, direction it comes from in degrees]. */
  swell: { status: string; time: string | null; points: [number, number, number, number | null, number][] };
}
/** Not kept for offline use: an old swell map looks just like a current one. */
export async function getSwellMap(area: SwellArea, slot: string): Promise<SwellMap> {
  const res = await fetch(`${API_URL}/api/map?area=${area}${slot === 'now' ? '' : `&t=${encodeURIComponent(slot)}`}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as SwellMap;
}

/** One hour of wind (same shape as server/lib/feeds/windGrid.ts). u and v are tenths of a mph toward east and north. */
export interface WindGrid {
  time: string;
  lat0: number;
  lon0: number;
  dLat: number;
  dLon: number;
  rows: number;
  cols: number;
  u: (number | null)[];
  v: (number | null)[];
}
async function getLive<T>(path: string): Promise<T> {
  const res = await fetch(`${API_URL}${path}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as T;
}
/** Like the swell map, not kept for offline use. */
export const getWindGrid = (grid: 'hi' | 'mo', time: string) =>
  getLive<{ status: string; grid: WindGrid | null }>(`/api/wind?grid=${grid}${time === 'now' ? '' : `&t=${encodeURIComponent(time)}`}`);
export interface WindPointHour {
  time: string;
  speedMph: number | null;
  gustMph: number | null;
  directionDeg: number | null;
}
export const getWindPoint = (lat: number, lon: number) =>
  getLive<{ status: string; hours: WindPointHour[] }>(`/api/wind-point?lat=${lat.toFixed(2)}&lon=${lon.toFixed(2)}`);

/** One Hawaii day of the 7-day history (same shape as server/lib/history.ts). */
export interface HistoryDay {
  date: string; // YYYY-MM-DD, Hawaii
  swell: Reading | null;
  clarity: Reading<ClarityEstimate> | null;
  waterTempF: number | null;
  readingCount: number;
  note?: string;
}

export const getHistory = (id: string) =>
  getWithOfflineCopy<{ days: HistoryDay[] }>(`/api/history?spot=${encodeURIComponent(id)}`);
