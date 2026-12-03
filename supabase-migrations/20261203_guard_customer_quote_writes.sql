-- Run in Supabase SQL Editor. Safe to re-run.
-- Requires public.is_staff() from supabase-schema.sql.
--
-- The RLS policy "Customers can update their own quotes" only checks that the
-- row is theirs, so through the public API a customer could change any column:
-- prices, status, staff notes, validity, archive flag. This trigger limits what
-- a signed-in non-staff user can write to what the website lets customers do:
--   * append messages / item messages (as sender 'Customer') and log entries
--   * edit the description fields of an item that is not ready yet
--   * add a new item (with no staff state) or remove an item not marked ready
--   * the automatic status moves those cause (Quote Ready <-> Pending Pricing)
-- On insert, a new request must start clean (status 'New Request', nothing
-- marked ready, no staff fields). Staff, the SQL editor and service-role
-- requests are not affected.
--
-- Not covered: the prices of services a customer submits come from the browser
-- (as before); staff still review pricing before a quote is ready.

-- True when p_new starts with every element of p_old, in order (append-only).
CREATE OR REPLACE FUNCTION public.jsonb_array_has_prefix(p_new JSONB, p_old JSONB)
RETURNS BOOLEAN LANGUAGE sql IMMUTABLE AS $$
    SELECT CASE
        WHEN p_old IS NULL OR jsonb_typeof(p_old) <> 'array' OR p_old = '[]'::jsonb
            THEN p_new IS NULL OR jsonb_typeof(p_new) = 'array'
        WHEN p_new IS NULL OR jsonb_typeof(p_new) <> 'array' THEN FALSE
        ELSE jsonb_array_length(p_new) >= jsonb_array_length(p_old)
            AND NOT EXISTS (
                SELECT 1 FROM jsonb_array_elements(p_old) WITH ORDINALITY AS o(e, i)
                WHERE o.e IS DISTINCT FROM p_new -> (o.i::int - 1))
    END;
$$;

-- Elements of p_new after the first length(p_old) (the appended ones).
CREATE OR REPLACE FUNCTION public.jsonb_array_appended(p_new JSONB, p_old JSONB)
RETURNS SETOF JSONB LANGUAGE sql IMMUTABLE AS $$
    SELECT n.e FROM jsonb_array_elements(
        CASE WHEN jsonb_typeof(p_new) = 'array' THEN p_new ELSE '[]'::jsonb END) WITH ORDINALITY AS n(e, i)
    WHERE n.i > CASE WHEN jsonb_typeof(p_old) = 'array' THEN jsonb_array_length(p_old) ELSE 0 END;
$$;

-- Mirrors isItemReady() in public/js/quote-readiness.js.
CREATE OR REPLACE FUNCTION public.quote_item_ready(item JSONB)
RETURNS BOOLEAN LANGUAGE sql IMMUTABLE AS $$
    SELECT item -> 'isNotOffered' = 'true'::jsonb
        OR item -> 'isReady' = 'true'::jsonb
        OR (jsonb_typeof(item -> 'services') = 'array'
            AND jsonb_array_length(item -> 'services') > 0
            AND NOT EXISTS (
                SELECT 1 FROM jsonb_array_elements(item -> 'services') s
                WHERE NOT (s -> 'isReady' = 'true'::jsonb OR s -> 'serviceOffered' = 'false'::jsonb)));
$$;

-- Mirrors isQuoteReady().
CREATE OR REPLACE FUNCTION public.quote_equipment_ready(equipment JSONB)
RETURNS BOOLEAN LANGUAGE sql IMMUTABLE AS $$
    SELECT jsonb_typeof(equipment) = 'array' AND jsonb_array_length(equipment) > 0
        AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(equipment) e WHERE NOT public.quote_item_ready(e));
$$;

