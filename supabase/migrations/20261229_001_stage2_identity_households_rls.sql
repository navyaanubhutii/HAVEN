-- ============================================================================
-- HAVEN 3.0 — Stage 2 Migration 001
-- Secure Identity, Household Memberships, Cloud Inventory & Shopping, and RLS
-- Incremental & idempotent migration over supabase/schema.sql
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- Shared updated_at trigger helper
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.updated_at = CURRENT_TIMESTAMP;
    RETURN NEW;
END;
$$;

-- ----------------------------------------------------------------------------
-- 1. PROFILES
-- ----------------------------------------------------------------------------
ALTER TABLE public.profiles
    ADD COLUMN IF NOT EXISTS avatar_url TEXT,
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP;

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at
    BEFORE UPDATE ON public.profiles
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 2. HOUSEHOLDS
-- ----------------------------------------------------------------------------
ALTER TABLE public.households
    ADD COLUMN IF NOT EXISTS owner_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS timezone VARCHAR(64) NOT NULL DEFAULT 'Asia/Kolkata',
    ADD COLUMN IF NOT EXISTS preferred_currency VARCHAR(8) NOT NULL DEFAULT 'INR',
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'chk_households_currency'
    ) THEN
        ALTER TABLE public.households
            ADD CONSTRAINT chk_households_currency
            CHECK (preferred_currency IN ('INR', 'USD', 'EUR', 'GBP'));
    END IF;
END $$;

