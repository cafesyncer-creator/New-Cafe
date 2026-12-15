-- ==============================================================================
-- CafeSync / CafeLedger - Migration 20261215000000
-- Fix "Database error querying schema" during Brand Admin / Manager Login:
--   1. Clean all NULL GoTrue token/metadata fields on ALL auth.users rows
--   2. Normalize empty phone '' to NULL so unique phone constraint never fails
--   3. Rebuild missing or incomplete auth.identities rows using UUID id
--   4. Update rpc_master_create_brand_admin & rpc_admin_reset_manager_password
--      so future Brand Admins & resets always get GoTrue-valid tokens & identities
-- Safe & idempotent: can be re-run cleanly in Supabase SQL Editor.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. REPAIR ALL EXISTING auth.users ROWS (ZERO NULL GOTRUE COLUMNS)
-- ------------------------------------------------------------------------------
UPDATE auth.users
SET
  instance_id = COALESCE(instance_id, '00000000-0000-0000-0000-000000000000'),
  aud = COALESCE(NULLIF(aud, ''), 'authenticated'),
  role = COALESCE(NULLIF(role, ''), 'authenticated'),
  confirmation_token = COALESCE(confirmation_token, ''),
  recovery_token = COALESCE(recovery_token, ''),
  email_change = COALESCE(email_change, ''),
  email_change_token_new = COALESCE(email_change_token_new, ''),
  email_change_token_current = COALESCE(email_change_token_current, ''),
  phone_change = COALESCE(phone_change, ''),
  phone_change_token = COALESCE(phone_change_token, ''),
  reauthentication_token = COALESCE(reauthentication_token, ''),
  email_confirmed_at = COALESCE(email_confirmed_at, now()),
  email_change_confirm_status = COALESCE(email_change_confirm_status, 0),
  is_sso_user = COALESCE(is_sso_user, false),
  is_anonymous = COALESCE(is_anonymous, false),
  raw_app_meta_data = COALESCE(raw_app_meta_data, '{"provider":"email","providers":["email"]}'::jsonb),
  raw_user_meta_data = COALESCE(raw_user_meta_data, '{}'::jsonb),
  phone = NULLIF(trim(phone), ''),
  banned_until = NULL,
  deleted_at = NULL,
  updated_at = now()
WHERE
  instance_id IS NULL
  OR aud IS NULL OR aud = ''
  OR role IS NULL OR role = ''
  OR confirmation_token IS NULL
  OR recovery_token IS NULL
  OR email_change IS NULL
  OR email_change_token_new IS NULL
  OR email_change_token_current IS NULL
  OR phone_change IS NULL
  OR phone_change_token IS NULL
  OR reauthentication_token IS NULL
  OR email_confirmed_at IS NULL
  OR email_change_confirm_status IS NULL
  OR is_sso_user IS NULL
  OR is_anonymous IS NULL
  OR raw_app_meta_data IS NULL
  OR raw_user_meta_data IS NULL
  OR phone = '';

-- ------------------------------------------------------------------------------
-- 2. REPAIR MISSING OR INCOMPLETE auth.identities ROWS (UUID ID)
-- ------------------------------------------------------------------------------
DELETE FROM auth.identities
WHERE provider = 'email'
  AND (
    identity_data IS NULL
    OR NOT (identity_data ? 'sub')
    OR NOT (identity_data ? 'email')
  );

DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT u.id, lower(trim(u.email)) AS clean_email
    FROM auth.users u
    WHERE u.email IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM auth.identities i
        WHERE i.user_id = u.id AND i.provider = 'email'
      )
  LOOP
    INSERT INTO auth.identities (
      id, provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at
    ) VALUES (
      r.id,
      r.id::text,
      r.id,
      jsonb_build_object(
        'sub', r.id::text,
        'email', r.clean_email,
        'email_verified', true,
        'phone_verified', false
      ),
      'email',
      now(),
      now(),
      now()
    )
    ON CONFLICT DO NOTHING;
  END LOOP;
END;
$$;

