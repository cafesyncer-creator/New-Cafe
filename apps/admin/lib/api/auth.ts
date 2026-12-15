import { supabase } from '@/lib/supabase/client';
import { isSupabaseConfigured } from '@/lib/supabase/config';

export interface LoginResult {
  success: boolean;
  error?: string;
  mustChangePassword?: boolean;
}

export async function loginWithCredentials(
  identifierRaw: string,
  passwordRaw: string,
  expectedBrandId?: string
): Promise<LoginResult> {
  if (!isSupabaseConfigured()) {
    return {
      success: false,
      error: 'Supabase is not configured yet. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY in .env.local.',
    };
  }
  const identifier = identifierRaw.trim().toLowerCase();
  const password = passwordRaw;

  if (!identifier || !password) {
    return { success: false, error: 'Please enter both username/email and password.' };
  }

  // Live / LocalStorage Authentication via supabase client
  try {
    let loginEmail = identifier;

    // Resolve username to canonical email via safe RPC
    if (!identifier.includes('@')) {
      const { data: resolvedEmail, error: rpcErr } = await (supabase as any).rpc(
        'get_login_email_for_username',
        {
          p_username: identifier,
          p_brand_id: expectedBrandId || null,
        }
      );

      if (rpcErr || !resolvedEmail) {
        return { success: false, error: 'Invalid username or password.' };
      }

      loginEmail = resolvedEmail;
    }

    const { data, error } = await supabase.auth.signInWithPassword({
      email: loginEmail,
      password,
    });

    if (error || !data.user) {
      return {
        success: false,
        error: error?.message || 'Invalid login credentials. Please check your username/email and password.',
      };
    }

    // Verify profile exists and is admin/master
    const { data: profile, error: profErr } = await (supabase as any)
      .from('profiles')
      .select('role, is_active, must_change_password, brand_id')
      .eq('id', data.user.id)
      .maybeSingle();

    if (profErr || !profile) {
      await supabase.auth.signOut();
      return { success: false, error: 'Profile lookup failed. Contact your administrator.' };
    }

    if (!profile.is_active) {
      await supabase.auth.signOut();
      return { success: false, error: 'This account has been deactivated. Please contact your system administrator.' };
    }

    if (expectedBrandId && profile.brand_id !== expectedBrandId && !['master', 'platform_admin'].includes(profile.role)) {
      await supabase.auth.signOut();
      return { success: false, error: 'This account is not registered under this brand portal.' };
    }

    if (!['admin', 'brand_admin', 'master', 'platform_admin'].includes(profile.role)) {
      await supabase.auth.signOut();
      return {
        success: false,
        error: 'Access restricted: This portal is strictly for Brand Administrators. Shop Managers should sign in to the Shop Portal.',
      };
    }

    return {
      success: true,
      mustChangePassword: profile.must_change_password ?? false,
    };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Authentication failed.' };
  }
}

export async function completeFirstLoginPasswordChange(formData: {
  newPassword: string;
  confirmPassword: string;
}): Promise<{ success: boolean; error?: string }> {
  const { newPassword, confirmPassword } = formData;

  if (newPassword.length < 8) {
    return { success: false, error: 'Password must be at least 8 characters long.' };
  }

  if (newPassword !== confirmPassword) {
    return { success: false, error: 'Passwords do not match.' };
  }

  try {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.user) {
      return { success: false, error: 'Session expired. Please sign in again.' };
    }

    const { error: authErr } = await supabase.auth.updateUser({
      password: newPassword,
    });

    if (authErr) {
      return { success: false, error: authErr.message || 'Could not update password.' };
    }

    const { error: profErr } = await (supabase as any)
      .from('profiles')
      .update({
        must_change_password: false,
        updated_at: new Date().toISOString(),
      })
      .eq('id', session.user.id);

    if (profErr) {
      return { success: false, error: profErr.message || 'Could not clear password reset flag.' };
    }

    await (supabase as any).from('audit_log').insert({
      user_id: session.user.id,
      action: 'UPDATE',
      table_name: 'profiles',
      record_id: session.user.id,
      new_data: { must_change_password: false, reason: 'First-login password set' },
    });

    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Unexpected error changing password.' };
  }
}
