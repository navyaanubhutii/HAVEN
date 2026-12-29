-- Additive Kitchen state and atomic, idempotent cooking confirmation.
CREATE TABLE IF NOT EXISTS public.kitchen_user_state (
 household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 kind text NOT NULL CHECK(kind IN ('prefs','saved','recent','leftovers','cooked')),
 payload jsonb NOT NULL CHECK (octet_length(payload::text)<=1048576),
 revision integer NOT NULL DEFAULT 1 CHECK(revision>=1),
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(household_id,user_id,kind)
);
ALTER TABLE public.kitchen_user_state ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS kitchen_state_owner ON public.kitchen_user_state;
CREATE POLICY kitchen_state_owner ON public.kitchen_user_state FOR SELECT TO authenticated
 USING (user_id=(SELECT auth.uid()) AND public.is_household_member(household_id));
REVOKE ALL ON public.kitchen_user_state FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.kitchen_user_state TO authenticated;
CREATE OR REPLACE FUNCTION public.save_kitchen_state(p_household_id uuid,p_kind text,p_payload jsonb,p_expected_revision int)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,auth,pg_temp AS $$
DECLARE v_revision int;
BEGIN
 IF auth.uid() IS NULL OR NOT public.is_household_member(p_household_id) THEN RAISE EXCEPTION 'Unauthorized household' USING ERRCODE='42501'; END IF;
 IF p_expected_revision=0 THEN
   INSERT INTO public.kitchen_user_state(household_id,user_id,kind,payload) VALUES(p_household_id,auth.uid(),p_kind,p_payload)
   ON CONFLICT DO NOTHING RETURNING revision INTO v_revision;
 ELSE
   UPDATE public.kitchen_user_state SET payload=p_payload,revision=revision+1,updated_at=now()
   WHERE household_id=p_household_id AND user_id=auth.uid() AND kind=p_kind AND revision=p_expected_revision
   RETURNING revision INTO v_revision;
 END IF;
 IF v_revision IS NULL THEN RAISE EXCEPTION 'Kitchen state changed on another device' USING ERRCODE='40001'; END IF;
 RETURN v_revision;
END;$$;
REVOKE ALL ON FUNCTION public.save_kitchen_state(uuid,text,jsonb,int) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.save_kitchen_state(uuid,text,jsonb,int) TO authenticated;

CREATE TABLE IF NOT EXISTS public.kitchen_cooking_operations(
 household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
 request_id uuid NOT NULL,
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(household_id,request_id)
);
ALTER TABLE public.kitchen_cooking_operations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.kitchen_cooking_operations FROM PUBLIC,authenticated,anon;
ALTER TABLE public.waste_history ALTER COLUMN quantity TYPE numeric(12,3);
CREATE OR REPLACE FUNCTION public.commit_kitchen_cooking(p_household_id uuid,p_request_id uuid,p_allocations jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,auth,pg_temp AS $$
DECLARE v_op jsonb; v_batch public.inventory_items%ROWTYPE; v_qty numeric; v_remaining numeric; v_cost numeric; v_added int; v_owner uuid; v_count int:=0;
BEGIN
 IF auth.uid() IS NULL OR NOT public.is_household_member(p_household_id) THEN RAISE EXCEPTION 'Unauthorized household' USING ERRCODE='42501'; END IF;
 IF p_request_id IS NULL OR p_allocations IS NULL OR jsonb_typeof(p_allocations)<>'array' OR jsonb_array_length(p_allocations)>200 THEN RAISE EXCEPTION 'Invalid cooking request'; END IF;
 INSERT INTO public.kitchen_cooking_operations(household_id,request_id,user_id) VALUES(p_household_id,p_request_id,auth.uid()) ON CONFLICT DO NOTHING;
 GET DIAGNOSTICS v_added=ROW_COUNT;
 IF v_added=0 THEN
   SELECT user_id INTO v_owner FROM public.kitchen_cooking_operations WHERE household_id=p_household_id AND request_id=p_request_id;
   IF v_owner<>auth.uid() THEN RAISE EXCEPTION 'Unauthorized cooking request' USING ERRCODE='42501'; END IF;
   RETURN jsonb_build_object('already_committed',true);
 END IF;
 IF (SELECT count(*) FROM jsonb_array_elements(p_allocations))<>(SELECT count(DISTINCT a->>'id') FROM jsonb_array_elements(p_allocations) a) THEN RAISE EXCEPTION 'Duplicate pantry batch'; END IF;
 FOR v_op IN SELECT a FROM jsonb_array_elements(p_allocations) a ORDER BY a->>'id' LOOP
   SELECT * INTO v_batch FROM public.inventory_items WHERE id=(v_op->>'id')::uuid AND household_id=p_household_id FOR UPDATE;
   v_qty=trunc((v_op->>'quantity')::numeric,3);
   IF NOT FOUND OR v_qty IS NULL OR v_qty<=0 OR v_qty>v_batch.quantity
     OR v_batch.quantity IS DISTINCT FROM (v_op->>'expected_quantity')::numeric
     OR v_batch.unit IS DISTINCT FROM v_op->>'unit'
     OR v_batch.name IS DISTINCT FROM v_op->>'name'
     OR v_batch.expiry_date IS DISTINCT FROM (v_op->>'expiry_date')::date
     OR v_batch.expiry_date<CURRENT_DATE OR v_batch.status='expired'
   THEN RAISE EXCEPTION 'Pantry batch changed; refresh and confirm again' USING ERRCODE='40001'; END IF;
   v_remaining=v_batch.quantity-v_qty;
   v_cost=CASE WHEN v_batch.total_price IS NULL THEN NULL ELSE round(v_batch.total_price*v_qty/v_batch.quantity,2) END;
   INSERT INTO public.waste_history(household_id,item_name,category,quantity,unit,estimated_cost_inr,action_type)
   VALUES(p_household_id,v_batch.name,v_batch.category,v_qty,v_batch.unit,CASE WHEN v_batch.currency='INR' THEN v_cost ELSE NULL END,'used_before_expiry');
   IF v_remaining=0 THEN DELETE FROM public.inventory_items WHERE id=v_batch.id;
   ELSE UPDATE public.inventory_items SET quantity=v_remaining,total_price=CASE WHEN v_cost IS NULL THEN NULL ELSE greatest(0,v_batch.total_price-v_cost) END,version=version+1 WHERE id=v_batch.id;
   END IF;
   v_count=v_count+1;
 END LOOP;
 RETURN jsonb_build_object('already_committed',false,'deducted_batches',v_count);
END;$$;
REVOKE ALL ON FUNCTION public.commit_kitchen_cooking(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.commit_kitchen_cooking(uuid,uuid,jsonb) TO authenticated;

-- Hosted Supabase grants API roles privileges explicitly; revoking PUBLIC alone
-- does not remove the anon role's direct EXECUTE grants on existing HAVEN RPCs.
REVOKE EXECUTE ON FUNCTION public.is_household_member(uuid), public.is_household_owner(uuid),
 public.get_user_household_id(), public.initialize_household(text,text,text,text),
 public.commit_inventory_operations(uuid,text,jsonb), public.migrate_guest_data(uuid,text,jsonb,jsonb) FROM anon;
ALTER FUNCTION public.set_updated_at() SET search_path=pg_catalog;
