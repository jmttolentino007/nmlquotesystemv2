-- Supabase Schema for NML Quotation System
-- UPDATED: Drop existing policies first to allow re-running safely

-- 1. Drop existing policies (to allow re-running this script)
DROP POLICY IF EXISTS "Customers can insert their own quotes" ON public.quotations;
DROP POLICY IF EXISTS "Customers can view their own quotes" ON public.quotations;
DROP POLICY IF EXISTS "Customers can update their own quotes" ON public.quotations;
DROP POLICY IF EXISTS "Staff can view all quotes" ON public.quotations;
DROP POLICY IF EXISTS "Staff can update all quotes" ON public.quotations;
DROP POLICY IF EXISTS "Admin can delete quotes" ON public.quotations;

DROP POLICY IF EXISTS "Authenticated users can read counters" ON public.daily_counters;
DROP POLICY IF EXISTS "Authenticated users can insert counters" ON public.daily_counters;
DROP POLICY IF EXISTS "Authenticated users can update counters" ON public.daily_counters;
DROP POLICY IF EXISTS "Staff can read counters" ON public.daily_counters;
DROP POLICY IF EXISTS "Staff can insert counters" ON public.daily_counters;
DROP POLICY IF EXISTS "Staff can update counters" ON public.daily_counters;

DROP POLICY IF EXISTS "Authenticated users can read staff config" ON public.staff_config;
DROP POLICY IF EXISTS "Authenticated users can update staff config" ON public.staff_config;
DROP POLICY IF EXISTS "Admin can read staff config" ON public.staff_config;
DROP POLICY IF EXISTS "Admin can update staff config" ON public.staff_config;
DROP POLICY IF EXISTS "Authenticated users can read calibration_services" ON public.calibration_services;
DROP POLICY IF EXISTS "Staff can insert calibration_services" ON public.calibration_services;
DROP POLICY IF EXISTS "Staff can update calibration_services" ON public.calibration_services;
DROP POLICY IF EXISTS "Staff can delete calibration_services" ON public.calibration_services;