-- An item a customer submits must carry no staff decisions.
CREATE OR REPLACE FUNCTION public.quote_item_is_clean(item JSONB)
RETURNS BOOLEAN LANGUAGE sql IMMUTABLE AS $$
    SELECT jsonb_typeof(item) = 'object'
        AND coalesce(item -> 'isReady', 'false'::jsonb) = 'false'::jsonb
        AND coalesce(item -> 'isNotOffered', 'false'::jsonb) = 'false'::jsonb
        AND coalesce(item -> 'isSuspended', 'false'::jsonb) = 'false'::jsonb
        AND coalesce(item ->> 'staffRemarks', '') = ''
        AND coalesce(item ->> 'readyBy', '') = ''
        AND NOT EXISTS (
            SELECT 1 FROM jsonb_array_elements(
                CASE WHEN jsonb_typeof(item -> 'services') = 'array' THEN item -> 'services' ELSE '[]'::jsonb END) s
            WHERE coalesce(s -> 'isReady', 'false'::jsonb) <> 'false'::jsonb
               OR coalesce(s -> 'serviceOffered', 'true'::jsonb) <> 'true'::jsonb
               OR coalesce(s ->> 'assignedStaff', '') <> ''
               OR coalesce(s ->> 'readyBy', '') <> ''
               OR coalesce(s ->> 'staffNotes', '') <> '');
$$;

CREATE OR REPLACE FUNCTION public.guard_customer_quotation_write()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    -- Columns a customer's update may change; every other column must stay as it was.
    changeable TEXT[] := ARRAY['equipment', 'status', 'messages', 'itemMessages', 'logs', 'updatedAt'];
    -- Item fields the customer's "Edit item" form may change.
    editable TEXT[] := ARRAY['name', 'make', 'model', 'sn', 'id_no', 'notes', 'remarks', 'quantity', 'imageUrls', 'imageUrl'];
    old_items JSONB;
    new_items JSONB;
    item JSONB;
    old_item JSONB;
    thread_key TEXT;