DROP TRIGGER IF EXISTS trg_households_updated_at ON public.households;
CREATE TRIGGER trg_households_updated_at
    BEFORE UPDATE ON public.households
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 3. HOUSEHOLD MEMBERSHIPS (Authoritative household access control)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.household_memberships (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    household_id UUID NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    role VARCHAR(20) NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'member')),
    status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'left')),
    joined_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (household_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_memberships_user_active
    ON public.household_memberships (user_id, status);

CREATE INDEX IF NOT EXISTS idx_memberships_household_active
    ON public.household_memberships (household_id, status);

CREATE UNIQUE INDEX IF NOT EXISTS uq_one_active_owner_per_household
    ON public.household_memberships (household_id)
    WHERE role = 'owner' AND status = 'active';

-- Backfill memberships for any legacy profiles that already reference a household_id
INSERT INTO public.household_memberships (household_id, user_id, role, status)
SELECT p.household_id, p.id, 'owner', 'active'
FROM public.profiles p
WHERE p.household_id IS NOT NULL
  AND NOT EXISTS (
      SELECT 1 FROM public.household_memberships m
      WHERE m.household_id = p.household_id AND m.user_id = p.id
  )
ON CONFLICT (household_id, user_id) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 4. USER PREFERENCES
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_preferences (
    user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    theme VARCHAR(16) NOT NULL DEFAULT 'system' CHECK (theme IN ('light', 'dark', 'system')),
    default_storage_location VARCHAR(32) NOT NULL DEFAULT 'Pantry'
        CHECK (default_storage_location IN ('Fridge', 'Freezer', 'Pantry', 'Cabinet')),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

DROP TRIGGER IF EXISTS trg_user_preferences_updated_at ON public.user_preferences;
CREATE TRIGGER trg_user_preferences_updated_at
    BEFORE UPDATE ON public.user_preferences
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 5. INVENTORY BATCHES (Preserve Stage 1 model + provenance + monetary decimal)
-- ----------------------------------------------------------------------------
ALTER TABLE public.inventory_items
    ALTER COLUMN expiry_date DROP NOT NULL,
    ALTER COLUMN quantity TYPE NUMERIC(12, 3),
    ADD COLUMN IF NOT EXISTS normalized_name VARCHAR(255),
    ADD COLUMN IF NOT EXISTS expiry_source VARCHAR(32) NOT NULL DEFAULT 'estimated',
    ADD COLUMN IF NOT EXISTS unit_price NUMERIC(12, 2),
    ADD COLUMN IF NOT EXISTS total_price NUMERIC(12, 2),
    ADD COLUMN IF NOT EXISTS currency VARCHAR(8) DEFAULT 'INR',
    ADD COLUMN IF NOT EXISTS source_type VARCHAR(32) NOT NULL DEFAULT 'manual',
    ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS client_request_id VARCHAR(128),
    ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_inventory_qty_non_negative') THEN
        ALTER TABLE public.inventory_items
            ADD CONSTRAINT chk_inventory_qty_non_negative CHECK (quantity >= 0);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_inventory_expiry_source') THEN
        ALTER TABLE public.inventory_items
            ADD CONSTRAINT chk_inventory_expiry_source
            CHECK (expiry_source IN ('manufacturer_verified', 'user_entered', 'estimated', 'unknown'));
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_inventory_unit_price') THEN
        ALTER TABLE public.inventory_items
            ADD CONSTRAINT chk_inventory_unit_price CHECK (unit_price IS NULL OR unit_price >= 0);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_inventory_total_price') THEN
        ALTER TABLE public.inventory_items
            ADD CONSTRAINT chk_inventory_total_price CHECK (total_price IS NULL OR total_price >= 0);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_inventory_currency') THEN
        ALTER TABLE public.inventory_items
            ADD CONSTRAINT chk_inventory_currency CHECK (currency IS NULL OR currency IN ('INR', 'USD', 'EUR', 'GBP'));
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_inventory_source_type') THEN
        ALTER TABLE public.inventory_items
            ADD CONSTRAINT chk_inventory_source_type
            CHECK (source_type IN ('manual', 'receipt_ocr', 'receipt_text', 'receipt_csv', 'shopping_list', 'guest_migration'));
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_inventory_storage_location') THEN
        ALTER TABLE public.inventory_items
            ADD CONSTRAINT chk_inventory_storage_location
            CHECK (storage_location IN ('Fridge', 'Freezer', 'Pantry', 'Cabinet'));
    END IF;
END $$;

-- Note: computed freshness status is derived dynamically from expiry_date;
-- the legacy `status` column is retained only for schema backwards compatibility.
COMMENT ON COLUMN public.inventory_items.status IS
    'Deprecated for authoritative reads: derive freshness status dynamically from expiry_date.';

CREATE INDEX IF NOT EXISTS idx_inventory_household_expiry
    ON public.inventory_items (household_id, expiry_date);

CREATE INDEX IF NOT EXISTS idx_inventory_household_category
    ON public.inventory_items (household_id, category);

CREATE INDEX IF NOT EXISTS idx_inventory_household_norm_name
    ON public.inventory_items (household_id, normalized_name);

CREATE UNIQUE INDEX IF NOT EXISTS uq_inventory_client_request
    ON public.inventory_items (household_id, client_request_id)
    WHERE client_request_id IS NOT NULL;

DROP TRIGGER IF EXISTS trg_inventory_items_updated_at ON public.inventory_items;
CREATE TRIGGER trg_inventory_items_updated_at
    BEFORE UPDATE ON public.inventory_items
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 6. SHOPPING LISTS & SHOPPING LIST ITEMS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.shopping_lists (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    household_id UUID NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
    name VARCHAR(120) NOT NULL DEFAULT 'Household Shopping List',
    status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_shopping_lists_household_status
    ON public.shopping_lists (household_id, status);

DROP TRIGGER IF EXISTS trg_shopping_lists_updated_at ON public.shopping_lists;
CREATE TRIGGER trg_shopping_lists_updated_at
    BEFORE UPDATE ON public.shopping_lists
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.shopping_list_items (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    shopping_list_id UUID NOT NULL REFERENCES public.shopping_lists(id) ON DELETE CASCADE,
    household_id UUID NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
    name VARCHAR(255) NOT NULL CHECK (char_length(trim(name)) >= 1),
    category VARCHAR(100) NOT NULL DEFAULT 'Other',
    quantity NUMERIC(12, 3) NOT NULL DEFAULT 1.0 CHECK (quantity > 0),
    unit VARCHAR(50) NOT NULL DEFAULT 'pcs',
    is_completed BOOLEAN NOT NULL DEFAULT FALSE,
    estimated_price NUMERIC(12, 2) CHECK (estimated_price IS NULL OR estimated_price >= 0),
    currency VARCHAR(8) DEFAULT 'INR' CHECK (currency IS NULL OR currency IN ('INR', 'USD', 'EUR', 'GBP')),
    is_ai_suggested BOOLEAN NOT NULL DEFAULT FALSE,
    reason TEXT,
    created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_shopping_list_items_list
    ON public.shopping_list_items (shopping_list_id, is_completed);

CREATE INDEX IF NOT EXISTS idx_shopping_list_items_household
    ON public.shopping_list_items (household_id);

DROP TRIGGER IF EXISTS trg_shopping_list_items_updated_at ON public.shopping_list_items;
CREATE TRIGGER trg_shopping_list_items_updated_at
    BEFORE UPDATE ON public.shopping_list_items
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 7. GUEST-TO-ACCOUNT MIGRATION RECORDS (Idempotency & auditability)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.migration_records (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    household_id UUID NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    migration_key VARCHAR(128) NOT NULL,
    inventory_count INTEGER NOT NULL DEFAULT 0 CHECK (inventory_count >= 0),
    shopping_count INTEGER NOT NULL DEFAULT 0 CHECK (shopping_count >= 0),
    status VARCHAR(20) NOT NULL DEFAULT 'completed' CHECK (status IN ('completed', 'partial', 'failed')),
    migrated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (user_id, household_id, migration_key)
);

CREATE INDEX IF NOT EXISTS idx_migration_records_user
    ON public.migration_records (user_id, household_id);

-- ----------------------------------------------------------------------------
-- 8. SECURE NON-RECURSIVE RLS HELPERS & POLICIES
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_household_member(target_household_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.household_memberships m
        WHERE m.household_id = target_household_id
          AND m.user_id = auth.uid()
          AND m.status = 'active'
    );
$$;

CREATE OR REPLACE FUNCTION public.is_household_owner(target_household_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.household_memberships m
        WHERE m.household_id = target_household_id
          AND m.user_id = auth.uid()
          AND m.role = 'owner'
          AND m.status = 'active'
    );
$$;

CREATE OR REPLACE FUNCTION public.get_user_household_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
    SELECT m.household_id
    FROM public.household_memberships m
    WHERE m.user_id = auth.uid()
      AND m.status = 'active'
    ORDER BY m.joined_at ASC
    LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.is_household_member(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_household_owner(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_user_household_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_household_member(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_household_owner(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_user_household_id() TO authenticated;

-- Enable RLS on all private tables
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.households ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.household_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shopping_lists ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shopping_list_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.migration_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_scans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shopping_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.waste_history ENABLE ROW LEVEL SECURITY;

-- Drop legacy overly-broad policies so explicit per-operation policies apply cleanly
DROP POLICY IF EXISTS "Inventory household isolation" ON public.inventory_items;
DROP POLICY IF EXISTS "Shopping household isolation" ON public.shopping_items;
DROP POLICY IF EXISTS "Scans household isolation" ON public.purchase_scans;
DROP POLICY IF EXISTS "Waste history household isolation" ON public.waste_history;

-- PROFILES policies (strictly self-owned)
DROP POLICY IF EXISTS "profiles_select_own" ON public.profiles;
DROP POLICY IF EXISTS "profiles_insert_own" ON public.profiles;
DROP POLICY IF EXISTS "profiles_update_own" ON public.profiles;
CREATE POLICY "profiles_select_own" ON public.profiles
    FOR SELECT TO authenticated USING (id = auth.uid());
CREATE POLICY "profiles_insert_own" ON public.profiles
    FOR INSERT TO authenticated WITH CHECK (id = auth.uid());
CREATE POLICY "profiles_update_own" ON public.profiles
    FOR UPDATE TO authenticated USING (id = auth.uid()) WITH CHECK (id = auth.uid());

-- USER PREFERENCES policies (strictly self-owned)
DROP POLICY IF EXISTS "user_prefs_select_own" ON public.user_preferences;
DROP POLICY IF EXISTS "user_prefs_insert_own" ON public.user_preferences;
DROP POLICY IF EXISTS "user_prefs_update_own" ON public.user_preferences;
DROP POLICY IF EXISTS "user_prefs_delete_own" ON public.user_preferences;
CREATE POLICY "user_prefs_select_own" ON public.user_preferences
    FOR SELECT TO authenticated USING (user_id = auth.uid());
CREATE POLICY "user_prefs_insert_own" ON public.user_preferences
    FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());
CREATE POLICY "user_prefs_update_own" ON public.user_preferences
    FOR UPDATE TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
CREATE POLICY "user_prefs_delete_own" ON public.user_preferences
    FOR DELETE TO authenticated USING (user_id = auth.uid());

-- HOUSEHOLDS policies
DROP POLICY IF EXISTS "households_select_member" ON public.households;
DROP POLICY IF EXISTS "households_update_owner" ON public.households;
DROP POLICY IF EXISTS "households_delete_owner" ON public.households;
CREATE POLICY "households_select_member" ON public.households
    FOR SELECT TO authenticated USING (public.is_household_member(id));
CREATE POLICY "households_update_owner" ON public.households
    FOR UPDATE TO authenticated USING (public.is_household_owner(id)) WITH CHECK (public.is_household_owner(id));
CREATE POLICY "households_delete_owner" ON public.households
    FOR DELETE TO authenticated USING (public.is_household_owner(id));

-- HOUSEHOLD MEMBERSHIPS policies (prevent self-promotion or unauthorized joins)
DROP POLICY IF EXISTS "memberships_select_household" ON public.household_memberships;
DROP POLICY IF EXISTS "memberships_insert_owner" ON public.household_memberships;
DROP POLICY IF EXISTS "memberships_update_owner" ON public.household_memberships;
DROP POLICY IF EXISTS "memberships_delete_owner_or_self" ON public.household_memberships;
CREATE POLICY "memberships_select_household" ON public.household_memberships
    FOR SELECT TO authenticated USING (user_id = auth.uid() OR public.is_household_member(household_id));
CREATE POLICY "memberships_insert_owner" ON public.household_memberships
    FOR INSERT TO authenticated WITH CHECK (public.is_household_owner(household_id));
CREATE POLICY "memberships_update_owner" ON public.household_memberships
    FOR UPDATE TO authenticated USING (public.is_household_owner(household_id)) WITH CHECK (public.is_household_owner(household_id));
CREATE POLICY "memberships_delete_owner_or_self" ON public.household_memberships
    FOR DELETE TO authenticated USING (public.is_household_owner(household_id) OR (user_id = auth.uid() AND role <> 'owner'));

-- INVENTORY ITEMS policies
DROP POLICY IF EXISTS "inventory_select_member" ON public.inventory_items;
DROP POLICY IF EXISTS "inventory_insert_member" ON public.inventory_items;
DROP POLICY IF EXISTS "inventory_update_member" ON public.inventory_items;
DROP POLICY IF EXISTS "inventory_delete_member" ON public.inventory_items;
CREATE POLICY "inventory_select_member" ON public.inventory_items
    FOR SELECT TO authenticated USING (public.is_household_member(household_id));
CREATE POLICY "inventory_insert_member" ON public.inventory_items
    FOR INSERT TO authenticated WITH CHECK (public.is_household_member(household_id));
CREATE POLICY "inventory_update_member" ON public.inventory_items
    FOR UPDATE TO authenticated USING (public.is_household_member(household_id)) WITH CHECK (public.is_household_member(household_id));
CREATE POLICY "inventory_delete_member" ON public.inventory_items
    FOR DELETE TO authenticated USING (public.is_household_member(household_id));

-- SHOPPING LISTS policies
DROP POLICY IF EXISTS "shopping_lists_select_member" ON public.shopping_lists;
DROP POLICY IF EXISTS "shopping_lists_insert_member" ON public.shopping_lists;
DROP POLICY IF EXISTS "shopping_lists_update_member" ON public.shopping_lists;
DROP POLICY IF EXISTS "shopping_lists_delete_member" ON public.shopping_lists;
CREATE POLICY "shopping_lists_select_member" ON public.shopping_lists
    FOR SELECT TO authenticated USING (public.is_household_member(household_id));
CREATE POLICY "shopping_lists_insert_member" ON public.shopping_lists
    FOR INSERT TO authenticated WITH CHECK (public.is_household_member(household_id));
CREATE POLICY "shopping_lists_update_member" ON public.shopping_lists
    FOR UPDATE TO authenticated USING (public.is_household_member(household_id)) WITH CHECK (public.is_household_member(household_id));
CREATE POLICY "shopping_lists_delete_member" ON public.shopping_lists
    FOR DELETE TO authenticated USING (public.is_household_member(household_id));

-- SHOPPING LIST ITEMS policies (ensures item household matches parent list household)
DROP POLICY IF EXISTS "shopping_list_items_select_member" ON public.shopping_list_items;
DROP POLICY IF EXISTS "shopping_list_items_insert_member" ON public.shopping_list_items;
DROP POLICY IF EXISTS "shopping_list_items_update_member" ON public.shopping_list_items;
DROP POLICY IF EXISTS "shopping_list_items_delete_member" ON public.shopping_list_items;
CREATE POLICY "shopping_list_items_select_member" ON public.shopping_list_items
    FOR SELECT TO authenticated USING (public.is_household_member(household_id));
CREATE POLICY "shopping_list_items_insert_member" ON public.shopping_list_items
    FOR INSERT TO authenticated WITH CHECK (
        public.is_household_member(household_id)
        AND EXISTS (
            SELECT 1 FROM public.shopping_lists sl
            WHERE sl.id = shopping_list_id AND sl.household_id = household_id
        )
    );
CREATE POLICY "shopping_list_items_update_member" ON public.shopping_list_items
    FOR UPDATE TO authenticated USING (public.is_household_member(household_id))
    WITH CHECK (
        public.is_household_member(household_id)
        AND EXISTS (
            SELECT 1 FROM public.shopping_lists sl
            WHERE sl.id = shopping_list_id AND sl.household_id = household_id
        )
    );
CREATE POLICY "shopping_list_items_delete_member" ON public.shopping_list_items
    FOR DELETE TO authenticated USING (public.is_household_member(household_id));

-- MIGRATION RECORDS policies
DROP POLICY IF EXISTS "migration_records_select_own" ON public.migration_records;
DROP POLICY IF EXISTS "migration_records_insert_own" ON public.migration_records;
CREATE POLICY "migration_records_select_own" ON public.migration_records
    FOR SELECT TO authenticated USING (user_id = auth.uid() AND public.is_household_member(household_id));
CREATE POLICY "migration_records_insert_own" ON public.migration_records
    FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid() AND public.is_household_member(household_id));

-- Legacy tables policies (purchase_scans, shopping_items, waste_history)
DROP POLICY IF EXISTS "scans_member_access" ON public.purchase_scans;
CREATE POLICY "scans_member_access" ON public.purchase_scans
    FOR ALL TO authenticated
    USING (public.is_household_member(household_id))
    WITH CHECK (public.is_household_member(household_id));

DROP POLICY IF EXISTS "legacy_shopping_member_access" ON public.shopping_items;
CREATE POLICY "legacy_shopping_member_access" ON public.shopping_items
    FOR ALL TO authenticated
    USING (public.is_household_member(household_id))
    WITH CHECK (public.is_household_member(household_id));

DROP POLICY IF EXISTS "waste_history_member_access" ON public.waste_history;
CREATE POLICY "waste_history_member_access" ON public.waste_history
    FOR ALL TO authenticated
    USING (public.is_household_member(household_id))
    WITH CHECK (public.is_household_member(household_id));