-- ------------------------------------------------------------------------------
-- 3. FIX rpc_master_create_brand_admin (ZERO NULL TOKENS + UUID IDENTITY)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_master_create_brand_admin(
  p_brand_id uuid,
  p_name text,
  p_email text,
  p_phone text DEFAULT NULL,
  p_password text DEFAULT 'AdminPass123!'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions
AS $$
DECLARE
  v_caller_role text;
  v_user_id uuid;
  v_encrypted_pw text;
  v_clean_email text := lower(trim(p_email));
BEGIN
  SELECT role INTO v_caller_role
  FROM public.profiles
  WHERE id = auth.uid();

  IF v_caller_role NOT IN ('master', 'platform_admin') THEN
    RETURN jsonb_build_object('success', false, 'error', 'Unauthorized: Platform Master access required.');
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.brands WHERE id = p_brand_id) THEN
    RETURN jsonb_build_object('success', false, 'error', 'Target brand not found.');
  END IF;

  IF v_clean_email IS NULL OR v_clean_email = '' THEN
    RETURN jsonb_build_object('success', false, 'error', 'Administrator email is required.');
  END IF;

  SELECT id INTO v_user_id
  FROM auth.users
  WHERE lower(trim(email)) = v_clean_email
  LIMIT 1;

  v_encrypted_pw := crypt(p_password, gen_salt('bf'));

  IF v_user_id IS NULL THEN
    v_user_id := gen_random_uuid();
    INSERT INTO auth.users (
      instance_id, id, aud, role, email, encrypted_password,
      email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
      created_at, updated_at,
      confirmation_token, recovery_token, email_change, email_change_token_new,
      email_change_token_current, phone_change, phone_change_token, reauthentication_token,
      phone, is_sso_user, is_anonymous, email_change_confirm_status
    ) VALUES (
      '00000000-0000-0000-0000-000000000000',
      v_user_id,
      'authenticated',
      'authenticated',
      v_clean_email,
      v_encrypted_pw,
      now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('full_name', trim(p_name)),
      now(),
      now(),
      '', '', '', '',
      '', '', '', '',
      nullif(trim(p_phone), ''), false, false, 0
    );
  ELSE
    UPDATE auth.users
    SET
      instance_id = COALESCE(instance_id, '00000000-0000-0000-0000-000000000000'),
      email = v_clean_email,
      encrypted_password = v_encrypted_pw,
      raw_app_meta_data = COALESCE(raw_app_meta_data, '{"provider":"email","providers":["email"]}'::jsonb),
      raw_user_meta_data = jsonb_build_object('full_name', trim(p_name)),
      confirmation_token = COALESCE(confirmation_token, ''),
      recovery_token = COALESCE(recovery_token, ''),
      email_change = COALESCE(email_change, ''),
      email_change_token_new = COALESCE(email_change_token_new, ''),
      email_change_token_current = COALESCE(email_change_token_current, ''),
      phone_change = COALESCE(phone_change, ''),
      phone_change_token = COALESCE(phone_change_token, ''),
      reauthentication_token = COALESCE(reauthentication_token, ''),
      phone = COALESCE(nullif(trim(p_phone), ''), NULLIF(trim(phone), '')),
      email_confirmed_at = COALESCE(email_confirmed_at, now()),
      email_change_confirm_status = COALESCE(email_change_confirm_status, 0),
      is_sso_user = COALESCE(is_sso_user, false),
      is_anonymous = COALESCE(is_anonymous, false),
      aud = 'authenticated',
      role = 'authenticated',
      banned_until = NULL,
      deleted_at = NULL,
      updated_at = now()
    WHERE id = v_user_id;
  END IF;

  DELETE FROM auth.identities WHERE user_id = v_user_id AND provider = 'email';
  INSERT INTO auth.identities (
    id, provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at
  ) VALUES (
    v_user_id,
    v_user_id::text,
    v_user_id,
    jsonb_build_object(
      'sub', v_user_id::text,
      'email', v_clean_email,
      'email_verified', true,
      'phone_verified', false
    ),
    'email',
    now(),
    now(),
    now()
  );

  INSERT INTO public.profiles (
    id, role, brand_id, full_name, phone, is_active, must_change_password, updated_at
  ) VALUES (
    v_user_id, 'admin', p_brand_id, trim(p_name), nullif(trim(p_phone), ''), true, true, now()
  )
  ON CONFLICT (id) DO UPDATE SET
    role = 'admin',
    brand_id = p_brand_id,
    full_name = trim(p_name),
    phone = nullif(trim(p_phone), ''),
    is_active = true,
    must_change_password = true,
    updated_at = now();

  RETURN jsonb_build_object(
    'success', true,
    'user_id', v_user_id,
    'email', v_clean_email
  );
END;
$$;

