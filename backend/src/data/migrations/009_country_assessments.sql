CREATE TABLE IF NOT EXISTS country_assessments (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  change_id UUID NOT NULL REFERENCES changes(id) ON DELETE CASCADE,
  country_code TEXT NOT NULL,          -- US | EU | CA | UK | AU | JP (see utils/countries.ts)
  authority TEXT NOT NULL,
  impact TEXT NOT NULL DEFAULT 'Not assessed',
  impact_source TEXT NOT NULL DEFAULT 'none', -- ai | manual | none
  assessment_level TEXT,               -- High | Medium | Low
  pathway TEXT,
  rationale TEXT,
  status TEXT NOT NULL DEFAULT 'Not started', -- Not started | In progress | Complete
  planned_start DATE,
  prep_days INT CHECK (prep_days IS NULL OR prep_days BETWEEN 0 AND 3650),
  ha_approval_days INT CHECK (ha_approval_days IS NULL OR ha_approval_days BETWEEN 0 AND 3650),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (change_id, country_code)
);

CREATE INDEX IF NOT EXISTS idx_country_assessments_change_id ON country_assessments(change_id);
CREATE INDEX IF NOT EXISTS idx_country_assessments_country_impact ON country_assessments(country_code, impact);

CREATE TABLE IF NOT EXISTS ra_actions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  assessment_id UUID NOT NULL REFERENCES country_assessments(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  action_type TEXT,                    -- e.g. Submission, Notification, Documentation, Internal
  owner TEXT,
  due_date DATE,
  status TEXT NOT NULL DEFAULT 'Not started', -- Not started | In progress | Complete | Not needed
  notes TEXT,
  source TEXT NOT NULL DEFAULT 'manual', -- ai | manual
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ra_actions_assessment_id ON ra_actions(assessment_id);
