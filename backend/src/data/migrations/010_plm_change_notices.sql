-- Change notices received from PLM (Windchill or any PLM that posts to the
-- intake endpoint). A notice becomes a change request when RA starts the
-- regulatory assessment (or automatically, when the auto-assess setting is on).

CREATE TABLE IF NOT EXISTS plm_change_notices (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  source TEXT NOT NULL,                -- mock-windchill | webhook | windchill
  external_id TEXT NOT NULL,           -- the PLM number, e.g. ECN-2026-0142
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  reason TEXT,
  category TEXT,                       -- Material | Supplier | Design | Software | Labeling | ...
  plm_state TEXT,                      -- lifecycle state in PLM, e.g. "Under Review"
  requested_by TEXT,
  need_date DATE,
  affected_items JSONB NOT NULL DEFAULT '[]', -- [{partNumber, name, fromRevision, toRevision, change}]
  raw JSONB,                           -- original payload, kept for the audit trail
  product_id UUID REFERENCES products(id) ON DELETE SET NULL,  -- resolved from the affected part numbers
  product_match JSONB,                 -- how the product was matched (evidence, candidates)
  change_id UUID REFERENCES changes(id) ON DELETE SET NULL,     -- set once the assessment starts
  intake_status TEXT NOT NULL DEFAULT 'New', -- New | Starting | Linked | Failed
  intake_error TEXT,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (source, external_id)
);

CREATE INDEX IF NOT EXISTS idx_plm_change_notices_change_id ON plm_change_notices(change_id);
CREATE INDEX IF NOT EXISTS idx_plm_change_notices_received ON plm_change_notices(received_at DESC);

-- Small key/value store for app settings (e.g. plm.autoAssess).
CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
