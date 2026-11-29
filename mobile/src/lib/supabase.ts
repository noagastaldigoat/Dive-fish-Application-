/**
 * Supabase client for sign-in only.
 *
 * The app reads ocean data from our own API, never from Supabase tables
 * (those are locked to the server). This client exists so people can sign
 * in; later it can hold per-user things like saved spots, behind RLS.
 *
 * The publishable key is designed to be public: it can only do what RLS and
 * Auth allow. NEVER put the secret key in this app.
 */
import 'react-native-url-polyfill/auto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';
import { Platform } from 'react-native';

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL ?? 'https://wcidjntfrwkgcfydgozy.supabase.co';
const SUPABASE_PUBLISHABLE_KEY =
  process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? 'sb_publishable_TBicu7P_L8JfxWrCG0gKFg__ixPQWBd';

// expo export pre-renders web pages in Node, where there is no window/storage.
const isServer = Platform.OS === 'web' && typeof window === 'undefined';
const storage = {
  getItem: (k: string) => (isServer ? null : AsyncStorage.getItem(k)),
  setItem: (k: string, v: string) => (isServer ? undefined : AsyncStorage.setItem(k, v)),
  removeItem: (k: string) => (isServer ? undefined : AsyncStorage.removeItem(k)),
};

export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    storage,
    autoRefreshToken: true,
    persistSession: true,
    // On web, finish sign-in when the person taps the link in the email.
    detectSessionInUrl: Platform.OS === 'web',
  },
});
