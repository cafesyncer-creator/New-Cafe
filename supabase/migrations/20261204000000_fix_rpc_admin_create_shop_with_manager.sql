-- ==============================================================================
-- CafeSync - Migration 20261204000000
-- Fix rpc_admin_create_shop_with_manager:
--   1. Remove non-existent `is_active` column from INSERT INTO public.shops
--      (public.shops uses `status` ('active'/'inactive'), not `is_active`).
--   2. Return complete `shop` fields (brand_id, address, phone, created_at) and
--      `credentials` / `manager` payloads expected by apps/admin.
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.rpc_admin_create_shop_with_manager(
    p_name text,
    p_code text,
    p_manager_name text,
    p_username text,
    p_password text,
    p_address text default null,
    p_phone text default null,
    p_manager_phone text default null,
    p_brand_id uuid default null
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
    v_target_brand_id uuid;
    v_brand_slug text;
    v_clean_username text;
    v_clean_code text;
    v_synthetic_email text;
    v_new_shop_id uuid;
    v_new_user_id uuid;
    v_encrypted_pw text;
    v_shop_created_at timestamptz;
BEGIN
    SELECT role, brand_id INTO v_caller_role, v_caller_brand_id
    FROM public.profiles
    WHERE id = v_caller_id;

    IF v_caller_role IS NULL OR v_caller_role NOT IN ('admin', 'brand_admin', 'master', 'platform_admin') THEN
        RETURN jsonb_build_object('success', false, 'error', 'Unauthorized: Admin credentials required.');
    END IF;

    IF v_caller_role IN ('master', 'platform_admin') THEN
        v_target_brand_id := COALESCE(p_brand_id, v_caller_brand_id);
    ELSE
        v_target_brand_id := v_caller_brand_id;
    END IF;

    IF v_target_brand_id IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'Brand ID is required.');
    END IF;

    SELECT slug INTO v_brand_slug
    FROM public.brands
    WHERE id = v_target_brand_id;

    IF v_brand_slug IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'Brand not found.');
    END IF;

    v_clean_code := upper(trim(p_code));
    v_clean_username := lower(trim(p_username));

    IF p_name IS NULL OR trim(p_name) = '' OR v_clean_code = '' THEN
        RETURN jsonb_build_object('success', false, 'error', 'Shop name and code are required.');
    END IF;

    IF p_manager_name IS NULL OR trim(p_manager_name) = '' THEN
        RETURN jsonb_build_object('success', false, 'error', 'Manager name is required.');
    END IF;

    IF v_clean_username = '' OR length(v_clean_username) < 2 THEN
        RETURN jsonb_build_object('success', false, 'error', 'Username must be at least 2 characters long.');
    END IF;

    IF length(p_password) < 8 THEN
        RETURN jsonb_build_object('success', false, 'error', 'Password must be at least 8 characters long.');
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.shops
        WHERE brand_id = v_target_brand_id AND code = v_clean_code
    ) THEN
        RETURN jsonb_build_object('success', false, 'error', format('Shop code "%s" is already in use for this brand.', v_clean_code));
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.profiles
        WHERE brand_id = v_target_brand_id AND lower(username) = v_clean_username
    ) THEN
        RETURN jsonb_build_object('success', false, 'error', format('Username "%s" is already taken in this brand.', v_clean_username));
    END IF;

    v_synthetic_email := format('%s@%s.cafesync.app', v_clean_username, v_brand_slug);

    INSERT INTO public.shops (
        brand_id, name, code, address, phone, status, created_at, updated_at
    ) VALUES (
        v_target_brand_id, trim(p_name), v_clean_code, nullif(trim(p_address), ''), nullif(trim(p_phone), ''), 'active', now(), now()
    ) RETURNING id, created_at INTO v_new_shop_id, v_shop_created_at;

    SELECT id INTO v_new_user_id
    FROM auth.users
    WHERE email = v_synthetic_email;

    v_encrypted_pw := crypt(p_password, gen_salt('bf'));

    IF v_new_user_id IS NULL THEN
        v_new_user_id := gen_random_uuid();
        INSERT INTO auth.users (
            instance_id, id, aud, role, email, encrypted_password,
            email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
            created_at, updated_at,
            confirmation_token, recovery_token, email_change, email_change_token_new,
            email_change_token_current, phone_change, phone_change_token, reauthentication_token,
            phone, is_sso_user, is_anonymous, email_change_confirm_status
        ) VALUES (
            '00000000-0000-0000-0000-000000000000',
            v_new_user_id,
            'authenticated',
            'authenticated',
            v_synthetic_email,
            v_encrypted_pw,
            now(),
            jsonb_build_object('provider', 'email', 'providers', array['email']),
            jsonb_build_object('full_name', trim(p_manager_name), 'username', v_clean_username),
            now(),
            now(),
            '', '', '', '',
            '', '', '', '',
            nullif(trim(p_manager_phone), ''), false, false, 0
        );
    ELSE
        UPDATE auth.users
        SET encrypted_password = v_encrypted_pw,
            raw_user_meta_data = jsonb_build_object('full_name', trim(p_manager_name), 'username', v_clean_username),
            confirmation_token = COALESCE(confirmation_token, ''),
            recovery_token = COALESCE(recovery_token, ''),
            email_change = COALESCE(email_change, ''),
            email_change_token_new = COALESCE(email_change_token_new, ''),
            email_change_token_current = COALESCE(email_change_token_current, ''),
            phone_change = COALESCE(phone_change, ''),
            phone_change_token = COALESCE(phone_change_token, ''),
            reauthentication_token = COALESCE(reauthentication_token, ''),
            phone = COALESCE(nullif(trim(p_manager_phone), ''), phone),
            email_confirmed_at = COALESCE(email_confirmed_at, now()),
            email_change_confirm_status = COALESCE(email_change_confirm_status, 0),
            is_sso_user = COALESCE(is_sso_user, false),
            is_anonymous = COALESCE(is_anonymous, false),
            aud = 'authenticated',
            role = 'authenticated',
            updated_at = now()
        WHERE id = v_new_user_id;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM auth.identities WHERE user_id = v_new_user_id AND provider = 'email') THEN
        BEGIN
            INSERT INTO auth.identities (
                id, provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at
            ) VALUES (
                v_new_user_id::text,
                v_new_user_id::text,
                v_new_user_id,
                jsonb_build_object('sub', v_new_user_id::text, 'email', v_synthetic_email),
                'email',
                now(),
                now(),
                now()
            );
        EXCEPTION WHEN OTHERS THEN
            BEGIN
                INSERT INTO auth.identities (
                    id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at
                ) VALUES (
                    v_new_user_id::text,
                    v_new_user_id,
                    jsonb_build_object('sub', v_new_user_id::text, 'email', v_synthetic_email),
                    'email',
                    now(),
                    now(),
                    now()
                );
            EXCEPTION WHEN OTHERS THEN
                NULL;
            END;
        END;
    END IF;

    INSERT INTO public.profiles (
        id, role, brand_id, shop_id, full_name, username, phone, is_active, must_change_password, updated_at
    ) VALUES (
        v_new_user_id, 'manager', v_target_brand_id, v_new_shop_id, trim(p_manager_name), v_clean_username, nullif(trim(p_manager_phone), ''), true, true, now()
    )
    ON CONFLICT (id) DO UPDATE SET
        role = 'manager',
        brand_id = v_target_brand_id,
        shop_id = v_new_shop_id,
        full_name = trim(p_manager_name),
        username = v_clean_username,
        phone = nullif(trim(p_manager_phone), ''),
        is_active = true,
        must_change_password = true,
        updated_at = now();

    RETURN jsonb_build_object(
        'success', true,
        'shop', jsonb_build_object(
            'id', v_new_shop_id,
            'brand_id', v_target_brand_id,
            'name', trim(p_name),
            'code', v_clean_code,
            'address', COALESCE(nullif(trim(p_address), ''), ''),
            'phone', COALESCE(nullif(trim(p_phone), ''), ''),
            'status', 'active',
            'created_at', v_shop_created_at
        ),
        'manager', jsonb_build_object(
            'id', v_new_user_id,
            'fullName', trim(p_manager_name),
            'username', v_clean_username,
            'phone', COALESCE(nullif(trim(p_manager_phone), ''), ''),
            'email', v_synthetic_email,
            'loginPath', format('/login/%s', v_brand_slug)
        ),
        'credentials', jsonb_build_object(
            'shopName', trim(p_name),
            'shopCode', v_clean_code,
            'managerName', trim(p_manager_name),
            'loginPath', format('/login/%s', v_brand_slug),
            'username', v_clean_username,
            'password', p_password
        )
    );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_admin_create_shop_with_manager FROM public;
GRANT EXECUTE ON FUNCTION public.rpc_admin_create_shop_with_manager TO authenticated, service_role;
