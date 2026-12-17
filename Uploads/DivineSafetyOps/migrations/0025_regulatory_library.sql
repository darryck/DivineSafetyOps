PRAGMA foreign_keys = ON;

ALTER TABLE regulatory_requirements ADD COLUMN canonical_key TEXT;
ALTER TABLE regulatory_requirements ADD COLUMN topic TEXT NOT NULL DEFAULT 'GENERAL';
ALTER TABLE regulatory_requirements ADD COLUMN source_authority TEXT NOT NULL DEFAULT 'OFFICIAL';
ALTER TABLE regulatory_requirements ADD COLUMN source_checked_at TEXT;
ALTER TABLE regulatory_requirements ADD COLUMN source_revision_date TEXT;
ALTER TABLE regulatory_requirements ADD COLUMN library_release TEXT;
ALTER TABLE regulatory_requirements ADD COLUMN library_managed INTEGER NOT NULL DEFAULT 0 CHECK (library_managed IN (0,1));
ALTER TABLE regulatory_requirements ADD COLUMN applicability_rule_json TEXT NOT NULL DEFAULT '{}';
ALTER TABLE regulatory_requirements ADD COLUMN tags_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE regulatory_requirements ADD COLUMN review_status TEXT NOT NULL DEFAULT 'UNREVIEWED' CHECK (review_status IN ('UNREVIEWED','REVIEWED','NEEDS_REVIEW'));
ALTER TABLE regulatory_requirements ADD COLUMN reviewed_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE regulatory_requirements ADD COLUMN reviewed_at TEXT;
ALTER TABLE regulatory_requirements ADD COLUMN last_change_summary TEXT NOT NULL DEFAULT '';

CREATE UNIQUE INDEX IF NOT EXISTS idx_regulatory_requirements_org_canonical
  ON regulatory_requirements(organization_id, canonical_key)
  WHERE canonical_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_regulatory_requirements_library
  ON regulatory_requirements(organization_id, library_managed, review_status, agency, topic);

CREATE TABLE IF NOT EXISTS regulatory_library_releases (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  release_label TEXT NOT NULL,
  verified_on TEXT NOT NULL,
  source_count INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  installed_by_user_id TEXT,
  installed_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (installed_by_user_id) REFERENCES users(id) ON DELETE SET NULL,
  UNIQUE (organization_id, release_label)
);

CREATE TABLE IF NOT EXISTS regulatory_requirement_versions (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  requirement_id TEXT NOT NULL,
  canonical_key TEXT,
  version_label TEXT NOT NULL,
  source_checked_at TEXT,
  source_revision_date TEXT,
  snapshot_json TEXT NOT NULL,
  change_summary TEXT NOT NULL DEFAULT '',
  created_by_user_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (requirement_id) REFERENCES regulatory_requirements(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_regulatory_versions_requirement
  ON regulatory_requirement_versions(requirement_id, created_at DESC);

CREATE TABLE IF NOT EXISTS regulatory_change_alerts (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  requirement_id TEXT,
  canonical_key TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'NOTICE' CHECK (severity IN ('INFO','NOTICE','IMPORTANT')),
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','ACCEPTED','DISMISSED')),
  current_version_label TEXT,
  proposed_version_label TEXT NOT NULL,
  summary TEXT NOT NULL,
  proposed_snapshot_json TEXT NOT NULL,
  detected_at TEXT NOT NULL DEFAULT (datetime('now')),
  reviewed_by_user_id TEXT,
  reviewed_at TEXT,
  review_notes TEXT NOT NULL DEFAULT '',
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (requirement_id) REFERENCES regulatory_requirements(id) ON DELETE CASCADE,
  FOREIGN KEY (reviewed_by_user_id) REFERENCES users(id) ON DELETE SET NULL,
  UNIQUE (organization_id, canonical_key, proposed_version_label)
);
CREATE INDEX IF NOT EXISTS idx_regulatory_change_alerts_open
  ON regulatory_change_alerts(organization_id, status, detected_at DESC);

CREATE TABLE IF NOT EXISTS regulatory_review_events (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  requirement_id TEXT NOT NULL,
  reviewer_user_id TEXT NOT NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('CONFIRMED','NEEDS_REVISION','RETIRED')),
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (requirement_id) REFERENCES regulatory_requirements(id) ON DELETE CASCADE,
  FOREIGN KEY (reviewer_user_id) REFERENCES users(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_regulatory_reviews_requirement
  ON regulatory_review_events(requirement_id, created_at DESC);

CREATE TABLE IF NOT EXISTS regulatory_jurisdiction_overlays (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  facility_id TEXT NOT NULL,
  authority TEXT NOT NULL,
  jurisdiction_code TEXT NOT NULL,
  coverage_type TEXT NOT NULL CHECK (coverage_type IN ('FEDERAL_OSHA','STATE_PLAN_PRIVATE_PUBLIC','STATE_PLAN_PUBLIC_ONLY','NON_US_REVIEW')),
  source_url TEXT NOT NULL,
  review_required INTEGER NOT NULL DEFAULT 0 CHECK (review_required IN (0,1)),
  notes TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE CASCADE,
  UNIQUE (organization_id, facility_id, authority)
);
CREATE INDEX IF NOT EXISTS idx_regulatory_overlays_org
  ON regulatory_jurisdiction_overlays(organization_id, facility_id, review_required);
