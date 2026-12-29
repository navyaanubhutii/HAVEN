-- ============================================================================
-- HAVEN 3.0 — Stage 3 Migration 003
-- Household Intelligence: Preferences, Meal Plans, Consumption Events, Copilot
-- Incremental & idempotent migration over Stage 2 schema & RLS helpers
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. EXTEND USER PREFERENCES (Allergies, Cuisines, Budget)
-- ----------------------------------------------------------------------------
ALTER TABLE public.user_preferences
    ADD COLUMN IF NOT EXISTS allergies TEXT[] NOT NULL DEFAULT '{}',
    ADD COLUMN IF NOT EXISTS cuisine_prefs TEXT[] NOT NULL DEFAULT '{}',
    ADD COLUMN IF NOT EXISTS budget_preference VARCHAR(20) NOT NULL DEFAULT 'balanced';

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'chk_user_prefs_budget'
    ) THEN
        ALTER TABLE public.user_preferences
            ADD CONSTRAINT chk_user_prefs_budget
            CHECK (budget_preference IN ('budget', 'balanced', 'premium'));
    END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 2. WEEKLY MEAL PLANS & MEAL PLAN ITEMS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.meal_plans (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    household_id UUID NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
    week_start_date DATE NOT NULL,
    title VARCHAR(160) NOT NULL DEFAULT 'Weekly Meal Plan',
    created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (household_id, week_start_date)
);

CREATE INDEX IF NOT EXISTS idx_meal_plans_household_week
    ON public.meal_plans (household_id, week_start_date DESC);

