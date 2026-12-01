-- Run in Supabase SQL Editor before deploying the validity-date UI and audit history.
-- Requires public.is_staff() from supabase-schema.sql.
ALTER TABLE public.quotations ADD COLUMN IF NOT EXISTS "validUntil" DATE;
ALTER TABLE public.quotations ADD COLUMN IF NOT EXISTS "validityRequired" BOOLEAN NOT NULL DEFAULT TRUE;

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
        IF (NEW."validityRequired" IS DISTINCT FROM FALSE AND NEW."validUntil" IS NULL)
            OR (NEW."validUntil" IS NOT NULL AND NEW."validUntil" < (now() AT TIME ZONE 'Asia/Manila')::date) THEN
            RAISE EXCEPTION 'The quotation validity date must be current when required or provided';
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
-- ponytail: full equipment snapshots are simplest; move to compact diffs if audit storage becomes large.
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
        AND OLD."validityRequired" IS NOT DISTINCT FROM NEW."validityRequired"
        AND OLD.equipment IS NOT DISTINCT FROM NEW.equipment
        AND OLD."isArchived" IS NOT DISTINCT FROM NEW."isArchived" THEN
        RETURN NULL;
    END IF;

    INSERT INTO public.quotation_audit (quote_id, actor_email, action, before_data, after_data)
    VALUES (
        OLD.id, COALESCE(auth.email(), 'system'), lower(TG_OP),
        jsonb_build_object('status', OLD.status, 'validUntil', OLD."validUntil", 'validityRequired', OLD."validityRequired", 'equipment', OLD.equipment, 'isArchived', OLD."isArchived"),
        CASE WHEN TG_OP = 'DELETE' THEN NULL ELSE
            jsonb_build_object('status', NEW.status, 'validUntil', NEW."validUntil", 'validityRequired', NEW."validityRequired", 'equipment', NEW.equipment, 'isArchived', NEW."isArchived") END
    );
    RETURN NULL;
END;
$$;
DROP TRIGGER IF EXISTS quotation_audit_trigger ON public.quotations;
CREATE TRIGGER quotation_audit_trigger AFTER UPDATE OR DELETE ON public.quotations
    FOR EACH ROW EXECUTE FUNCTION public.record_quotation_audit();
