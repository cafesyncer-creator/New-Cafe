import { createBrowserClient } from '@supabase/ssr';
import { Database } from './types';
import { isSupabaseConfigured } from './config';

let client: ReturnType<typeof createBrowserClient<Database>> | null = null;

export function createClient(): ReturnType<typeof createBrowserClient<Database>> {
  if (client) return client;

  const configured = isSupabaseConfigured();
  const supabaseUrl = configured
    ? process.env.NEXT_PUBLIC_SUPABASE_URL!
    : 'https://unconfigured.supabase.co';
  const supabaseAnonKey = configured
    ? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
    : 'unconfigured-anon-key';

  client = createBrowserClient<Database>(supabaseUrl, supabaseAnonKey, {
    realtime: {
      params: {
        eventsPerSecond: 20,
      },
    },
    global: {
      fetch: (input, init) => {
        if (!isSupabaseConfigured()) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                message: 'Supabase API URL and key are not configured yet.',
                error: 'unconfigured',
                code: 'UNCONFIGURED',
              }),
              {
                status: 400,
                headers: { 'Content-Type': 'application/json' },
              }
            )
          );
        }

        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 12000);
        const upstreamSignal = init?.signal;
        if (upstreamSignal) {
          if (upstreamSignal.aborted) {
            controller.abort();
          } else {
            upstreamSignal.addEventListener('abort', () => controller.abort(), { once: true });
          }
        }
        const combinedSignal =
          upstreamSignal && typeof (AbortSignal as any).any === 'function'
            ? (AbortSignal as any).any([upstreamSignal, controller.signal])
            : controller.signal;

        return fetch(input, {
          ...init,
          signal: combinedSignal,
        }).finally(() => clearTimeout(timeoutId));
      },
    },
  });

  return client;
}

export const supabase = createClient();
