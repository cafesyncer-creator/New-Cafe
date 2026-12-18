/**
 * Validates whether real Supabase credentials have been provided
 * in environment variables.
 */
export function isSupabaseConfigured(): boolean {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';

  if (!url || !anonKey) return false;
  if (url.includes('placeholder') || url.includes('your-project') || url.includes('example.com')) {
    return false;
  }
  if (anonKey.includes('placeholder') || anonKey.includes('your-anon-key')) {
    return false;
  }
  if (!url.startsWith('http://') && !url.startsWith('https://')) {
    return false;
  }

  return true;
}

function resolvePortalUrl(envValue: string | undefined, defaultPort: number): string {
  if (envValue) return envValue;
  if (typeof window !== 'undefined' && window.location?.hostname) {
    return `${window.location.protocol}//${window.location.hostname}:${defaultPort}`;
  }
  return `http://localhost:${defaultPort}`;
}

export function getMasterAppUrl(): string {
  return resolvePortalUrl(process.env.NEXT_PUBLIC_MASTER_APP_URL, 3000);
}

export function getAdminAppUrl(): string {
  return resolvePortalUrl(process.env.NEXT_PUBLIC_ADMIN_APP_URL, 3001);
}

export function getShopAppUrl(): string {
  return resolvePortalUrl(process.env.NEXT_PUBLIC_SHOP_APP_URL, 3002);
}

