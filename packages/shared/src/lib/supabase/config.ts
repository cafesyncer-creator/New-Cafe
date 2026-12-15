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

export function getMasterAppUrl(): string {
  return process.env.NEXT_PUBLIC_MASTER_APP_URL || 'http://localhost:3000';
}

export function getAdminAppUrl(): string {
  return process.env.NEXT_PUBLIC_ADMIN_APP_URL || 'http://localhost:3001';
}

export function getShopAppUrl(): string {
  return process.env.NEXT_PUBLIC_SHOP_APP_URL || 'http://localhost:3002';
}

