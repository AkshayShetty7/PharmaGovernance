-- Product dossier: the product knowledge the AI needs beyond name/model/class.
--   * regulatory identifiers on the product, so openFDA lookups hit the exact
--     records instead of fuzzy-matching on the product name
--   * BOM line items (imported from a spreadsheet today; from PLM later)
--   * certificates / approvals (CE, notified-body, ISO 13485, test certs, ...)
--   * technical documentation, chunked + embedded for semantic search
-- Original file bytes are not stored; we keep extracted text + sha256.

ALTER TABLE products ADD COLUMN IF NOT EXISTS fda_product_code TEXT;       -- e.g. "DSA"
ALTER TABLE products ADD COLUMN IF NOT EXISTS fda_submission_numbers TEXT; -- comma-separated, e.g. "K123456, P030047"
ALTER TABLE products ADD COLUMN IF NOT EXISTS udi_di TEXT;                 -- primary UDI-DI / Basic UDI-DI

CREATE TABLE IF NOT EXISTS product_bom_items (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  line_no INT NOT NULL,
  part_number TEXT,
  description TEXT,
  manufacturer TEXT,
  supplier TEXT,
  material TEXT,
  quantity TEXT,
  unit TEXT,
  rohs TEXT,
  reach TEXT,
  extra JSONB NOT NULL DEFAULT '{}',   -- any unmapped spreadsheet columns
  source_file TEXT NOT NULL,
  source_hash TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'upload', -- upload | plm
  imported_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_product_bom_items_product_id ON product_bom_items(product_id);

CREATE TABLE IF NOT EXISTS product_certificates (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  cert_type TEXT NOT NULL,          -- e.g. "EU MDR CE certificate", "ISO 13485", "FDA 510(k)", "Test report"
  authority TEXT,                   -- issuer / notified body / regulator
  cert_number TEXT,
  issued_on DATE,
  expires_on DATE,
  status TEXT NOT NULL DEFAULT 'Active', -- Active | Expired | Suspended | Withdrawn
  notes TEXT,
  file_name TEXT,
  file_hash TEXT,
  extracted_text TEXT,
  source TEXT NOT NULL DEFAULT 'manual', -- manual | upload | eudamed | rim
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_product_certificates_product_id ON product_certificates(product_id);

CREATE TABLE IF NOT EXISTS product_documents (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  doc_type TEXT NOT NULL,           -- e.g. "Technical file", "Design spec", "Risk management", "IFU"
  file_name TEXT NOT NULL,
  file_kind TEXT NOT NULL,
  size_bytes INT NOT NULL,
  file_hash TEXT NOT NULL,
  text_truncated BOOLEAN NOT NULL DEFAULT false,
  chunk_count INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_product_documents_product_id ON product_documents(product_id);

CREATE TABLE IF NOT EXISTS product_document_chunks (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  document_id UUID NOT NULL REFERENCES product_documents(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  chunk_index INT NOT NULL,
  chunk_text TEXT NOT NULL,
  embedding VECTOR(1536)            -- same model/dimension as guidance_chunks
);
CREATE INDEX IF NOT EXISTS idx_product_document_chunks_product_id ON product_document_chunks(product_id);
