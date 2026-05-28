-- Supabase Schema for NML Quotation System

-- 1. Create the tables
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
    "totalPrice" NUMERIC
);

CREATE TABLE IF NOT EXISTS public.daily_counters (
    date TEXT PRIMARY KEY,
    count INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS public.staff_config (
    id TEXT PRIMARY KEY, -- 'staff_config'
    labs JSONB,
    archivers JSONB,
    admins JSONB,
    "lastLogins" JSONB
);

-- Initial staff config (Example)
INSERT INTO public.staff_config (id, labs, archivers, admins, "lastLogins")
VALUES (
    'staff_config',
    '{"admin@itdi.dost.gov.ph": "Administration", "jmttolentino@itdi.dost.gov.ph": "Administration"}',
    '[]',
    '["admin@itdi.dost.gov.ph", "jmttolentino@itdi.dost.gov.ph"]',
    '{}'
) ON CONFLICT (id) DO NOTHING;


-- 2. Enable Row Level Security (RLS)
ALTER TABLE public.quotations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_counters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_config ENABLE ROW LEVEL SECURITY;


-- 3. Create RLS Policies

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

-- Staff (any authenticated user for simplicity, but ideally checked against staff_config) can select all quotes
CREATE POLICY "Staff can view all quotes" ON public.quotations
    FOR SELECT USING (auth.role() = 'authenticated');

-- Staff can update all quotes
CREATE POLICY "Staff can update all quotes" ON public.quotations
    FOR UPDATE USING (auth.role() = 'authenticated');


-- DAILY COUNTERS POLICIES
-- Anyone authenticated can read and update the counter
CREATE POLICY "Authenticated users can read counters" ON public.daily_counters
    FOR SELECT USING (auth.role() = 'authenticated');

CREATE POLICY "Authenticated users can insert counters" ON public.daily_counters
    FOR INSERT WITH CHECK (auth.role() = 'authenticated');

CREATE POLICY "Authenticated users can update counters" ON public.daily_counters
    FOR UPDATE USING (auth.role() = 'authenticated');


-- STAFF CONFIG POLICIES
-- Authenticated users can read the staff config
CREATE POLICY "Authenticated users can read staff config" ON public.staff_config
    FOR SELECT USING (auth.role() = 'authenticated');

-- Authenticated users can update staff config (for lastLogin tracking)
CREATE POLICY "Authenticated users can update staff config" ON public.staff_config
    FOR UPDATE USING (auth.role() = 'authenticated');

