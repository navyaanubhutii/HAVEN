-- The bundled Kitchen catalogue is the active source. The legacy public table
-- remains readable for compatibility, but browser roles cannot modify it.
ALTER TABLE public.recipes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.recipes FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.recipes TO anon, authenticated;
DROP POLICY IF EXISTS haven_legacy_recipes_read ON public.recipes;
CREATE POLICY haven_legacy_recipes_read ON public.recipes
 FOR SELECT TO anon, authenticated USING (true);