BEGIN
    -- Only signed-in non-staff users are restricted.
    IF coalesce(auth.role(), '') <> 'authenticated' OR public.is_staff() THEN
        RETURN NEW;
    END IF;

    IF TG_OP = 'INSERT' THEN
        IF NEW.status IS DISTINCT FROM 'New Request'
            OR coalesce(NEW."isArchived", FALSE)
            OR NEW."validUntil" IS NOT NULL
            OR coalesce(NEW."totalPrice", 0) <> 0
            OR coalesce(NEW."cancellationReason", '') <> ''
            OR coalesce(NEW.messages, '[]'::jsonb) <> '[]'::jsonb
            OR coalesce(NEW."itemMessages", '{}'::jsonb) <> '{}'::jsonb
            OR jsonb_typeof(coalesce(NEW.equipment, '[]'::jsonb)) <> 'array'
            OR EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(NEW.equipment, '[]'::jsonb)) e
                       WHERE NOT public.quote_item_is_clean(e)) THEN
            RAISE EXCEPTION 'A new request must start as New Request with no staff changes'
                USING ERRCODE = '42501';
        END IF;
        RETURN NEW;
    END IF;

    -- UPDATE ---------------------------------------------------------------
    IF (to_jsonb(NEW) - changeable) IS DISTINCT FROM (to_jsonb(OLD) - changeable) THEN
        RAISE EXCEPTION 'Customers can only change their items and messages on a request'
            USING ERRCODE = '42501';
    END IF;

    -- Messages and logs are append-only; customer messages must say so.
    IF NOT public.jsonb_array_has_prefix(NEW.messages, OLD.messages)
        OR NOT public.jsonb_array_has_prefix(NEW.logs, OLD.logs) THEN
        RAISE EXCEPTION 'Messages and history cannot be edited or removed' USING ERRCODE = '42501';
    END IF;
    IF EXISTS (SELECT 1 FROM public.jsonb_array_appended(NEW.messages, OLD.messages) m
               WHERE m ->> 'sender' IS DISTINCT FROM 'Customer') THEN
        RAISE EXCEPTION 'Customer messages must be sent as Customer' USING ERRCODE = '42501';
    END IF;

    IF NEW."itemMessages" IS DISTINCT FROM OLD."itemMessages" THEN
        IF jsonb_typeof(coalesce(NEW."itemMessages", '{}'::jsonb)) <> 'object' THEN
            RAISE EXCEPTION 'Invalid item messages' USING ERRCODE = '42501';
        END IF;
        -- No thread may disappear.
        IF EXISTS (SELECT 1 FROM jsonb_object_keys(coalesce(OLD."itemMessages", '{}'::jsonb)) k
                   WHERE NOT (coalesce(NEW."itemMessages", '{}'::jsonb) ? k)) THEN
            RAISE EXCEPTION 'Messages cannot be removed' USING ERRCODE = '42501';
        END IF;
        FOR thread_key IN SELECT jsonb_object_keys(coalesce(NEW."itemMessages", '{}'::jsonb)) LOOP
            IF NOT public.jsonb_array_has_prefix(NEW."itemMessages" -> thread_key, OLD."itemMessages" -> thread_key)
                OR EXISTS (SELECT 1 FROM public.jsonb_array_appended(NEW."itemMessages" -> thread_key, OLD."itemMessages" -> thread_key) m
                           WHERE m ->> 'sender' IS DISTINCT FROM 'Customer') THEN
                RAISE EXCEPTION 'Messages cannot be edited, and customer messages must be sent as Customer'
                    USING ERRCODE = '42501';
            END IF;
        END LOOP;
    END IF;

    IF NEW.equipment IS DISTINCT FROM OLD.equipment THEN
        IF OLD.status IN ('Completed', 'Canceled') THEN
            RAISE EXCEPTION 'This quotation can no longer be edited' USING ERRCODE = '42501';
        END IF;
        old_items := CASE WHEN jsonb_typeof(OLD.equipment) = 'array' THEN OLD.equipment ELSE '[]'::jsonb END;
        new_items := coalesce(NEW.equipment, '[]'::jsonb);
        IF jsonb_typeof(new_items) <> 'array' THEN
            RAISE EXCEPTION 'Invalid equipment list' USING ERRCODE = '42501';
        END IF;
        IF (SELECT count(*) <> count(DISTINCT e ->> 'id') OR coalesce(bool_or(e ->> 'id' IS NULL), FALSE)
            FROM jsonb_array_elements(new_items) e) THEN
            RAISE EXCEPTION 'Invalid equipment list' USING ERRCODE = '42501';
        END IF;

        FOR item IN SELECT e FROM jsonb_array_elements(new_items) e LOOP
            old_item := (SELECT e FROM jsonb_array_elements(old_items) e WHERE e ->> 'id' = item ->> 'id' LIMIT 1);
            IF old_item IS NULL THEN
                IF NOT public.quote_item_is_clean(item) THEN
                    RAISE EXCEPTION 'A new item cannot include staff changes' USING ERRCODE = '42501';
                END IF;
            ELSIF item IS DISTINCT FROM old_item THEN
                IF (item - editable) IS DISTINCT FROM (old_item - editable) THEN
                    RAISE EXCEPTION 'Customers can only edit an item''s description, not its services or prices'
                        USING ERRCODE = '42501';
                END IF;
                IF public.quote_item_ready(old_item) THEN
                    RAISE EXCEPTION 'This item is already marked ready' USING ERRCODE = '42501';
                END IF;
            END IF;
        END LOOP;

        IF EXISTS (SELECT 1 FROM jsonb_array_elements(old_items) o
                   WHERE o -> 'isReady' = 'true'::jsonb
                     AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(new_items) n WHERE n ->> 'id' = o ->> 'id')) THEN
            RAISE EXCEPTION 'An item marked ready by staff cannot be removed' USING ERRCODE = '42501';
        END IF;
    END IF;

    -- Only the automatic moves from statusAfterEquipmentChange().
    IF NEW.status IS DISTINCT FROM OLD.status THEN
        IF NOT (
            (OLD.status = 'Quote Ready' AND NEW.status = 'Pending Pricing'
                AND NOT public.quote_equipment_ready(NEW.equipment))
            OR (NEW.status = 'Quote Ready' AND OLD.status NOT IN ('Completed', 'Canceled')
                AND public.quote_equipment_ready(NEW.equipment))
        ) THEN
            RAISE EXCEPTION 'Only staff can change the status of a request' USING ERRCODE = '42501';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guard_customer_quotation_write ON public.quotations;
CREATE TRIGGER guard_customer_quotation_write BEFORE INSERT OR UPDATE ON public.quotations
    FOR EACH ROW EXECUTE FUNCTION public.guard_customer_quotation_write();
