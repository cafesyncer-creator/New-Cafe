-- ==============================================================================
-- CafeSync / CafeLedger - Migration 20261213000000
-- Real-Time Cross-Panel Production Sync, Audit Log Column Parity,
-- Backup/Removal Auth RPCs (Zero Edge Function Dependency), and Grants/Indexes.
-- Safe & idempotent: can be re-run cleanly in Supabase SQL Editor.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. AUDIT_LOG PARITY COLUMNS (created_at, brand_id, shop_id) & AUTO-SYNC
-- ------------------------------------------------------------------------------
ALTER TABLE public.audit_log
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS brand_id uuid REFERENCES public.brands(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS shop_id uuid REFERENCES public.shops(id) ON DELETE SET NULL;

-- Backfill created_at from legacy `at` column
UPDATE public.audit_log
SET created_at = at
WHERE created_at IS DISTINCT FROM at AND at IS NOT NULL;

-- Backfill brand_id & shop_id from actor profiles / shops / payloads where missing
UPDATE public.audit_log a
SET
  brand_id = COALESCE(
    a.brand_id,
    CASE WHEN a.table_name IN ('brands', 'brand_settings') THEN a.record_id ELSE NULL END,
    CASE WHEN a.new_data ? 'brand_id' AND (a.new_data->>'brand_id') ~* '^[0-9a-f-]{36}$'
         THEN (a.new_data->>'brand_id')::uuid ELSE NULL END,
    (SELECT p.brand_id FROM public.profiles p WHERE p.id = a.user_id LIMIT 1)
  ),
  shop_id = COALESCE(
    a.shop_id,
    CASE WHEN a.table_name = 'shops' THEN a.record_id ELSE NULL END,
    CASE WHEN a.new_data ? 'shop_id' AND (a.new_data->>'shop_id') ~* '^[0-9a-f-]{36}$'
         THEN (a.new_data->>'shop_id')::uuid ELSE NULL END,
    (SELECT p.shop_id FROM public.profiles p WHERE p.id = a.user_id LIMIT 1)
  )
WHERE a.brand_id IS NULL OR a.shop_id IS NULL;

CREATE OR REPLACE FUNCTION public.trg_audit_log_sync_cols()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_prof_brand uuid;
  v_prof_shop uuid;
BEGIN
  IF NEW.at IS NULL AND NEW.created_at IS NOT NULL THEN
    NEW.at := NEW.created_at;
  ELSIF NEW.created_at IS NULL AND NEW.at IS NOT NULL THEN
    NEW.created_at := NEW.at;
  ELSE
    NEW.at := COALESCE(NEW.at, now());
    NEW.created_at := NEW.at;
  END IF;

  IF NEW.user_id IS NOT NULL AND (NEW.brand_id IS NULL OR NEW.shop_id IS NULL) THEN
    SELECT brand_id, shop_id INTO v_prof_brand, v_prof_shop
    FROM public.profiles
    WHERE id = NEW.user_id;
  END IF;

  IF NEW.brand_id IS NULL THEN
    IF NEW.table_name IN ('brands', 'brand_settings') THEN
      NEW.brand_id := NEW.record_id;
    ELSIF NEW.new_data IS NOT NULL AND (NEW.new_data ? 'brand_id') AND (NEW.new_data->>'brand_id') ~* '^[0-9a-f-]{36}$' THEN
      NEW.brand_id := (NEW.new_data->>'brand_id')::uuid;
    ELSE
      NEW.brand_id := v_prof_brand;
    END IF;
  END IF;

  IF NEW.shop_id IS NULL THEN
    IF NEW.table_name = 'shops' THEN
      NEW.shop_id := NEW.record_id;
    ELSIF NEW.new_data IS NOT NULL AND (NEW.new_data ? 'shop_id') AND (NEW.new_data->>'shop_id') ~* '^[0-9a-f-]{36}$' THEN
      NEW.shop_id := (NEW.new_data->>'shop_id')::uuid;
    ELSE
      NEW.shop_id := v_prof_shop;
    END IF;
  END IF;

  -- On DELETE triggers, the parent brand/shop row may already be removed; avoid FK violation on audit_log
  IF NEW.brand_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.brands WHERE id = NEW.brand_id) THEN
    NEW.brand_id := NULL;
  END IF;

  IF NEW.shop_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.shops WHERE id = NEW.shop_id) THEN
    NEW.shop_id := NULL;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_log_sync_cols ON public.audit_log;
