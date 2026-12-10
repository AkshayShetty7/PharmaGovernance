BEGIN;

CREATE TEMP TABLE demo_part_renames (model TEXT, old_pn TEXT, new_pn TEXT, new_desc TEXT) ON COMMIT DROP;
INSERT INTO demo_part_renames VALUES
  ('IP-410', 'IP-PRS-03',  'STK-PRS-200', 'Piezo-resistive pressure / force sensor STK-PRS-200 (downstream occlusion)'),
  ('BP-300', 'BP-PRS-04',  'STK-PRS-200', 'Piezo-resistive pressure / force sensor STK-PRS-200 (cuff pressure)'),
  ('IN-60',  'IN-OCC-04',  'STK-PRS-200', 'Piezo-resistive pressure / force sensor STK-PRS-200 (occlusion force)'),
  ('SP-210', 'SP-FRC-04',  'STK-PRS-200', 'Piezo-resistive pressure / force sensor STK-PRS-200 (plunger force)'),
  ('IP-410', 'IP-BAT-05',  'CP-LI-18650', NULL),
  ('VT-500', 'VT-BAT-05',  'CP-LI-18650', NULL),
  ('US-700', 'US-BAT-06',  'CP-LI-18650', NULL),
  ('SP-210', 'SP-BAT-06',  'CP-LI-18650', NULL),
  ('IP-410', 'IP-WIFI-06', 'RN-WIFI-24',  'Wi-Fi module RN-WIFI-24, 802.11 b/g/n'),
  ('US-700', 'US-WIFI-07', 'RN-WIFI-24',  'Wi-Fi module RN-WIFI-24, 802.11 b/g/n'),
  ('BP-300', 'BP-BLE-05',  'RN-BLE-52',   'BLE 5.2 module RN-BLE-52'),
  ('IN-60',  'IN-BLE-05',  'RN-BLE-52',   'BLE 5.2 module RN-BLE-52');

-- One rename at a time: a SKU, a text passage or a PLM notice can contain several renamed parts.
DO $$
DECLARE r RECORD;
BEGIN
  FOR r IN
    SELECT p.id AS product_id, d.old_pn, d.new_pn, d.new_desc
      FROM demo_part_renames d
      JOIN products p ON p.model = d.model AND p.name LIKE '%(Demo)'
  LOOP
    -- BOM line
    UPDATE product_bom_items b
       SET part_number = r.new_pn,
           description = COALESCE(r.new_desc,
                           CASE WHEN b.description LIKE '%CP-LI-18650%' THEN b.description
                                ELSE b.description || ' (CellPower 18650 cells, CP-LI-18650)' END)
     WHERE b.product_id = r.product_id AND b.part_number = r.old_pn;

    -- SKU part lists
    UPDATE product_skus s
       SET parts = array_replace(s.parts, r.old_pn, r.new_pn)
     WHERE s.product_id = r.product_id AND r.old_pn = ANY(s.parts);

    -- Changes already linked to those SKUs
    UPDATE change_skus cs
       SET matched_parts = array_replace(cs.matched_parts, r.old_pn, r.new_pn)
      FROM product_skus s
     WHERE cs.sku_id = s.id AND s.product_id = r.product_id AND r.old_pn = ANY(cs.matched_parts);

    -- Technical-file text (embeddings are left as they are; mentions are found by text)
    UPDATE product_document_chunks c
       SET chunk_text = regexp_replace(c.chunk_text, '(^|[^A-Z0-9-])' || r.old_pn || '($|[^A-Z0-9])', '\1' || r.new_pn || '\2', 'g')
     WHERE c.product_id = r.product_id AND c.chunk_text LIKE '%' || r.old_pn || '%';

    -- PLM change notices (mock Windchill)
    UPDATE plm_change_notices n
       SET description = replace(n.description, r.old_pn, r.new_pn),
           affected_items = replace(n.affected_items::text, '"' || r.old_pn || '"', '"' || r.new_pn || '"')::jsonb
     WHERE (n.product_id = r.product_id OR n.product_id IS NULL)
       AND (n.description LIKE '%' || r.old_pn || '%' OR n.affected_items::text LIKE '%"' || r.old_pn || '"%');
  END LOOP;
END $$;

COMMIT;
