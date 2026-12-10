-- Compliance Validation: an existing product's documents checked against current
-- FDA requirements (live eCFR + openFDA, local FDA guidance set, standards by version).
--
-- One row per validation run. A run is stored as 'Draft' as soon as it finishes,
-- so nothing is lost if the page is closed. Clicking "Save" asks for the person's
-- name and turns it into a 'Saved' report (saved_by + saved_at).
--
-- Run with:  psql "$DATABASE_URL" -f src/data/migrations/013_compliance_validations.sql

CREATE TABLE IF NOT EXISTS compliance_validations (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,

  status TEXT NOT NULL DEFAULT 'Draft'
    CHECK (status IN ('Draft', 'Saved')),
  overall_status TEXT NOT NULL
    CHECK (overall_status IN ('Compliant', 'Gaps found', 'Needs review')),

  -- Device profile used to build the required-document checklist
  -- e.g. {"hasSoftware": true, "isSterile": false, "patientContact": true, ...}
  characteristics JSONB NOT NULL DEFAULT '{}',

  -- Required documents and whether a file was found for each:
  -- [{key, label, required, status: present|missing|not-applicable, files[], basis}]
  checklist JSONB NOT NULL DEFAULT '[]',

  -- Requirement-by-requirement results:
  -- [{id, area, requirement, citation, status, rationale, requiredUpdate, sourceIds[], verified}]
  findings JSONB NOT NULL DEFAULT '[]',

  -- Standards cited in the files vs the reference version list:
  -- [{standard, cited[], expected, status: current|outdated|not-cited, files[]}]
  standards JSONB NOT NULL DEFAULT '[]',

  -- Citations shown next to findings: [{id: "S1", kind, title, url, excerpt}]
  sources JSONB NOT NULL DEFAULT '[]',

  -- Snapshot of the live data used (eCFR sections with as-of date, openFDA records,
  -- lookups that failed) so the report stays auditable after regulations change.
  live_data JSONB NOT NULL DEFAULT '{}',

  -- Counts for the header tiles: {met, partial, notMet, notAssessable, missingFiles, ...}
  summary JSONB NOT NULL DEFAULT '{}',

  saved_by TEXT,                         -- person's name, asked for when "Save" is clicked
  saved_at TIMESTAMPTZ,
  notes TEXT,                            -- optional comment entered with the save
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

  -- A saved report must say who saved it and when.
  CONSTRAINT compliance_saved_has_name CHECK (
    status <> 'Saved' OR (saved_by IS NOT NULL AND length(trim(saved_by)) > 0 AND saved_at IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_compliance_validations_product
  ON compliance_validations(product_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_compliance_validations_status
  ON compliance_validations(status);