-- ------------------------------------------------------------------------------
-- 4. ENSURE rpc_admin_reset_manager_password ALSO REBUILDS MISSING IDENTITY
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_admin_reset_manager_password(
  p_user_id uuid,
  p_password text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions
AS $$
DECLARE
  v_caller_id uuid := auth.uid();
  v_caller_role text;
  v_caller_brand_id uuid;
  v_target_profile record;
  v_brand_slug text;
  v_shop_name text := 'Assigned Shop';
  v_shop_code text := 'SHOP';
  v_encrypted_pw text;
  v_user_email text;
BEGIN
  SELECT role, brand_id INTO v_caller_role, v_caller_brand_id
  FROM public.profiles
  WHERE id = v_caller_id;

  IF v_caller_role IS NULL OR v_caller_role NOT IN ('admin', 'brand_admin', 'master', 'platform_admin') THEN
    RETURN jsonb_build_object('success', false, 'error', 'Unauthorized: Admin credentials required.');
  END IF;

  IF length(p_password) < 8 THEN
    RETURN jsonb_build_object('success', false, 'error', 'Password must be at least 8 characters long.');
  END IF;

  SELECT p.*, b.slug AS brand_slug INTO v_target_profile
  FROM public.profiles p
  LEFT JOIN public.brands b ON b.id = p.brand_id
  WHERE p.id = p_user_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Target user account not found.');
  END IF;

  IF v_caller_role NOT IN ('master', 'platform_admin') AND v_target_profile.brand_id != v_caller_brand_id THEN
    RETURN jsonb_build_object('success', false, 'error', 'Unauthorized: User belongs to another brand.');
  END IF;

  IF v_target_profile.shop_id IS NOT NULL THEN
    SELECT name, code INTO v_shop_name, v_shop_code
    FROM public.shops
    WHERE id = v_target_profile.shop_id;
  END IF;

  v_brand_slug := COALESCE(v_target_profile.brand_slug, 'brand');
  v_encrypted_pw := crypt(p_password, gen_salt('bf'));

  UPDATE auth.users
  SET
    instance_id = COALESCE(instance_id, '00000000-0000-0000-0000-000000000000'),
    aud = COALESCE(NULLIF(aud, ''), 'authenticated'),
    role = COALESCE(NULLIF(role, ''), 'authenticated'),
    encrypted_password = v_encrypted_pw,
    email_confirmed_at = COALESCE(email_confirmed_at, now()),
    confirmation_token = COALESCE(confirmation_token, ''),
    recovery_token = COALESCE(recovery_token, ''),
    email_change = COALESCE(email_change, ''),
    email_change_token_new = COALESCE(email_change_token_new, ''),
    email_change_token_current = COALESCE(email_change_token_current, ''),
    phone_change = COALESCE(phone_change, ''),
    phone_change_token = COALESCE(phone_change_token, ''),
    reauthentication_token = COALESCE(reauthentication_token, ''),
    email_change_confirm_status = COALESCE(email_change_confirm_status, 0),
    is_sso_user = COALESCE(is_sso_user, false),
    is_anonymous = COALESCE(is_anonymous, false),
    raw_app_meta_data = COALESCE(raw_app_meta_data, '{"provider":"email","providers":["email"]}'::jsonb),
    raw_user_meta_data = COALESCE(raw_user_meta_data, '{}'::jsonb),
    phone = NULLIF(trim(phone), ''),
    banned_until = NULL,
    deleted_at = NULL,
    updated_at = now()
  WHERE id = p_user_id
  RETURNING lower(trim(email)) INTO v_user_email;

  IF v_user_email IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM auth.identities WHERE user_id = p_user_id AND provider = 'email'
  ) THEN
    INSERT INTO auth.identities (
      id, provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at
    ) VALUES (
      p_user_id,
      p_user_id::text,
      p_user_id,
      jsonb_build_object(
        'sub', p_user_id::text,
        'email', v_user_email,
        'email_verified', true,
        'phone_verified', false
      ),
      'email',
      now(),
      now(),
      now()
    )
    ON CONFLICT DO NOTHING;
  END IF;

  UPDATE public.profiles
  SET must_change_password = true,
      manager_password = CASE WHEN role = 'manager' THEN p_password ELSE manager_password END,
      updated_at = now()
  WHERE id = p_user_id;

  RETURN jsonb_build_object(
    'success', true,
    'credentials', jsonb_build_object(
      'temporaryPassword', p_password,
      'password', p_password,
      'username', COALESCE(v_target_profile.username, ''),
      'fullName', COALESCE(v_target_profile.full_name, 'Shop Manager'),
      'shopName', v_shop_name,
      'shopCode', v_shop_code,
      'loginPath', format('/login/%s', v_brand_slug)
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_master_create_brand_admin(uuid, text, text, text, text) FROM public;
GRANT EXECUTE ON FUNCTION public.rpc_master_create_brand_admin(uuid, text, text, text, text) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.rpc_admin_reset_manager_password(uuid, text) FROM public;
GRANT EXECUTE ON FUNCTION public.rpc_admin_reset_manager_password(uuid, text) TO authenticated, service_role;

-- ------------------------------------------------------------------------------
-- 5. VERIFY ALL AUTH USERS HAVE IDENTITIES & PROFILES
-- ------------------------------------------------------------------------------
SELECT
  u.id,
  u.email,
  p.role,
  p.is_active,
  u.email_confirmed_at IS NOT NULL AS email_confirmed,
  EXISTS (SELECT 1 FROM auth.identities i WHERE i.user_id = u.id AND i.provider = 'email') AS has_identity,
  (u.confirmation_token IS NOT NULL AND u.recovery_token IS NOT NULL AND u.email_change IS NOT NULL) AS tokens_ok
FROM auth.users u
LEFT JOIN public.profiles p ON p.id = u.id
ORDER BY u.created_at DESC;
