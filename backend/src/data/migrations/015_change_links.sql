-- Component dependency: a change to a shared part can create linked change requests
-- for the other products that use the same part. One row per (original → linked) pair.
--
-- Run:  psql "$DATABASE_URL" -f src/data/migrations/015_change_links.sql

CREATE TABLE IF NOT EXISTS change_links (
  parent_change_id UUID NOT NULL REFERENCES changes(id) ON DELETE CASCADE,
  child_change_id  UUID NOT NULL REFERENCES changes(id) ON DELETE CASCADE,
  reason TEXT NOT NULL DEFAULT 'shared-part',      -- shared-part (only kind for now)
  parts TEXT[] NOT NULL DEFAULT '{}',              -- shared part numbers that caused the link
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (parent_change_id, child_change_id),
  CHECK (parent_change_id <> child_change_id)
);

CREATE INDEX IF NOT EXISTS idx_change_links_child ON change_links(child_change_id);

-- Fast "where used" lookups across all products (part numbers compared without case/spaces/dashes).
CREATE INDEX IF NOT EXISTS idx_bom_part_norm
  ON product_bom_items ((regexp_replace(upper(part_number), '[^A-Z0-9]', '', 'g')));
