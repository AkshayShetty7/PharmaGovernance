-- Document review tracking (periodic review of product documents).
--
--  * product_documents.review_cycle: overrides the default review cycle for the
--    document type ('Quarterly' | 'Annual' | 'Biennial' | 'On change').
--    NULL = use the document text (e.g. "reviewed quarterly") or the default for
--    the document type (services/documentReviewService.ts).
--  * product_documents.last_reviewed_on: the last recorded review.
--    NULL = use a review date stated in the document text, if any.
--  * product_documents.review_basis: where last_reviewed_on came from:
--      'manual'  — recorded by a user in the application
--      'assumed' — demo data (seedDocumentReviewDemo.ts); shown as "Demo – assumed"
--  * product_documents.review_note: free text (who reviewed, record number, ...).
--
-- Documents have no expiry. "Due" is last review + cycle; standards-based
-- "Review needed" flags are derived from the document text at read time.
--
-- Run after 017:  npx tsx src/scripts/runMigration.ts 018

ALTER TABLE product_documents ADD COLUMN IF NOT EXISTS review_cycle TEXT;
ALTER TABLE product_documents ADD COLUMN IF NOT EXISTS last_reviewed_on DATE;
ALTER TABLE product_documents ADD COLUMN IF NOT EXISTS review_basis TEXT;
ALTER TABLE product_documents ADD COLUMN IF NOT EXISTS review_note TEXT;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'product_documents_review_cycle_check') THEN
    ALTER TABLE product_documents
      ADD CONSTRAINT product_documents_review_cycle_check
      CHECK (review_cycle IS NULL OR review_cycle IN ('Quarterly', 'Annual', 'Biennial', 'On change'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'product_documents_review_basis_check') THEN
    ALTER TABLE product_documents
      ADD CONSTRAINT product_documents_review_basis_check
      CHECK (review_basis IS NULL OR review_basis IN ('manual', 'assumed'));
  END IF;
END $$;
