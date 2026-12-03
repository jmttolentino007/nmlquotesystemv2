-- Run in Supabase SQL Editor. Safe to re-run.
-- Requires public.is_staff() from supabase-schema.sql.

-- 1. Atomic Transaction ID counter ------------------------------------------
-- The browser used to read the counter, add 1 and write it back, so two
-- requests in the same moment could get the same number. This function does
-- the increment in one statement; the row lock makes concurrent callers wait.
ALTER TABLE public.daily_counters ADD COLUMN IF NOT EXISTS id TEXT;
-- ON CONFLICT (date) needs date to be unique (it is the primary key in
-- supabase-schema.sql; this covers databases created differently).
CREATE UNIQUE INDEX IF NOT EXISTS daily_counters_date_key ON public.daily_counters (date);

CREATE OR REPLACE FUNCTION public.next_quote_number(p_key TEXT)
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE next_count INTEGER;
BEGIN
    IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in to request a Transaction ID'; END IF;
    -- Counter rows are keyed by year ('2026'); refuse anything else.
    IF p_key IS NULL OR p_key !~ '^[0-9]{4}$' THEN RAISE EXCEPTION 'Invalid counter key'; END IF;

    INSERT INTO public.daily_counters AS c (date, id, count)
    VALUES (p_key, p_key, 1)
    ON CONFLICT (date) DO UPDATE SET count = c.count + 1
    RETURNING c.count INTO next_count;
    RETURN next_count;
END;
$$;

REVOKE ALL ON FUNCTION public.next_quote_number(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.next_quote_number(TEXT) TO authenticated;

-- 2. Client error log --------------------------------------------------------
-- Errors caught in the browser are written here so staff can see what fails
-- for real users. Anyone can insert (sign-up/login errors happen before a
-- session exists); only staff can read. Lengths are capped to limit abuse.
CREATE TABLE IF NOT EXISTS public.client_errors (
    id BIGSERIAL PRIMARY KEY,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    user_id UUID DEFAULT auth.uid(),
    context TEXT NOT NULL CHECK (length(context) <= 200),
    message TEXT NOT NULL CHECK (length(message) <= 2000),
    code TEXT CHECK (length(code) <= 100),
    stack TEXT CHECK (length(stack) <= 4000),
    page TEXT CHECK (length(page) <= 500),
    user_agent TEXT CHECK (length(user_agent) <= 500)
);
CREATE INDEX IF NOT EXISTS client_errors_created_at_idx ON public.client_errors (created_at DESC);

ALTER TABLE public.client_errors ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Anyone can report client errors" ON public.client_errors;
CREATE POLICY "Anyone can report client errors" ON public.client_errors
    FOR INSERT WITH CHECK (user_id IS NOT DISTINCT FROM auth.uid());
DROP POLICY IF EXISTS "Staff can read client errors" ON public.client_errors;
CREATE POLICY "Staff can read client errors" ON public.client_errors
    FOR SELECT USING (public.is_staff());
DROP POLICY IF EXISTS "Staff can delete client errors" ON public.client_errors;
CREATE POLICY "Staff can delete client errors" ON public.client_errors
    FOR DELETE USING (public.is_staff());

REVOKE ALL ON public.client_errors FROM anon, authenticated;
GRANT INSERT ON public.client_errors TO anon, authenticated;
GRANT SELECT, DELETE ON public.client_errors TO authenticated;
GRANT USAGE ON SEQUENCE public.client_errors_id_seq TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
