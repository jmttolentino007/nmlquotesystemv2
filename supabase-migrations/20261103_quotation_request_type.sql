-- Store the selected top-level request type (Calibration/Testing or Reference Materials).
ALTER TABLE public.quotations
ADD COLUMN IF NOT EXISTS "requestType" TEXT;

-- Refresh PostgREST's schema cache so the new column is immediately available to the API.
NOTIFY pgrst, 'reload schema';
