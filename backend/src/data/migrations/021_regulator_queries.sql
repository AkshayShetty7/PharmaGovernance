CREATE SEQUENCE IF NOT EXISTS regulator_query_seq;

CREATE TABLE IF NOT EXISTS regulator_queries (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  display_id TEXT NOT NULL UNIQUE
    DEFAULT ('RQ-' || lpad(nextval('regulator_query_seq')::text, 4, '0')),
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,

  mode TEXT NOT NULL CHECK (mode IN ('respond', 'prepare')),
  market TEXT NOT NULL CHECK (market IN ('US', 'EU')),

  title TEXT NOT NULL,
  regulator_reference TEXT,              -- e.g. K-number / notified-body file reference
  received_on DATE,
  due_on DATE,                           -- respond mode: response deadline

  source_file_name TEXT,                 -- uploaded letter (respond mode)
  source_text TEXT,                      -- letter text as uploaded / pasted (respond mode)

  -- Questions and answers:
  -- [{id, n, question, topic, origin: regulator|ai-predicted|manual, rationale,
  --   answer, answerOrigin: ai-generated|edited|null, selfConfidence, grounding, confidence,
  --   citations: [{n, kind, documentId, fileName, docType, excerpt, score}],
  --   reviewed, reviewedAt, answeredAt}]
  items JSONB NOT NULL DEFAULT '[]',

  status TEXT NOT NULL DEFAULT 'Draft' CHECK (status IN ('Draft', 'Saved')),
  saved_by TEXT,
  saved_at TIMESTAMPTZ,
  notes TEXT,

  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT regulator_query_saved_has_name CHECK (
    status <> 'Saved' OR (saved_by IS NOT NULL AND length(trim(saved_by)) > 0 AND saved_at IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_regulator_queries_product
  ON regulator_queries (product_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_regulator_queries_status
  ON regulator_queries (status, updated_at DESC);
