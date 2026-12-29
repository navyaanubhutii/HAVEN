-- ============================================================================
-- HAVEN 3.0 — Stage 2 Migration 002
-- Atomic, Idempotent RPCs for Household Initialization, Receipt Batch Commit,
-- and Consent-Based Guest Data Migration.
-- ============================================================================

-- 1. Idempotent Household Initialization
CREATE OR REPLACE FUNCTION public.initialize_household(
    p_display_name TEXT DEFAULT NULL,
    p_household_name TEXT DEFAULT 'My Home',
    p_currency TEXT DEFAULT 'INR',
    p_timezone TEXT DEFAULT 'Asia/Kolkata'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_user_id UUID := auth.uid();
    v_household_id UUID;
    v_role TEXT;
    v_list_id UUID;
    v_clean_display TEXT;
    v_clean_household TEXT;
    v_clean_currency TEXT;
    v_profile RECORD;
    v_household RECORD;
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
    END IF;

    -- Prevent duplicate households on concurrent tabs / retries for the same user
    PERFORM pg_advisory_xact_lock(hashtext('haven_init_' || v_user_id::text));

    v_clean_display := NULLIF(trim(COALESCE(p_display_name, '')), '');
    v_clean_household := COALESCE(NULLIF(trim(COALESCE(p_household_name, '')), ''), 'My Home');
    v_clean_currency := CASE WHEN p_currency IN ('INR', 'USD', 'EUR', 'GBP') THEN p_currency ELSE 'INR' END;

    -- Ensure profile exists
    INSERT INTO public.profiles (id, display_name)
    VALUES (v_user_id, COALESCE(v_clean_display, 'Household Member'))
    ON CONFLICT (id) DO UPDATE
        SET display_name = COALESCE(NULLIF(public.profiles.display_name, ''), EXCLUDED.display_name);

    -- Ensure user preferences exist
    INSERT INTO public.user_preferences (user_id)
    VALUES (v_user_id)
    ON CONFLICT (user_id) DO NOTHING;

    -- Check existing active membership
    SELECT m.household_id, m.role
    INTO v_household_id, v_role
    FROM public.household_memberships m
    WHERE m.user_id = v_user_id
      AND m.status = 'active'
    ORDER BY m.joined_at ASC
    LIMIT 1;

    IF v_household_id IS NULL THEN
        INSERT INTO public.households (name, owner_id, timezone, preferred_currency)
        VALUES (v_clean_household, v_user_id, COALESCE(NULLIF(trim(p_timezone), ''), 'Asia/Kolkata'), v_clean_currency)
        RETURNING id INTO v_household_id;

        INSERT INTO public.household_memberships (household_id, user_id, role, status)
        VALUES (v_household_id, v_user_id, 'owner', 'active');

        v_role := 'owner';
    END IF;

    -- Keep legacy profiles.household_id synchronized for compatibility
    UPDATE public.profiles
    SET household_id = v_household_id
    WHERE id = v_user_id AND (household_id IS DISTINCT FROM v_household_id);

    -- Ensure default active shopping list exists
    SELECT sl.id INTO v_list_id
    FROM public.shopping_lists sl
    WHERE sl.household_id = v_household_id AND sl.status = 'active'
    ORDER BY sl.created_at ASC
    LIMIT 1;

    IF v_list_id IS NULL THEN
        INSERT INTO public.shopping_lists (household_id, name, status)
        VALUES (v_household_id, 'Household Shopping List', 'active')
        RETURNING id INTO v_list_id;
    END IF;

    SELECT * INTO v_profile FROM public.profiles WHERE id = v_user_id;
    SELECT * INTO v_household FROM public.households WHERE id = v_household_id;

    RETURN jsonb_build_object(
        'profile', jsonb_build_object(
            'id', v_profile.id,
            'display_name', v_profile.display_name,
            'language', v_profile.language,
            'dietary_prefs', v_profile.dietary_prefs
        ),
        'household', jsonb_build_object(
            'id', v_household.id,
            'name', v_household.name,
            'timezone', v_household.timezone,
            'preferred_currency', v_household.preferred_currency
        ),
        'role', v_role,
        'default_shopping_list_id', v_list_id
    );
END;
$$;

REVOKE ALL ON FUNCTION public.initialize_household(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.initialize_household(TEXT, TEXT, TEXT, TEXT) TO authenticated;

-- 2. Atomic, Idempotent Inventory Batch Commit (used by HAVEN Vision confirmation)
CREATE OR REPLACE FUNCTION public.commit_inventory_operations(
    p_household_id UUID,
    p_client_request_id TEXT,
    p_operations JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_user_id UUID := auth.uid();
    v_op JSONB;
    v_action TEXT;
    v_item JSONB;
    v_target_id UUID;
    v_idx INT := 0;
    v_added INT := 0;
    v_combined INT := 0;
    v_skipped INT := 0;
    v_existing RECORD;
    v_req_key TEXT;
BEGIN
    IF v_user_id IS NULL OR NOT public.is_household_member(p_household_id) THEN
        RAISE EXCEPTION 'Unauthorized household access' USING ERRCODE = '42501';
    END IF;

    -- Idempotency check: if any row already recorded this p_client_request_id prefix, return immediately
    IF NULLIF(trim(COALESCE(p_client_request_id, '')), '') IS NOT NULL THEN
        IF EXISTS (
            SELECT 1 FROM public.inventory_items
            WHERE household_id = p_household_id
              AND client_request_id LIKE p_client_request_id || ':%'
        ) THEN
            RETURN jsonb_build_object(
                'already_committed', true,
                'added_count', 0,
                'combined_count', 0,
                'skipped_count', 0
            );
        END IF;
    END IF;

    FOR v_op IN SELECT * FROM jsonb_array_elements(COALESCE(p_operations, '[]'::jsonb))
    LOOP
        v_idx := v_idx + 1;
        v_action := COALESCE(v_op->>'action', 'add_separate');
        v_item := v_op->'item';

        IF v_action = 'skip' THEN
            v_skipped := v_skipped + 1;
            CONTINUE;
        END IF;

        IF v_action = 'combine' AND NULLIF(v_op->>'target_item_id', '') IS NOT NULL THEN
            v_target_id := (v_op->>'target_item_id')::UUID;
            SELECT * INTO v_existing
            FROM public.inventory_items
            WHERE id = v_target_id AND household_id = p_household_id
            FOR UPDATE;

            IF FOUND THEN
                UPDATE public.inventory_items
                SET quantity = GREATEST(0, COALESCE((v_op->>'combined_quantity')::NUMERIC(12,3), v_existing.quantity + COALESCE((v_item->>'quantity')::NUMERIC(12,3), 1))),
                    unit = COALESCE(NULLIF(v_op->>'combined_unit', ''), v_existing.unit),
                    expiry_date = COALESCE(NULLIF(v_op->>'kept_expiry_date', '')::DATE, v_existing.expiry_date),
                    expiry_source = COALESCE(NULLIF(v_op->>'kept_expiry_source', ''), v_existing.expiry_source),
                    total_price = CASE
                        WHEN v_existing.total_price IS NOT NULL OR NULLIF(v_item->>'total_price', '') IS NOT NULL
                        THEN COALESCE(v_existing.total_price, 0) + COALESCE((v_item->>'total_price')::NUMERIC(12,2), 0)
                        ELSE NULL
                    END,
                    version = v_existing.version + 1
                WHERE id = v_existing.id;

                v_combined := v_combined + 1;
                CONTINUE;
            END IF;
        END IF;

        v_req_key := CASE
            WHEN NULLIF(trim(COALESCE(p_client_request_id, '')), '') IS NOT NULL
            THEN p_client_request_id || ':' || v_idx::text
            ELSE NULL
        END;

        INSERT INTO public.inventory_items (
            household_id,
            name,
            normalized_name,
            category,
            quantity,
            unit,
            storage_location,
            purchase_date,
            expiry_date,
            expiry_source,
            unit_price,
            total_price,
            currency,
            source_type,
            created_by,
            client_request_id
        ) VALUES (
            p_household_id,
            left(trim(COALESCE(v_item->>'name', 'Grocery Item')), 255),
            NULLIF(trim(COALESCE(v_item->>'normalized_name', '')), ''),
            COALESCE(NULLIF(v_item->>'category', ''), 'Other'),
            GREATEST(0, COALESCE((v_item->>'quantity')::NUMERIC(12,3), 1)),
            COALESCE(NULLIF(v_item->>'unit', ''), 'pcs'),
            CASE WHEN v_item->>'storage_location' IN ('Fridge', 'Freezer', 'Pantry', 'Cabinet')
                 THEN v_item->>'storage_location' ELSE 'Pantry' END,
            COALESCE(NULLIF(v_item->>'purchase_date', '')::DATE, CURRENT_DATE),
            NULLIF(v_item->>'expiry_date', '')::DATE,
            CASE WHEN v_item->>'expiry_source' IN ('manufacturer_verified', 'user_entered', 'estimated', 'unknown')
                 THEN v_item->>'expiry_source' ELSE 'estimated' END,
            NULLIF(v_item->>'unit_price', '')::NUMERIC(12,2),
            NULLIF(v_item->>'total_price', '')::NUMERIC(12,2),
            CASE WHEN v_item->>'currency' IN ('INR', 'USD', 'EUR', 'GBP') THEN v_item->>'currency' ELSE 'INR' END,
            CASE WHEN v_item->>'source_type' IN ('manual', 'receipt_ocr', 'receipt_text', 'receipt_csv', 'shopping_list', 'guest_migration')
                 THEN v_item->>'source_type' ELSE 'receipt_ocr' END,
            v_user_id,
            v_req_key
        );

        v_added := v_added + 1;
    END LOOP;

    RETURN jsonb_build_object(
        'already_committed', false,
        'added_count', v_added,
        'combined_count', v_combined,
        'skipped_count', v_skipped
    );
END;
$$;

REVOKE ALL ON FUNCTION public.commit_inventory_operations(UUID, TEXT, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.commit_inventory_operations(UUID, TEXT, JSONB) TO authenticated;

-- 3. Idempotent, Transactional Consent-Based Guest Data Migration
CREATE OR REPLACE FUNCTION public.migrate_guest_data(
    p_household_id UUID,
    p_migration_key TEXT,
    p_inventory JSONB,
    p_shopping JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_user_id UUID := auth.uid();
    v_existing RECORD;
    v_item JSONB;
    v_list_id UUID;
    v_inv_count INT := 0;
    v_shop_count INT := 0;
    v_idx INT := 0;
BEGIN
    IF v_user_id IS NULL OR NOT public.is_household_member(p_household_id) THEN
        RAISE EXCEPTION 'Unauthorized household access' USING ERRCODE = '42501';
    END IF;

    IF NULLIF(trim(COALESCE(p_migration_key, '')), '') IS NULL THEN
        RAISE EXCEPTION 'Migration key is required';
    END IF;

    SELECT * INTO v_existing
    FROM public.migration_records
    WHERE user_id = v_user_id
      AND household_id = p_household_id
      AND migration_key = p_migration_key
      AND status = 'completed';

    IF FOUND THEN
        RETURN jsonb_build_object(
            'already_migrated', true,
            'inventory_count', v_existing.inventory_count,
            'shopping_count', v_existing.shopping_count
        );
    END IF;

    -- Insert guest inventory batches
    FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(p_inventory, '[]'::jsonb))
    LOOP
        v_idx := v_idx + 1;
        INSERT INTO public.inventory_items (
            household_id, name, normalized_name, category, quantity, unit,
            storage_location, purchase_date, expiry_date, expiry_source,
            unit_price, total_price, currency, source_type, created_by, client_request_id
        ) VALUES (
            p_household_id,
            left(trim(COALESCE(v_item->>'name', 'Imported Item')), 255),
            NULLIF(trim(COALESCE(v_item->>'normalized_name', '')), ''),
            COALESCE(NULLIF(v_item->>'category', ''), 'Other'),
            GREATEST(0, COALESCE((v_item->>'quantity')::NUMERIC(12,3), 1)),
            COALESCE(NULLIF(v_item->>'unit', ''), 'pcs'),
            CASE WHEN v_item->>'storage_location' IN ('Fridge', 'Freezer', 'Pantry', 'Cabinet')
                 THEN v_item->>'storage_location' ELSE 'Pantry' END,
            COALESCE(NULLIF(v_item->>'purchase_date', '')::DATE, CURRENT_DATE),
            NULLIF(v_item->>'expiry_date', '')::DATE,
            CASE WHEN v_item->>'expiry_source' IN ('manufacturer_verified', 'user_entered', 'estimated', 'unknown')
                 THEN v_item->>'expiry_source' ELSE 'estimated' END,
            NULLIF(v_item->>'unit_price', '')::NUMERIC(12,2),
            NULLIF(v_item->>'total_price', '')::NUMERIC(12,2),
            CASE WHEN v_item->>'currency' IN ('INR', 'USD', 'EUR', 'GBP') THEN v_item->>'currency' ELSE 'INR' END,
            'guest_migration',
            v_user_id,
            'mig:' || p_migration_key || ':' || v_idx::text
        )
        ON CONFLICT DO NOTHING;

        v_inv_count := v_inv_count + 1;
    END LOOP;

    -- Ensure active shopping list exists
    SELECT id INTO v_list_id
    FROM public.shopping_lists
    WHERE household_id = p_household_id AND status = 'active'
    ORDER BY created_at ASC
    LIMIT 1;

    IF v_list_id IS NULL THEN
        INSERT INTO public.shopping_lists (household_id, name, status)
        VALUES (p_household_id, 'Household Shopping List', 'active')
        RETURNING id INTO v_list_id;
    END IF;

    -- Insert guest shopping items
    FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(p_shopping, '[]'::jsonb))
    LOOP
        INSERT INTO public.shopping_list_items (
            shopping_list_id, household_id, name, category, quantity, unit,
            is_completed, is_ai_suggested, reason, created_by
        ) VALUES (
            v_list_id,
            p_household_id,
            left(trim(COALESCE(v_item->>'name', 'Shopping Item')), 255),
            COALESCE(NULLIF(v_item->>'category', ''), 'Other'),
            GREATEST(0.01, COALESCE((v_item->>'quantity')::NUMERIC(12,3), 1)),
            COALESCE(NULLIF(v_item->>'unit', ''), 'pcs'),
            COALESCE((v_item->>'is_completed')::BOOLEAN, FALSE),
            COALESCE((v_item->>'is_ai_suggested')::BOOLEAN, FALSE),
            NULLIF(v_item->>'reason', ''),
            v_user_id
        );
        v_shop_count := v_shop_count + 1;
    END LOOP;

    INSERT INTO public.migration_records (
        household_id, user_id, migration_key, inventory_count, shopping_count, status
    ) VALUES (
        p_household_id, v_user_id, p_migration_key, v_inv_count, v_shop_count, 'completed'
    );

    RETURN jsonb_build_object(
        'already_migrated', false,
        'inventory_count', v_inv_count,
        'shopping_count', v_shop_count
    );
END;
$$;

REVOKE ALL ON FUNCTION public.migrate_guest_data(UUID, TEXT, JSONB, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.migrate_guest_data(UUID, TEXT, JSONB, JSONB) TO authenticated;
