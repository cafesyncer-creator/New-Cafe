import { createClient } from '@supabase/supabase-js';
import * as dotenv from 'dotenv';
dotenv.config();

const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

const supabaseAdmin = createClient(url, serviceKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const supabaseClient = createClient(url, anonKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

async function main() {
  const harrisId = 'b8da447d-0ef4-4b08-91f2-5d2afcceb152';

  // 1. Update Harris profile with username = 'harris' and must_change_password = false
  const { data: prof, error: profErr } = await supabaseAdmin
    .from('profiles')
    .update({
      username: 'harris',
      phone: '9840514786',
      must_change_password: false,
      is_active: true,
    })
    .eq('id', harrisId)
    .select()
    .single();

  console.log('Harris profile updated:', prof, profErr);

  // 2. Set password to AdminPassword123!
  const { data: userUp, error: userErr } = await supabaseAdmin.auth.admin.updateUserById(harrisId, {
    password: 'AdminPassword123!',
    email_confirm: true,
  });
  console.log('Harris password updated:', userUp?.user?.email, userErr);

  // 3. Test RPC get_login_email_for_username with 'harris'
  const { data: resolvedEmail, error: rpcErr } = await supabaseClient.rpc('get_login_email_for_username', {
    p_username: 'harris',
  });
  console.log('Username "harris" resolves to:', resolvedEmail, rpcErr);

  // 4. Test login with 'harris@cleanuplaundry.in' and 'AdminPassword123!'
  const { data: signEmail, error: signEmailErr } = await supabaseClient.auth.signInWithPassword({
    email: 'harris@cleanuplaundry.in',
    password: 'AdminPassword123!',
  });
  console.log('Login with email:', { id: signEmail?.user?.id, error: signEmailErr?.message });

  // 5. Test login flow starting with username 'harris'
  const { data: signUser, error: signUserErr } = await supabaseClient.auth.signInWithPassword({
    email: resolvedEmail,
    password: 'AdminPassword123!',
  });
  console.log('Login with resolved username:', { id: signUser?.user?.id, error: signUserErr?.message });
}

main().catch(console.error);
