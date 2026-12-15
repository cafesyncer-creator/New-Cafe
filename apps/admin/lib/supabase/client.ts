import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Database } from '@/lib/supabase/types';
import { isSupabaseConfigured } from '@/lib/supabase/config';

let client: SupabaseClient<Database> | null = null;

export function createClient(): SupabaseClient<Database> {
  if (client) return client;

  const configured = isSupabaseConfigured();
  const supabaseUrl = configured
    ? process.env.NEXT_PUBLIC_SUPABASE_URL!
    : 'https://unconfigured.supabase.co';
  const supabaseAnonKey = configured
    ? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
    : 'unconfigured-anon-key';

  client = createSupabaseClient<Database>(supabaseUrl, supabaseAnonKey, {
    auth: {
      persistSession: configured,
      autoRefreshToken: configured,
      detectSessionInUrl: configured,
      storage: typeof window !== 'undefined' ? window.localStorage : undefined,
    },
    realtime: {
      params: {
        eventsPerSecond: 20,
      },
    },
    global: configured
      ? undefined
      : {
          fetch: () =>
            Promise.resolve(
              new Response(
                JSON.stringify({
                  message: 'Supabase API credentials not configured.',
                  code: 'UNCONFIGURED',
                }),
                { status: 400, headers: { 'Content-Type': 'application/json' } }
              )
            ),
        },
  });

  return client;
}

export const supabase = createClient();
