
INSERT INTO products (name, model, version, product_line, risk_class, markets,
                      current_spec, current_classification, fda_product_code)
SELECT v.* FROM (VALUES
  ('Cardiac Monitor (Demo)', 'CM-220', 'v2.2.1', 'Patient Monitoring', 'Class II', 'US, EU',
   'Continuous ECG and heart-rate monitoring with rate alarms. Li-ion battery 7.4 V / 2200 mAh, 8 h runtime, USB-C charging. Hospital use.',
   'FDA: Class II, 21 CFR 870.2300 (product code DRT).', 'DRT'),
  ('Pulse Oximeter (Demo)', 'PO-150', 'v1.4.0', 'Patient Monitoring', 'Class II', 'US, EU',
   'Fingertip SpO2 and pulse-rate measurement, reusable clip sensor, 2x AAA batteries.',
   'FDA: Class II, 21 CFR 870.2700 (product code DQA).', 'DQA'),
  ('Infusion Pump (Demo)', 'IP-410', 'v1.8.0', 'Therapeutic Devices', 'Class II', 'US, EU',
   'Volumetric infusion pump, 0.1–999 mL/h, occlusion and air-in-line alarms, drug library software.',
   'FDA: Class II, 21 CFR 880.5725 (product code FRN).', 'FRN'),
  ('ICU Ventilator (Demo)', 'VT-500', 'v3.1.2', 'Respiratory Care', 'Class II', 'US, EU',
   'Continuous ventilator for facility use, invasive and non-invasive modes, internal backup battery.',
   'FDA: Class II, 21 CFR 868.5895 (product code CBK).', 'CBK')
) AS v(name, model, version, product_line, risk_class, markets, current_spec, current_classification, fda_product_code)
WHERE NOT EXISTS (SELECT 1 FROM products p WHERE p.name = v.name);
