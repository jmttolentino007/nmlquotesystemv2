-- Run once in the Supabase SQL Editor before enabling Delete Request in production.
-- Existing quotation RLS and public.is_admin() are defined in supabase-schema.sql.
DROP POLICY IF EXISTS "Admin can delete quotes" ON public.quotations;
CREATE POLICY "Admin can delete quotes" ON public.quotations
    FOR DELETE USING (public.is_admin());
GRANT DELETE ON public.quotations TO authenticated;
