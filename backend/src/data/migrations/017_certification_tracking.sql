-- Certification tracking (registrations / certifications by geography) and
-- renewal / recertification reassessment.
--
--  * product_certificates.country_code: the geography a certificate / registration
--    applies to (US, EU, UK, CH, CA, AU, JP, BR, CN, IN — see utils/countries.ts),
--    or 'GLOBAL' for QMS certificates such as ISO 13485. NULL = not a market
--    registration (e.g. a test report) and therefore not tracked.
--  * product_certificates.renewal_pathway: set per certificate by Regulatory Affairs.
--    The application does not infer it.
--  * compliance_validations.certificate_id / purpose: a Compliance Validation run can be
--    linked to the certificate it was run for. A renewal reassessment is an ordinary
--    Compliance Validation run with purpose = 'renewal-reassessment'.
--  * app_settings 'certification.thresholds': windows used to derive Expiring Soon and
--    Renewal / Recertification Due.
--
-- Run after 016:  psql "$DATABASE_URL" -f src/data/migrations/017_certification_tracking.sql

ALTER TABLE product_certificates ADD COLUMN IF NOT EXISTS country_code TEXT;
ALTER TABLE product_certificates ADD COLUMN IF NOT EXISTS renewal_pathway TEXT;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'product_certificates_renewal_pathway_check') THEN
    ALTER TABLE product_certificates
      ADD CONSTRAINT product_certificates_renewal_pathway_check
      CHECK (renewal_pathway IS NULL OR renewal_pathway IN ('Renewal', 'Recertification', 'Resubmission', 'None'));
  END IF;
END $$;

-- Backfill geography for existing rows from the certificate type (same rule as
-- inferCertificateCountry() in the backend). Other types stay NULL (not tracked).
UPDATE product_certificates SET country_code = 'US'
 WHERE country_code IS NULL AND cert_type ~* '^FDA ';
UPDATE product_certificates SET country_code = 'EU'
 WHERE country_code IS NULL AND cert_type ~* '^EU (MDR|IVDR|MDD)';
UPDATE product_certificates SET country_code = 'GLOBAL'
 WHERE country_code IS NULL AND cert_type ~* 'ISO 13485';

CREATE INDEX IF NOT EXISTS idx_product_certificates_country
  ON product_certificates(country_code, expires_on);

ALTER TABLE compliance_validations
  ADD COLUMN IF NOT EXISTS certificate_id UUID REFERENCES product_certificates(id) ON DELETE SET NULL;
ALTER TABLE compliance_validations
  ADD COLUMN IF NOT EXISTS purpose TEXT NOT NULL DEFAULT 'validation';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'compliance_validations_purpose_check') THEN
    ALTER TABLE compliance_validations
      ADD CONSTRAINT compliance_validations_purpose_check
      CHECK (purpose IN ('validation', 'renewal-reassessment'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_compliance_validations_certificate
  ON compliance_validations(certificate_id, created_at DESC);

INSERT INTO app_settings (key, value)
VALUES ('certification.thresholds', '{"expiringSoonDays": 90, "renewalDueDays": 180}'::jsonb)
ON CONFLICT (key) DO NOTHING;