DROP TRIGGER IF EXISTS trg_meal_plans_updated_at ON public.meal_plans;
CREATE TRIGGER trg_meal_plans_updated_at
    BEFORE UPDATE ON public.meal_plans
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.meal_plan_items (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    meal_plan_id UUID NOT NULL REFERENCES public.meal_plans(id) ON DELETE CASCADE,
    household_id UUID NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
    day_of_week VARCHAR(16) NOT NULL CHECK (
        day_of_week IN ('monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday')
    ),
    meal_slot VARCHAR(16) NOT NULL CHECK (
        meal_slot IN ('breakfast', 'lunch', 'dinner', 'snacks')
    ),
    recipe_id VARCHAR(120),
    recipe_title VARCHAR(255) NOT NULL CHECK (char_length(trim(recipe_title)) >= 1),
    servings INTEGER NOT NULL DEFAULT 2 CHECK (servings >= 1 AND servings <= 24),
    ingredients JSONB NOT NULL DEFAULT '[]'::jsonb,
    notes TEXT,
    created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_meal_plan_items_plan_day
    ON public.meal_plan_items (meal_plan_id, day_of_week, meal_slot);

CREATE INDEX IF NOT EXISTS idx_meal_plan_items_household
    ON public.meal_plan_items (household_id);

DROP TRIGGER IF EXISTS trg_meal_plan_items_updated_at ON public.meal_plan_items;
CREATE TRIGGER trg_meal_plan_items_updated_at
    BEFORE UPDATE ON public.meal_plan_items
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 3. CONSUMPTION & PURCHASE EVENTS (Predictive Grocery Intelligence)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.consumption_events (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    household_id UUID NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
    item_name VARCHAR(255) NOT NULL CHECK (char_length(trim(item_name)) >= 1),
    normalized_name VARCHAR(255),
    category VARCHAR(100) NOT NULL DEFAULT 'Other',
    quantity NUMERIC(12, 3) NOT NULL DEFAULT 1.0 CHECK (quantity > 0),
    unit VARCHAR(50) NOT NULL DEFAULT 'pcs',
    event_type VARCHAR(24) NOT NULL CHECK (event_type IN ('purchased', 'consumed', 'wasted')),
    price NUMERIC(12, 2) CHECK (price IS NULL OR price >= 0),
    currency VARCHAR(8) DEFAULT 'INR' CHECK (currency IS NULL OR currency IN ('INR', 'USD', 'EUR', 'GBP')),
    occurred_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_consumption_events_household_time
    ON public.consumption_events (household_id, occurred_at DESC);

CREATE INDEX IF NOT EXISTS idx_consumption_events_norm
    ON public.consumption_events (household_id, normalized_name, event_type);

-- ----------------------------------------------------------------------------
-- 4. HAVEN COPILOT CONVERSATIONS & MESSAGES
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.copilot_conversations (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    household_id UUID NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    title VARCHAR(160) NOT NULL DEFAULT 'Household Assistant',
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_copilot_conversations_household
    ON public.copilot_conversations (household_id, updated_at DESC);

DROP TRIGGER IF EXISTS trg_copilot_conversations_updated_at ON public.copilot_conversations;
CREATE TRIGGER trg_copilot_conversations_updated_at
    BEFORE UPDATE ON public.copilot_conversations
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.copilot_messages (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    conversation_id UUID NOT NULL REFERENCES public.copilot_conversations(id) ON DELETE CASCADE,
    household_id UUID NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
    role VARCHAR(16) NOT NULL CHECK (role IN ('user', 'assistant')),
    content TEXT NOT NULL CHECK (char_length(trim(content)) >= 1),
    claim_type VARCHAR(32) CHECK (
        claim_type IS NULL OR claim_type IN (
            'verified_household', 'calculated_stat', 'estimated_prediction', 'ai_recommendation'
        )
    ),
    tools_used JSONB NOT NULL DEFAULT '[]'::jsonb,
    action_suggestion JSONB,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_copilot_messages_conversation
    ON public.copilot_messages (conversation_id, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_copilot_messages_household
    ON public.copilot_messages (household_id);

-- ----------------------------------------------------------------------------
-- 5. ROW LEVEL SECURITY (Strict household-scoped policies)
-- ----------------------------------------------------------------------------
ALTER TABLE public.meal_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.meal_plan_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.consumption_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.copilot_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.copilot_messages ENABLE ROW LEVEL SECURITY;

-- Meal plans
DROP POLICY IF EXISTS "meal_plans_select_member" ON public.meal_plans;
CREATE POLICY "meal_plans_select_member"
    ON public.meal_plans FOR SELECT
    TO authenticated
    USING (public.is_household_member(household_id));

DROP POLICY IF EXISTS "meal_plans_insert_member" ON public.meal_plans;
CREATE POLICY "meal_plans_insert_member"
    ON public.meal_plans FOR INSERT
    TO authenticated
    WITH CHECK (public.is_household_member(household_id));

DROP POLICY IF EXISTS "meal_plans_update_member" ON public.meal_plans;
CREATE POLICY "meal_plans_update_member"
    ON public.meal_plans FOR UPDATE
    TO authenticated
    USING (public.is_household_member(household_id))
    WITH CHECK (public.is_household_member(household_id));

DROP POLICY IF EXISTS "meal_plans_delete_member" ON public.meal_plans;
CREATE POLICY "meal_plans_delete_member"
    ON public.meal_plans FOR DELETE
    TO authenticated
    USING (public.is_household_member(household_id));

-- Meal plan items
DROP POLICY IF EXISTS "meal_plan_items_select_member" ON public.meal_plan_items;
CREATE POLICY "meal_plan_items_select_member"
    ON public.meal_plan_items FOR SELECT
    TO authenticated
    USING (public.is_household_member(household_id));

DROP POLICY IF EXISTS "meal_plan_items_insert_member" ON public.meal_plan_items;
CREATE POLICY "meal_plan_items_insert_member"
    ON public.meal_plan_items FOR INSERT
    TO authenticated
    WITH CHECK (public.is_household_member(household_id));

DROP POLICY IF EXISTS "meal_plan_items_update_member" ON public.meal_plan_items;
CREATE POLICY "meal_plan_items_update_member"
    ON public.meal_plan_items FOR UPDATE
    TO authenticated
    USING (public.is_household_member(household_id))
    WITH CHECK (public.is_household_member(household_id));

DROP POLICY IF EXISTS "meal_plan_items_delete_member" ON public.meal_plan_items;
CREATE POLICY "meal_plan_items_delete_member"
    ON public.meal_plan_items FOR DELETE
    TO authenticated
    USING (public.is_household_member(household_id));

-- Consumption events
DROP POLICY IF EXISTS "consumption_events_select_member" ON public.consumption_events;
CREATE POLICY "consumption_events_select_member"
    ON public.consumption_events FOR SELECT
    TO authenticated
    USING (public.is_household_member(household_id));

DROP POLICY IF EXISTS "consumption_events_insert_member" ON public.consumption_events;
CREATE POLICY "consumption_events_insert_member"
    ON public.consumption_events FOR INSERT
    TO authenticated
    WITH CHECK (public.is_household_member(household_id));

DROP POLICY IF EXISTS "consumption_events_update_member" ON public.consumption_events;
CREATE POLICY "consumption_events_update_member"
    ON public.consumption_events FOR UPDATE
    TO authenticated
    USING (public.is_household_member(household_id))
    WITH CHECK (public.is_household_member(household_id));

DROP POLICY IF EXISTS "consumption_events_delete_member" ON public.consumption_events;
CREATE POLICY "consumption_events_delete_member"
    ON public.consumption_events FOR DELETE
    TO authenticated
    USING (public.is_household_member(household_id));

-- Copilot conversations
DROP POLICY IF EXISTS "copilot_conversations_select_member" ON public.copilot_conversations;
CREATE POLICY "copilot_conversations_select_member"
    ON public.copilot_conversations FOR SELECT
    TO authenticated
    USING (public.is_household_member(household_id));

DROP POLICY IF EXISTS "copilot_conversations_insert_member" ON public.copilot_conversations;
CREATE POLICY "copilot_conversations_insert_member"
    ON public.copilot_conversations FOR INSERT
    TO authenticated
    WITH CHECK (public.is_household_member(household_id) AND user_id = auth.uid());

DROP POLICY IF EXISTS "copilot_conversations_update_member" ON public.copilot_conversations;
CREATE POLICY "copilot_conversations_update_member"
    ON public.copilot_conversations FOR UPDATE
    TO authenticated
    USING (public.is_household_member(household_id))
    WITH CHECK (public.is_household_member(household_id));

DROP POLICY IF EXISTS "copilot_conversations_delete_member" ON public.copilot_conversations;
CREATE POLICY "copilot_conversations_delete_member"
    ON public.copilot_conversations FOR DELETE
    TO authenticated
    USING (public.is_household_member(household_id));

-- Copilot messages
DROP POLICY IF EXISTS "copilot_messages_select_member" ON public.copilot_messages;
CREATE POLICY "copilot_messages_select_member"
    ON public.copilot_messages FOR SELECT
    TO authenticated
    USING (public.is_household_member(household_id));

DROP POLICY IF EXISTS "copilot_messages_insert_member" ON public.copilot_messages;
CREATE POLICY "copilot_messages_insert_member"
    ON public.copilot_messages FOR INSERT
    TO authenticated
    WITH CHECK (public.is_household_member(household_id));

DROP POLICY IF EXISTS "copilot_messages_update_member" ON public.copilot_messages;
CREATE POLICY "copilot_messages_update_member"
    ON public.copilot_messages FOR UPDATE
    TO authenticated
    USING (public.is_household_member(household_id))
    WITH CHECK (public.is_household_member(household_id));

DROP POLICY IF EXISTS "copilot_messages_delete_member" ON public.copilot_messages;
CREATE POLICY "copilot_messages_delete_member"
    ON public.copilot_messages FOR DELETE
    TO authenticated
    USING (public.is_household_member(household_id));
