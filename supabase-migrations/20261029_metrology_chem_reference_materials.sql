-- Add the Reference Materials products to the quotation service catalogue.
-- Prices and package sizes are from https://nlimstechservices.itdi.ph/reference-materials
INSERT INTO public.calibration_services (calib_type, sample_type, sample_name, range, method, fee)
SELECT incoming.calib_type, incoming.sample_type, incoming.sample_name, incoming.range, '', incoming.fee
FROM (VALUES
    ('Metrology in Chemistry', 'Reference Materials', 'PRM 0101 Benzoic Acid in Mango Juice', '1 x 50 g', 7200),
    ('Metrology in Chemistry', 'Reference Materials', 'PRM 0201 Histamine in Canned Tuna', '1 x 25 g', 11000),
    ('Metrology in Chemistry', 'Reference Materials', 'PRM 0202 Histamine in Dried Fish', '1 x 30 g', 11000),
    ('Metrology in Chemistry', 'Reference Materials', 'PRM 0501 Sulfite in Dried Mango', '1 x 200 g', 6500),
    ('Metrology in Chemistry', 'Reference Materials', 'PRM 0601 Salbutamol in Meat', '1 x 20 g', 16000),
    ('Metrology in Chemistry', 'Reference Materials', 'PRM 0502 Sulfite in Desiccated Coconut', '1 x 100 g', 10700),
    ('Metrology in Chemistry', 'Reference Materials', 'PRM 0701 Chlorpyrifos and Phenthoate in Mango', '1 x 20 g', 13550),
    ('Metrology in Chemistry', 'Reference Materials', 'PRM 0901 Ca, Mg and Zn in Drinking Water', '1 x 120 mL', 11000),
    ('Metrology in Chemistry', 'Reference Materials', 'PRM 1001 Co, Mn and Ni in Drinking Water', '1 x 120 mL', 8000),
    ('Metrology in Chemistry', 'Reference Materials', 'PRM 3001 Total Hardness in Drinking Water', '1 x 250 mL', 0)
) AS incoming(calib_type, sample_type, sample_name, range, fee)
WHERE NOT EXISTS (
    SELECT 1
    FROM public.calibration_services existing
    WHERE existing.calib_type = incoming.calib_type
      AND existing.sample_type = incoming.sample_type
      AND existing.sample_name = incoming.sample_name
      AND existing.range = incoming.range
);
