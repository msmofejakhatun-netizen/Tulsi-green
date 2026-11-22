import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export const SUPABASE_URL = process.env.VITE_SUPABASE_URL?.trim() || '';
export const SUPABASE_ANON_KEY = process.env.VITE_SUPABASE_ANON_KEY?.trim() || '';

export const isSupabaseConfigured = Boolean(
  SUPABASE_URL &&
    SUPABASE_ANON_KEY &&
    SUPABASE_URL.startsWith('http') &&
    !SUPABASE_URL.includes('your-project-id')
);

let browserClient: SupabaseClient | null = null;

export function getSupabaseClient(): SupabaseClient {
  if (!browserClient) {
    const url = isSupabaseConfigured ? SUPABASE_URL : 'https://placeholder.supabase.co';
    const key = isSupabaseConfigured ? SUPABASE_ANON_KEY : 'placeholder-anon-key';
    browserClient = createClient(url, key, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
  }
  return browserClient;
}

export const supabase = getSupabaseClient();

/**
 * Creates a secondary non-persisting Supabase client so Admin/Manager can
 * sign up a new user via auth.signUp() without replacing or logging out
 * their own active browser session.
 */
export function createNonPersistingSupabaseClient(): SupabaseClient {
  if (!isSupabaseConfigured) {
    throw new Error('Supabase environment variables (VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY) are not configured.');
  }
  return createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}
