-- 1) Display IDs (CHG-1001, ...) come from a sequence instead of count(*),
--    so two submissions at the same time can't get the same number.
CREATE SEQUENCE IF NOT EXISTS change_display_seq;

-- Continue after the highest existing CHG-number (or from 1001 on an empty DB).
-- Safe to re-run: it only ever moves the sequence forward to the current max.
SELECT setval(
  'change_display_seq',
  GREATEST(
    1000,
    (SELECT COALESCE(MAX(substring(display_id FROM '^CHG-(\d+)$')::INT), 1000) FROM changes),
    (SELECT last_value FROM change_display_seq)
  ),
  true
);

-- 2) Analysis runs in the background. A change is saved first with status
--    'Analysing'; if the AI step fails it becomes 'Analysis Failed' and the
--    error is kept here so the UI can show it and offer a retry.
ALTER TABLE changes ADD COLUMN IF NOT EXISTS analysis_error TEXT;

-- 3) Remember whether the change type was picked by the user or by the AI,
--    so a re-analysis re-classifies AI-picked types but keeps user choices.
ALTER TABLE changes ADD COLUMN IF NOT EXISTS change_type_auto BOOLEAN NOT NULL DEFAULT false;