-- 2. Create the tables (IF NOT EXISTS ensures they won't be recreated)
CREATE TABLE IF NOT EXISTS public.quotations (
    id TEXT PRIMARY KEY,
    "creatorId" UUID NOT NULL,
    salutation TEXT,
    "customerName" TEXT,
    "customerPosition" TEXT,
    "companyName" TEXT,
    "customerAddress" TEXT,
    "customerEmail" TEXT,
    equipment JSONB,
    status TEXT,
    "cancellationReason" TEXT,
    "createdAt" TIMESTAMPTZ DEFAULT now(),
    "updatedAt" TIMESTAMPTZ DEFAULT now(),
    "isArchived" BOOLEAN DEFAULT false,
    logs JSONB,
    messages JSONB,
    "itemMessages" JSONB DEFAULT '{}'::jsonb,
    "totalPrice" NUMERIC,
    "requestType" TEXT
);

-- Keep existing installations in sync when this schema file is re-run.
ALTER TABLE public.quotations ADD COLUMN IF NOT EXISTS "requestType" TEXT;

CREATE TABLE IF NOT EXISTS public.daily_counters (
    date TEXT PRIMARY KEY,
    count INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS public.staff_config (
    id TEXT PRIMARY KEY, -- 'staff_config'
    labs JSONB,
    archivers JSONB,
    admins JSONB,
    "lastLogins" JSONB,
    laboratories JSONB
);

ALTER TABLE public.staff_config
ADD COLUMN IF NOT EXISTS laboratories JSONB;

ALTER TABLE public.staff_config
ADD COLUMN IF NOT EXISTS "pendingPasswordChange" JSONB DEFAULT '[]'::jsonb;

-- Initial staff config (Example) — added laboratories column
INSERT INTO public.staff_config (id, labs, archivers, admins, "lastLogins", laboratories)
VALUES (
    'staff_config',
    '{"admin@itdi.dost.gov.ph": "Administration", "jmttolentino@itdi.dost.gov.ph": "Administration"}',
    '[]',
    '["admin@itdi.dost.gov.ph", "jmttolentino@itdi.dost.gov.ph"]',
    '{}',
    '["Administration"]'
) ON CONFLICT (id) DO NOTHING;


-- 7. Create calibration_services table for editable services
CREATE TABLE IF NOT EXISTS public.calibration_services (
    id BIGSERIAL PRIMARY KEY,
    calib_type TEXT NOT NULL,
    sample_type TEXT NOT NULL DEFAULT 'General',
    sample_name TEXT NOT NULL,
    range TEXT DEFAULT '',
    method TEXT DEFAULT '',
    fee NUMERIC DEFAULT 0,
    "createdAt" TIMESTAMPTZ DEFAULT now(),
    "updatedAt" TIMESTAMPTZ DEFAULT now()
);

-- Enable RLS on calibration_services
ALTER TABLE public.calibration_services ENABLE ROW LEVEL SECURITY;

-- Helper must exist before policies reference it.
CREATE OR REPLACE FUNCTION public.is_staff()
RETURNS BOOLEAN AS $$
BEGIN
    RETURN EXISTS (
        SELECT 1 FROM public.staff_config
        WHERE id = 'staff_config'
        AND (
            labs ? lower(auth.email())
            OR admins ? lower(auth.email())
        )
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- All authenticated users can read calibration_services (needed for customers too)
CREATE POLICY "Authenticated users can read calibration_services" ON public.calibration_services
    FOR SELECT USING (auth.role() = 'authenticated');

-- Staff can manage calibration_services
CREATE POLICY "Staff can insert calibration_services" ON public.calibration_services
    FOR INSERT WITH CHECK (public.is_staff());

CREATE POLICY "Staff can update calibration_services" ON public.calibration_services
    FOR UPDATE USING (public.is_staff());

CREATE POLICY "Staff can delete calibration_services" ON public.calibration_services
    FOR DELETE USING (public.is_staff());


-- 3. Enable Row Level Security (RLS)
ALTER TABLE public.quotations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_counters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_config ENABLE ROW LEVEL SECURITY;


-- 4. Helper function to check if a user is a staff member
CREATE OR REPLACE FUNCTION public.is_staff()
RETURNS BOOLEAN AS $$
BEGIN
    RETURN EXISTS (
        SELECT 1 FROM public.staff_config
        WHERE id = 'staff_config'
        AND (
            labs ? lower(auth.email())
            OR admins ? lower(auth.email())
        )
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 5. Helper function to check if a user is an admin
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN AS $$
BEGIN
    RETURN EXISTS (
        SELECT 1 FROM public.staff_config
        WHERE id = 'staff_config'
            AND admins ? lower(auth.email())
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE OR REPLACE FUNCTION public.get_staff_authorization()
RETURNS JSONB AS $$
DECLARE
    cfg public.staff_config%ROWTYPE;
    user_email TEXT := lower(auth.email());
    lab_name TEXT;
BEGIN
    SELECT * INTO cfg
    FROM public.staff_config
    WHERE id = 'staff_config';

    IF NOT FOUND OR user_email IS NULL THEN
        RETURN jsonb_build_object('isStaff', false);
    END IF;

    lab_name := cfg.labs ->> user_email;

    RETURN jsonb_build_object(
        'isStaff', lab_name IS NOT NULL OR (cfg.admins ? user_email),
        'labName', COALESCE(lab_name, 'Administration'),
        'isArchiver', cfg.archivers ? user_email,
        'isAdmin', cfg.admins ? user_email,
        'labs', COALESCE(cfg.labs, '{}'::jsonb)
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE OR REPLACE FUNCTION public.record_staff_login()
RETURNS VOID AS $$
DECLARE
    user_email TEXT := lower(auth.email());
    safe_email_key TEXT := replace(lower(auth.email()), '.', '_');
BEGIN
    IF user_email IS NULL OR NOT public.is_staff() THEN
        RAISE EXCEPTION 'Not authorized';
    END IF;

    UPDATE public.staff_config
    SET "lastLogins" = jsonb_set(
        COALESCE("lastLogins", '{}'::jsonb),
        ARRAY[safe_email_key],
        to_jsonb(now()),
        true
    )
    WHERE id = 'staff_config';
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 6. Create RLS Policies

-- QUOTATIONS POLICIES
-- Customers can insert their own quotes
CREATE POLICY "Customers can insert their own quotes" ON public.quotations
    FOR INSERT WITH CHECK (auth.uid() = "creatorId");

-- Customers can select their own quotes
CREATE POLICY "Customers can view their own quotes" ON public.quotations
    FOR SELECT USING (auth.uid() = "creatorId");

-- Customers can update their own quotes (for adding messages, etc.)
CREATE POLICY "Customers can update their own quotes" ON public.quotations
    FOR UPDATE USING (auth.uid() = "creatorId");

-- Staff can view all quotes (verified against staff_config)
CREATE POLICY "Staff can view all quotes" ON public.quotations
    FOR SELECT USING (public.is_staff());

-- Staff can update all quotes (verified against staff_config)
CREATE POLICY "Staff can update all quotes" ON public.quotations
    FOR UPDATE USING (public.is_staff());

-- Deletion is deliberately limited to admins, not all staff or archivers.
CREATE POLICY "Admin can delete quotes" ON public.quotations
    FOR DELETE USING (public.is_admin());
GRANT DELETE ON public.quotations TO authenticated;

-- DAILY COUNTERS POLICIES
-- Authenticated customers and staff need the counter to generate quote IDs.
CREATE POLICY "Authenticated users can read counters" ON public.daily_counters
    FOR SELECT USING (auth.role() = 'authenticated');

CREATE POLICY "Authenticated users can insert counters" ON public.daily_counters
    FOR INSERT WITH CHECK (auth.role() = 'authenticated');

CREATE POLICY "Authenticated users can update counters" ON public.daily_counters
    FOR UPDATE USING (auth.role() = 'authenticated');

-- STAFF CONFIG POLICIES
-- Authenticated staff users can read the staff config to verify their authorization
DROP POLICY IF EXISTS "Admin can read staff config" ON public.staff_config;
CREATE POLICY "Authenticated users can read staff config" ON public.staff_config
    FOR SELECT USING (auth.role() = 'authenticated');

-- Only admin users can update staff config
CREATE POLICY "Admin can update staff config" ON public.staff_config
    FOR UPDATE USING (public.is_admin());

-- =====================================================================
-- 8. Feedback Table (for the in-app feedback modal)
-- =====================================================================
DROP POLICY IF EXISTS "Anyone can insert feedback" ON public.feedback;
DROP POLICY IF EXISTS "Staff can read all feedback" ON public.feedback;

CREATE TABLE IF NOT EXISTS public.feedback (
    id BIGSERIAL PRIMARY KEY,
    message TEXT NOT NULL,
    category TEXT DEFAULT 'general',
    rating INTEGER CHECK (rating BETWEEN 1 AND 5),
    is_anonymous BOOLEAN DEFAULT false,
    submitter_email TEXT,
    submitter_name TEXT,
    organization TEXT,
    submitted_at TIMESTAMPTZ DEFAULT now(),
    user_agent TEXT
);

ALTER TABLE public.feedback
ADD COLUMN IF NOT EXISTS organization TEXT;

ALTER TABLE public.feedback ENABLE ROW LEVEL SECURITY;

-- Anyone (including anonymous/unauthenticated) can submit feedback
CREATE POLICY "Anyone can insert feedback" ON public.feedback
    FOR INSERT WITH CHECK (true);

-- Only staff/admin can read submitted feedback
CREATE POLICY "Staff can read all feedback" ON public.feedback
    FOR SELECT USING (public.is_staff());

-- =====================================================================
-- 9. Admin Activity Log (staff login history + quote edits audit trail)
-- =====================================================================

-- Create table first (DROP POLICY requires the table to already exist)
CREATE TABLE IF NOT EXISTS public.admin_activity_log (
    id BIGSERIAL PRIMARY KEY,
    timestamp TIMESTAMPTZ DEFAULT now(),
    staff_email TEXT NOT NULL,
    action_type TEXT NOT NULL,  -- 'login', 'quote_update', etc.
    target_id TEXT,             -- quote ID if applicable
    details TEXT
);

ALTER TABLE public.admin_activity_log ENABLE ROW LEVEL SECURITY;

-- Drop then recreate policies so this script is safely re-runnable
DROP POLICY IF EXISTS "Staff can read activity log" ON public.admin_activity_log;
DROP POLICY IF EXISTS "Staff can insert activity log" ON public.admin_activity_log;

-- Only staff can read the activity log
CREATE POLICY "Staff can read activity log" ON public.admin_activity_log
    FOR SELECT USING (public.is_staff());

-- Staff can insert their own activity entries
CREATE POLICY "Staff can insert activity log" ON public.admin_activity_log
    FOR INSERT WITH CHECK (public.is_staff());

-- Quotation validity and server-written change history.
ALTER TABLE public.quotations ADD COLUMN IF NOT EXISTS "validUntil" DATE;

CREATE OR REPLACE FUNCTION public.is_archiver()
RETURNS BOOLEAN LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT EXISTS (SELECT 1 FROM public.staff_config
        WHERE id = 'staff_config' AND archivers ? lower(auth.email()));
$$;

CREATE OR REPLACE FUNCTION public.check_quotation_validity()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE completing BOOLEAN;
BEGIN
    IF TG_OP = 'INSERT' THEN completing := NEW.status = 'Completed';
    ELSE completing := NEW.status = 'Completed' AND OLD.status IS DISTINCT FROM 'Completed';
    END IF;
    IF completing THEN
        IF NOT (public.is_admin() OR public.is_archiver()) THEN RAISE EXCEPTION 'Only Admin or Archiver can complete a quotation'; END IF;
        IF NEW."validUntil" IS NULL OR NEW."validUntil" < (now() AT TIME ZONE 'Asia/Manila')::date THEN
            RAISE EXCEPTION 'A current validity date is required to complete a quotation';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS quotation_validity_trigger ON public.quotations;
CREATE TRIGGER quotation_validity_trigger BEFORE INSERT OR UPDATE ON public.quotations
    FOR EACH ROW EXECUTE FUNCTION public.check_quotation_validity();

CREATE TABLE IF NOT EXISTS public.quotation_audit (
    id BIGSERIAL PRIMARY KEY,
    quote_id TEXT NOT NULL,
    changed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    actor_email TEXT NOT NULL,
    action TEXT NOT NULL,
    before_data JSONB,
    after_data JSONB
);
ALTER TABLE public.quotation_audit ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Staff can read quotation audit" ON public.quotation_audit;
CREATE POLICY "Staff can read quotation audit" ON public.quotation_audit
    FOR SELECT USING (public.is_staff());
REVOKE ALL ON public.quotation_audit FROM anon, authenticated;
GRANT SELECT ON public.quotation_audit TO authenticated;

CREATE OR REPLACE FUNCTION public.record_quotation_audit()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
    IF TG_OP = 'UPDATE' AND OLD.status IS NOT DISTINCT FROM NEW.status
        AND OLD."validUntil" IS NOT DISTINCT FROM NEW."validUntil"
        AND OLD.equipment IS NOT DISTINCT FROM NEW.equipment
        AND OLD."isArchived" IS NOT DISTINCT FROM NEW."isArchived" THEN
        RETURN NULL;
    END IF;

    INSERT INTO public.quotation_audit (quote_id, actor_email, action, before_data, after_data)
    VALUES (
        OLD.id, COALESCE(auth.email(), 'system'), lower(TG_OP),
        jsonb_build_object('status', OLD.status, 'validUntil', OLD."validUntil", 'equipment', OLD.equipment, 'isArchived', OLD."isArchived"),
        CASE WHEN TG_OP = 'DELETE' THEN NULL ELSE
            jsonb_build_object('status', NEW.status, 'validUntil', NEW."validUntil", 'equipment', NEW.equipment, 'isArchived', NEW."isArchived") END
    );
    RETURN NULL;
END;
$$;
DROP TRIGGER IF EXISTS quotation_audit_trigger ON public.quotations;
CREATE TRIGGER quotation_audit_trigger AFTER UPDATE OR DELETE ON public.quotations
    FOR EACH ROW EXECUTE FUNCTION public.record_quotation_audit();
