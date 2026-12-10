-- "Delete" from the UI archives a change request instead of destroying it:
-- the change, its AI report and its audit trail are kept (regulatory records),
-- it is just hidden from lists, the sidebar, dashboard and reports.
ALTER TABLE changes ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ;

CREATE OR REPLACE VIEW active_changes AS
  SELECT * FROM changes WHERE archived_at IS NULL;
