-- Compliance Validation: which policy a run was validated against (US FDA or EU MDR),
-- and the device class used for it (US: I/II/III, EU: I/IIa/IIb/III).
--
-- Run after 013:  psql "$DATABASE_URL" -f src/data/migrations/014_compliance_policy.sql

ALTER TABLE compliance_validations
  ADD COLUMN IF NOT EXISTS policy TEXT NOT NULL DEFAULT 'US-FDA';

ALTER TABLE compliance_validations
  ADD COLUMN IF NOT EXISTS device_class TEXT;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'compliance_validations_policy_check') THEN
    ALTER TABLE compliance_validations
      ADD CONSTRAINT compliance_validations_policy_check CHECK (policy IN ('US-FDA', 'EU-MDR'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_compliance_validations_policy
  ON compliance_validations(product_id, policy, created_at DESC);