CREATE TRIGGER trg_audit_log_sync_cols
  BEFORE INSERT ON public.audit_log
  FOR EACH ROW EXECUTE FUNCTION public.trg_audit_log_sync_cols();

CREATE INDEX IF NOT EXISTS idx_audit_log_created_at_desc ON public.audit_log (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_log_brand_created ON public.audit_log (brand_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_log_shop_created ON public.audit_log (shop_id, created_at DESC);

-- ------------------------------------------------------------------------------
-- 2. ENABLE SUPABASE REALTIME ACROSS ALL PANEL TABLES (INSTANT SYNC)
--    Using REPLICA IDENTITY FULL ensures filtered UPDATE/DELETE events fire cleanly
--    across Master (:3000), Brand Admin (:3001), and Shop Manager (:3002).
-- ------------------------------------------------------------------------------
DO $$
DECLARE
  v_tables text[] := ARRAY[
    'brands',
    'brand_settings',
    'shops',
    'profiles',
    'items',
    'payment_modes',
    'employees',
    'transactions',
    'month_openings',
    'daily_summary',
    'salary_records',
    'assets',
    'asset_service_logs',
    'item_requests',
    'audit_log',
    'backup_log',
    'removal_log',
    'import_batches'
  ];
  t text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH t IN ARRAY v_tables LOOP
      IF to_regclass('public.' || t) IS NOT NULL THEN
        EXECUTE format('ALTER TABLE public.%I REPLICA IDENTITY FULL', t);
        IF NOT EXISTS (
          SELECT 1
          FROM pg_publication_tables
          WHERE pubname = 'supabase_realtime'
            AND schemaname = 'public'
            AND tablename = t
        ) THEN
          EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
        END IF;
      END IF;
    END LOOP;
  END IF;
END;
$$;

-- ------------------------------------------------------------------------------
-- 3. PURE-SQL MASTER AUTH RECREATION & DELETION RPCs (NO EDGE FUNCTION NEEDED)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_master_delete_auth_users(
  p_user_ids uuid[]
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions
AS $$
DECLARE
  v_caller_role text;
  v_deleted integer := 0;
BEGIN
  SELECT role INTO v_caller_role FROM public.profiles WHERE id = auth.uid();
  IF v_caller_role NOT IN ('master', 'platform_admin') THEN
    RETURN jsonb_build_object('success', false, 'error', 'Unauthorized: Platform Master access required.');
  END IF;

  IF p_user_ids IS NULL OR array_length(p_user_ids, 1) IS NULL THEN
    RETURN jsonb_build_object('success', true, 'deletedCount', 0);
  END IF;

  DELETE FROM auth.identities WHERE user_id = ANY(p_user_ids);
  DELETE FROM auth.users WHERE id = ANY(p_user_ids) AND id <> auth.uid();
  GET DIAGNOSTICS v_deleted = ROW_COUNT;

  RETURN jsonb_build_object('success', true, 'deletedCount', v_deleted);
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_master_delete_auth_users(uuid[]) FROM public;
GRANT EXECUTE ON FUNCTION public.rpc_master_delete_auth_users(uuid[]) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.rpc_master_recreate_auth_users(
  p_users jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions
AS $$
DECLARE
  v_caller_role text;
  v_elem jsonb;
  v_uid uuid;
  v_email text;
  v_username text;
  v_full_name text;
  v_role text;
  v_brand_id uuid;
  v_shop_id uuid;
  v_phone text;
  v_temp_pw text;
  v_encrypted_pw text;
  v_creds jsonb := '[]'::jsonb;
  v_brand_slug text;
BEGIN
  SELECT role INTO v_caller_role FROM public.profiles WHERE id = auth.uid();
  IF v_caller_role NOT IN ('master', 'platform_admin') THEN
    RETURN jsonb_build_object('success', false, 'error', 'Unauthorized: Platform Master access required.');
  END IF;

  IF p_users IS NULL OR jsonb_typeof(p_users) <> 'array' THEN
    RETURN jsonb_build_object('success', true, 'credentials', '[]'::jsonb);
  END IF;

  FOR v_elem IN SELECT * FROM jsonb_array_elements(p_users)
  LOOP
    v_uid := NULLIF(trim(COALESCE(v_elem->>'id', '')), '')::uuid;
    v_brand_id := NULLIF(trim(COALESCE(v_elem->>'brand_id', '')), '')::uuid;
    v_shop_id := NULLIF(trim(COALESCE(v_elem->>'shop_id', '')), '')::uuid;
    v_role := COALESCE(NULLIF(trim(v_elem->>'role'), ''), 'manager');
    v_full_name := COALESCE(NULLIF(trim(v_elem->>'full_name'), ''), 'Restored User');
    v_username := NULLIF(lower(trim(COALESCE(v_elem->>'username', ''))), '');
    v_phone := NULLIF(trim(COALESCE(v_elem->>'phone', '')), '');
    v_email := NULLIF(lower(trim(COALESCE(v_elem->>'email', ''))), '');

    IF v_email IS NULL AND v_brand_id IS NOT NULL THEN
      SELECT slug INTO v_brand_slug FROM public.brands WHERE id = v_brand_id;
      v_email := format(
        '%s@%s.cafesync.app',
        COALESCE(v_username, replace(substr(COALESCE(v_uid::text, gen_random_uuid()::text), 1, 8), '-', '')),
        COALESCE(v_brand_slug, 'brand')
      );
    END IF;

    IF v_uid IS NULL THEN
      v_uid := gen_random_uuid();
    END IF;

    v_temp_pw := 'Cafe!' || substr(md5(random()::text || clock_timestamp()::text), 1, 6);
    v_encrypted_pw := crypt(v_temp_pw, gen_salt('bf'));

    IF EXISTS (SELECT 1 FROM auth.users WHERE id = v_uid) THEN
      UPDATE auth.users
      SET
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
        updated_at = now()
      WHERE id = v_uid;
    ELSE
      INSERT INTO auth.users (
        instance_id, id, aud, role, email, encrypted_password,
        email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
        created_at, updated_at,
        confirmation_token, recovery_token, email_change, email_change_token_new,
        email_change_token_current, phone_change, phone_change_token, reauthentication_token,
        phone, is_sso_user, is_anonymous, email_change_confirm_status
      ) VALUES (
        '00000000-0000-0000-0000-000000000000',
        v_uid,
        'authenticated',
        'authenticated',
        v_email,
        v_encrypted_pw,
        now(),
        jsonb_build_object('provider', 'email', 'providers', ARRAY['email']),
        jsonb_build_object('full_name', v_full_name, 'username', v_username),
        now(),
        now(),
        '', '', '', '', '', '', '', '',
        v_phone, false, false, 0
      )
      ON CONFLICT (email) DO UPDATE SET
        encrypted_password = excluded.encrypted_password,
        updated_at = now()
      RETURNING id INTO v_uid;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM auth.identities WHERE user_id = v_uid AND provider = 'email') THEN
      INSERT INTO auth.identities (
        id, provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at
      ) VALUES (
        v_uid, v_uid::text, v_uid,
        jsonb_build_object('sub', v_uid::text, 'email', v_email),
        'email', now(), now(), now()
      ) ON CONFLICT DO NOTHING;
    END IF;

    INSERT INTO public.profiles (
      id, role, brand_id, shop_id, full_name, username, phone, is_active, must_change_password, updated_at
    ) VALUES (
      v_uid, v_role, v_brand_id, v_shop_id, v_full_name, v_username, v_phone, true, true, now()
    )
    ON CONFLICT (id) DO UPDATE SET
      role = excluded.role,
      brand_id = excluded.brand_id,
      shop_id = excluded.shop_id,
      full_name = excluded.full_name,
      username = COALESCE(excluded.username, public.profiles.username),
      phone = excluded.phone,
      is_active = true,
      must_change_password = true,
      updated_at = now();

    v_creds := v_creds || jsonb_build_array(jsonb_build_object(
      'id', v_uid,
      'brand_id', v_brand_id,
      'role', v_role,
      'full_name', v_full_name,
      'email', v_email,
      'username', v_username,
      'temporaryPassword', v_temp_pw
    ));
  END LOOP;

  RETURN jsonb_build_object('success', true, 'credentials', v_creds);
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_master_recreate_auth_users(jsonb) FROM public;
GRANT EXECUTE ON FUNCTION public.rpc_master_recreate_auth_users(jsonb) TO authenticated, service_role;

-- ------------------------------------------------------------------------------
-- 4. ENSURE GRANTS ON PUBLIC FUNCTIONS & SCHEMA FOR DATA API & REALTIME
-- ------------------------------------------------------------------------------
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_public_brand_theme(text, text) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_login_email_for_username(text, uuid) TO anon, authenticated, service_role;
