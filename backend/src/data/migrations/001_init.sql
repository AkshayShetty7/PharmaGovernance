CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

CREATE TABLE IF NOT EXISTS products (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name TEXT NOT NULL,
  model TEXT,
  version TEXT,
  product_line TEXT,
  risk_class TEXT,
  markets TEXT,
  current_spec TEXT,
  current_classification TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS changes (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  display_id TEXT UNIQUE, -- e.g. "CHG-1023", for human-facing references
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  change_type TEXT NOT NULL,
  description TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Submit',
  risk TEXT, -- High | Medium | Low, set once analysis completes
  owner TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_changes_product_id ON changes(product_id);
CREATE INDEX IF NOT EXISTS idx_changes_status ON changes(status);

CREATE TABLE IF NOT EXISTS regulatory_snapshots (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  source TEXT NOT NULL, -- openfda | ecfr | eurlex
  payload JSONB NOT NULL,
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_regulatory_snapshots_product_id ON regulatory_snapshots(product_id);

CREATE TABLE IF NOT EXISTS guidance_chunks (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  source_doc TEXT NOT NULL,       -- e.g. "FDA-2017-D-6104", "MDCG 2020-3"
  jurisdiction TEXT,               -- e.g. "FDA", "EU MDR"
  version TEXT,
  chunk_index INT NOT NULL,
  chunk_text TEXT NOT NULL,
  embedding VECTOR(1536),          -- text-embedding-3-small dimensionality
  ingested_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_guidance_chunks_source_doc ON guidance_chunks(source_doc);
-- IVFFlat index for approximate nearest-neighbor search; requires ANALYZE after bulk load.
CREATE INDEX IF NOT EXISTS idx_guidance_chunks_embedding
  ON guidance_chunks USING ivfflat (embedding vector_cosine_ops) WITH (lists = 100);

CREATE TABLE IF NOT EXISTS reports (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  change_id UUID NOT NULL REFERENCES changes(id) ON DELETE CASCADE,
  output JSONB NOT NULL,          -- full ChangeRequestDetail payload
  standards_flags JSONB NOT NULL DEFAULT '[]',
  cited_guidance JSONB NOT NULL DEFAULT '[]',
  reviewed_by TEXT,
  approved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_reports_change_id ON reports(change_id);

CREATE TABLE IF NOT EXISTS audit_log (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  change_id UUID REFERENCES changes(id) ON DELETE SET NULL,
  source TEXT NOT NULL,           -- which repository/service produced this entry
  data_version TEXT,
  detail JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_log_change_id ON audit_log(change_id);
