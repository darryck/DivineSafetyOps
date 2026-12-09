PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS regulatory_requirements (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  agency TEXT NOT NULL,
  jurisdiction TEXT NOT NULL DEFAULT 'FEDERAL',
  citation TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  source_url TEXT,
  effective_date TEXT,
  version_label TEXT NOT NULL DEFAULT 'Current',
  recurrence_type TEXT NOT NULL DEFAULT 'ANNUAL' CHECK (recurrence_type IN (
    'ONE_TIME','WEEKLY','MONTHLY','QUARTERLY','SEMIANNUAL','ANNUAL','CUSTOM_DAYS'
  )),
  recurrence_interval INTEGER NOT NULL DEFAULT 1 CHECK (recurrence_interval >= 1 AND recurrence_interval <= 3650),
  evidence_required INTEGER NOT NULL DEFAULT 1 CHECK (evidence_required IN (0,1)),
  evidence_description TEXT NOT NULL DEFAULT '',
  applicability_question TEXT NOT NULL DEFAULT '',
  default_priority TEXT NOT NULL DEFAULT 'MEDIUM' CHECK (default_priority IN ('LOW','MEDIUM','HIGH','CRITICAL')),
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  starter_key TEXT,
  created_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE RESTRICT,
  UNIQUE (organization_id, starter_key)
);

CREATE INDEX IF NOT EXISTS idx_regulatory_requirements_org
  ON regulatory_requirements(organization_id, active, agency, citation);

CREATE TABLE IF NOT EXISTS compliance_profiles (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  facility_id TEXT NOT NULL,
  naics_code TEXT,
  employee_count INTEGER CHECK (employee_count IS NULL OR employee_count >= 0),
  attributes_json TEXT NOT NULL DEFAULT '{}',
  notes TEXT NOT NULL DEFAULT '',
  updated_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE CASCADE,
  FOREIGN KEY (updated_by_user_id) REFERENCES users(id) ON DELETE RESTRICT,
  UNIQUE (organization_id, facility_id)
);

CREATE TABLE IF NOT EXISTS requirement_applicability (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  facility_id TEXT NOT NULL,
  requirement_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING_REVIEW' CHECK (status IN ('PENDING_REVIEW','APPLICABLE','NOT_APPLICABLE')),
  rationale TEXT NOT NULL DEFAULT '',
  start_date TEXT,
  assigned_to_user_id TEXT,
  reviewed_by_user_id TEXT,
  reviewed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE CASCADE,
  FOREIGN KEY (requirement_id) REFERENCES regulatory_requirements(id) ON DELETE CASCADE,
  FOREIGN KEY (assigned_to_user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (reviewed_by_user_id) REFERENCES users(id) ON DELETE SET NULL,
  UNIQUE (organization_id, facility_id, requirement_id)
);

CREATE INDEX IF NOT EXISTS idx_requirement_applicability_org_status
  ON requirement_applicability(organization_id, status, facility_id);

CREATE TABLE IF NOT EXISTS compliance_instances (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  facility_id TEXT NOT NULL,
  requirement_id TEXT NOT NULL,
  applicability_id TEXT NOT NULL,
  task_id TEXT NOT NULL UNIQUE,
  assigned_to_user_id TEXT,
  due_date TEXT NOT NULL,
  period_label TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','IN_PROGRESS','COMPLETED','VERIFIED','SKIPPED')),
  evidence_notes TEXT NOT NULL DEFAULT '',
  completed_at TEXT,
  completed_by_user_id TEXT,
  verified_at TEXT,
  verified_by_user_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE CASCADE,
  FOREIGN KEY (requirement_id) REFERENCES regulatory_requirements(id) ON DELETE CASCADE,
  FOREIGN KEY (applicability_id) REFERENCES requirement_applicability(id) ON DELETE CASCADE,
  FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE,
  FOREIGN KEY (assigned_to_user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (completed_by_user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (verified_by_user_id) REFERENCES users(id) ON DELETE SET NULL,
  UNIQUE (applicability_id, due_date)
);

CREATE INDEX IF NOT EXISTS idx_compliance_instances_org_due
  ON compliance_instances(organization_id, due_date, status);
CREATE INDEX IF NOT EXISTS idx_compliance_instances_facility_due
  ON compliance_instances(facility_id, due_date, status);

CREATE TABLE IF NOT EXISTS compliance_instance_events (
  id TEXT PRIMARY KEY,
  compliance_instance_id TEXT NOT NULL,
  organization_id TEXT NOT NULL,
  user_id TEXT,
  event_type TEXT NOT NULL,
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (compliance_instance_id) REFERENCES compliance_instances(id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_compliance_instance_events_instance
  ON compliance_instance_events(compliance_instance_id, created_at ASC);

CREATE TABLE IF NOT EXISTS compliance_instance_attachments (
  id TEXT PRIMARY KEY,
  compliance_instance_id TEXT NOT NULL,
  organization_id TEXT NOT NULL,
  object_key TEXT NOT NULL UNIQUE,
  file_name TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  uploaded_by_user_id TEXT,
  uploaded_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (compliance_instance_id) REFERENCES compliance_instances(id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (uploaded_by_user_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_compliance_instance_attachments_instance
  ON compliance_instance_attachments(compliance_instance_id, uploaded_at ASC);
