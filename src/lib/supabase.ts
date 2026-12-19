import 'react-native-url-polyfill/auto';
import 'expo-sqlite/localStorage/install';

import { createClient } from '@supabase/supabase-js';
import { Platform } from 'react-native';
import { checkSupabaseConfig } from './supabase-config';

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
const supabasePublishableKey = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

const configCheck = checkSupabaseConfig(supabaseUrl, supabasePublishableKey);
export const isSupabaseConfigured = configCheck.ok;

if (!configCheck.ok) {
  // Production must fail loudly: silently using a dummy project turns a config
  // mistake into confusing auth/network errors for every user. Development and
  // tests keep working with the placeholder client. The Pages workflow already
  // refuses to build without the real variables, so this only fires on a
  // genuinely misconfigured deployment.
  if (process.env.NODE_ENV === 'production') throw new Error(`KaamSetu is misconfigured: ${configCheck.error}`);
  console.warn(`Supabase is not configured. ${configCheck.error}`);
}

export const supabase = createClient(
  supabaseUrl ?? 'https://example.supabase.co',
  supabasePublishableKey ?? 'missing-publishable-key',
  {
    auth: {
      storage: globalThis.localStorage,
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: Platform.OS === 'web',
    },
  },
);
