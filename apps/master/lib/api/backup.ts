import { supabase } from '@/lib/supabase/client';
import { RecreatedUserCredential, UserToRecreate } from '@/lib/backup/types';

export interface RecreateUsersResult {
  success: boolean;
  credentials?: RecreatedUserCredential[];
  error?: string;
  count?: number;
}

export async function recreateAuthUsersAction(
  usersToRecreate: UserToRecreate[]
): Promise<RecreateUsersResult> {
  if (!usersToRecreate || usersToRecreate.length === 0) {
    return { success: true, credentials: [], count: 0 };
  }

  try {
    // 1. Prefer Postgres atomic RPC (zero Edge Function dependency)
    const { data: rpcRes, error: rpcErr } = await (supabase as any).rpc(
      'rpc_master_recreate_auth_users',
      { p_users: usersToRecreate }
    );

    let result = rpcRes;
    if (rpcErr) {
      // Fallback to Edge Function if RPC hasn't been installed yet
      const { data: fnRes, error: fnErr } = await supabase.functions.invoke('recreate-users', {
        body: { users: usersToRecreate },
      });
      if (fnErr || !fnRes?.success) {
        return {
          success: false,
          error: fnRes?.error || fnErr?.message || rpcErr.message || 'Failed to recreate users',
        };
      }
      result = fnRes;
    }

    if (!result?.success) {
      return {
        success: false,
        error: result?.error || 'Failed to recreate users',
      };
    }

    const rawCreds = Array.isArray(result.credentials) ? result.credentials : [];
    const credentials: RecreatedUserCredential[] = rawCreds.map((c: any) => ({
      id: c.id,
      brand_id: c.brand_id,
      role: c.role,
      full_name: c.full_name,
      email: c.email,
      username: c.username,
      tempPassword: c.temporaryPassword || c.tempPassword,
    }));

    return {
      success: true,
      credentials,
      count: credentials.length,
    };
  } catch (err: any) {
    return {
      success: false,
      error: err.message || 'Exception while recreating users',
    };
  }
}

export async function deleteAuthUsersAction(
  userIds: string[]
): Promise<{ success: boolean; count?: number; error?: string }> {
  if (!userIds || userIds.length === 0) {
    return { success: true, count: 0 };
  }

  try {
    const { data: rpcRes, error: rpcErr } = await (supabase as any).rpc(
      'rpc_master_delete_auth_users',
      { p_user_ids: userIds }
    );

    if (!rpcErr && rpcRes?.success) {
      return { success: true, count: rpcRes.deletedCount ?? userIds.length };
    }

    const { data: result, error: fnErr } = await supabase.functions.invoke('delete-auth-users', {
      body: { userIds },
    });

    if (fnErr || !result?.success) {
      return {
        success: false,
        error: result?.error || fnErr?.message || rpcErr?.message || 'Failed to delete auth users',
      };
    }

    return { success: true, count: result.deletedCount ?? userIds.length };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

export async function deleteBrandStorageAssetsAction(
  brandSlug: string
): Promise<{ success: boolean; error?: string }> {
  if (!brandSlug) {
    return { success: true };
  }

  try {
    const { data: files } = await supabase.storage.from('brand-assets').list(brandSlug, { limit: 100 });
    if (files && files.length > 0) {
      const paths = files.map((f) => `${brandSlug}/${f.name}`);
      await supabase.storage.from('brand-assets').remove(paths);
    }
    return { success: true };
  } catch (err: any) {
    console.warn(`Could not delete storage files for ${brandSlug}:`, err);
    return { success: true }; // Non-fatal
  }
}

