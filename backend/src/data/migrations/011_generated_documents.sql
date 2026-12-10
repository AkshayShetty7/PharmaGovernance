CREATE TABLE IF NOT EXISTS product_content_blocks (
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  block_key TEXT NOT NULL,              -- device_description | intended_use | software | users_environment
  content TEXT NOT NULL,
  source TEXT NOT NULL,                 -- ai-extracted | edited
  source_hash TEXT,                     -- sha256 of the technical-file text it was extracted from
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (product_id, block_key)
);

CREATE TABLE IF NOT EXISTS generated_documents (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  change_id UUID NOT NULL REFERENCES changes(id) ON DELETE CASCADE,
  doc_type TEXT NOT NULL,               -- cep | cer | td-summary | rmf | sscp | psur | pms-plan | pms-report | pmcf-plan | pmcf-report | lit-protocol | lit-report
  version INT NOT NULL,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  origin TEXT NOT NULL,                 -- ai-generated | edited
  block_hashes JSONB NOT NULL DEFAULT '{}', -- {block_key: sha256} of the shared blocks used
  report_id UUID,                       -- AI assessment the document was built from
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (change_id, doc_type, version)
);

CREATE INDEX IF NOT EXISTS idx_generated_documents_change ON generated_documents(change_id, doc_type);
