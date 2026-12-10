CREATE TABLE IF NOT EXISTS product_skus (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  sku_code TEXT NOT NULL,
  name TEXT NOT NULL,
  variant_group TEXT,                 -- e.g. "Adult" / "Paediatric" — used to group the matrix
  attributes JSONB NOT NULL DEFAULT '{}',
  parts TEXT[] NOT NULL DEFAULT '{}', -- BOM part numbers used by this SKU
  source TEXT NOT NULL DEFAULT 'demo', -- demo | import | plm
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (product_id, sku_code)
);
CREATE INDEX IF NOT EXISTS idx_product_skus_product ON product_skus(product_id);
CREATE INDEX IF NOT EXISTS idx_product_skus_parts ON product_skus USING GIN (parts);

CREATE TABLE IF NOT EXISTS sku_registrations (
  sku_id UUID NOT NULL REFERENCES product_skus(id) ON DELETE CASCADE,
  country_code TEXT NOT NULL,
  registration_ref TEXT,
  status TEXT NOT NULL DEFAULT 'Active',
  PRIMARY KEY (sku_id, country_code)
);
CREATE INDEX IF NOT EXISTS idx_sku_registrations_country ON sku_registrations(country_code);

CREATE TABLE IF NOT EXISTS change_skus (
  change_id UUID NOT NULL REFERENCES changes(id) ON DELETE CASCADE,
  sku_id UUID NOT NULL REFERENCES product_skus(id) ON DELETE CASCADE,
  match_source TEXT NOT NULL,          -- part-match | whole-product | manual
  matched_parts TEXT[] NOT NULL DEFAULT '{}',
  excluded BOOLEAN NOT NULL DEFAULT false, -- RA removed it from scope
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (change_id, sku_id)
);
CREATE INDEX IF NOT EXISTS idx_change_skus_change ON change_skus(change_id);
