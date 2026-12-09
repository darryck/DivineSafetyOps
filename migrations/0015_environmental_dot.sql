PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS environmental_programs (
  id TEXT PRIMARY KEY,
  public_id TEXT NOT NULL UNIQUE,
  organization_id TEXT NOT NULL,
  facility_id TEXT NOT NULL,
  program_type TEXT NOT NULL CHECK (program_type IN ('TIER_II','TRI','SPCC','SWPPP','RCRA','AIR_EMISSIONS','WATER','VOC','DOT','OTHER')),
  title TEXT NOT NULL,
  authority TEXT NOT NULL DEFAULT '',
  permit_number TEXT NOT NULL DEFAULT '',
  applicability_status TEXT NOT NULL DEFAULT 'PENDING_REVIEW' CHECK (applicability_status IN ('PENDING_REVIEW','APPLICABLE','NOT_APPLICABLE')),
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','INACTIVE')),
  owner_user_id TEXT,
  review_due_date TEXT,
  notes TEXT NOT NULL DEFAULT '',
  created_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE CASCADE,
  FOREIGN KEY (owner_user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_environmental_programs_org_facility ON environmental_programs(organization_id, facility_id, program_type, status);
CREATE INDEX IF NOT EXISTS idx_environmental_programs_review ON environmental_programs(organization_id, applicability_status, review_due_date);

CREATE TABLE IF NOT EXISTS environmental_obligations (
  id TEXT PRIMARY KEY,
  public_id TEXT NOT NULL UNIQUE,
  organization_id TEXT NOT NULL,
  facility_id TEXT NOT NULL,
  program_id TEXT NOT NULL,
  title TEXT NOT NULL,
  obligation_type TEXT NOT NULL CHECK (obligation_type IN ('FILING','INSPECTION','SAMPLING','REPORTING','RECORDKEEPING','TRAINING','OTHER')),
  citation TEXT NOT NULL DEFAULT '',
  authority TEXT NOT NULL DEFAULT '',
  recurrence_type TEXT NOT NULL DEFAULT 'ANNUAL' CHECK (recurrence_type IN ('ONE_TIME','WEEKLY','MONTHLY','QUARTERLY','SEMIANNUAL','ANNUAL','CUSTOM_DAYS')),
  custom_days INTEGER,
  first_due_date TEXT NOT NULL,
  evidence_required INTEGER NOT NULL DEFAULT 1 CHECK (evidence_required IN (0,1)),
  assigned_to_user_id TEXT,
  priority TEXT NOT NULL DEFAULT 'MEDIUM' CHECK (priority IN ('LOW','MEDIUM','HIGH','CRITICAL')),
  instructions TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  created_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE CASCADE,
  FOREIGN KEY (program_id) REFERENCES environmental_programs(id) ON DELETE CASCADE,
  FOREIGN KEY (assigned_to_user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_environmental_obligations_program ON environmental_obligations(program_id, active, first_due_date);
CREATE INDEX IF NOT EXISTS idx_environmental_obligations_org_due ON environmental_obligations(organization_id, active, first_due_date);

CREATE TABLE IF NOT EXISTS environmental_instances (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  obligation_id TEXT NOT NULL,
  task_id TEXT NOT NULL UNIQUE,
  due_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','IN_PROGRESS','COMPLETED','VERIFIED','SKIPPED')),
  completion_notes TEXT NOT NULL DEFAULT '',
  completed_at TEXT,
  completed_by_user_id TEXT,
  verified_at TEXT,
  verified_by_user_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (obligation_id, due_date),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (obligation_id) REFERENCES environmental_obligations(id) ON DELETE CASCADE,
  FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE,
  FOREIGN KEY (completed_by_user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (verified_by_user_id) REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_environmental_instances_org_status ON environmental_instances(organization_id, status, due_date);

CREATE TABLE IF NOT EXISTS environmental_evidence (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  instance_id TEXT NOT NULL,
  object_key TEXT NOT NULL,
  file_name TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  uploaded_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (instance_id) REFERENCES environmental_instances(id) ON DELETE CASCADE,
  FOREIGN KEY (uploaded_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_environmental_evidence_instance ON environmental_evidence(instance_id, created_at);

CREATE TABLE IF NOT EXISTS environmental_records (
  id TEXT PRIMARY KEY,
  public_id TEXT NOT NULL UNIQUE,
  organization_id TEXT NOT NULL,
  facility_id TEXT NOT NULL,
  program_id TEXT NOT NULL,
  record_type TEXT NOT NULL CHECK (record_type IN ('SAMPLE','INSPECTION','SUBMISSION','WASTE_SHIPMENT','MANIFEST','EMISSION_READING','WATER_READING','VOC_READING','DOT_SHIPMENT','OTHER')),
  record_date TEXT NOT NULL,
  parameter TEXT NOT NULL DEFAULT '',
  numeric_value REAL,
  unit TEXT NOT NULL DEFAULT '',
  quantity REAL,
  quantity_unit TEXT NOT NULL DEFAULT '',
  reference_number TEXT NOT NULL DEFAULT '',
  counterparty TEXT NOT NULL DEFAULT '',
  result_status TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE CASCADE,
  FOREIGN KEY (program_id) REFERENCES environmental_programs(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_environmental_records_program_date ON environmental_records(program_id, record_date DESC);
CREATE INDEX IF NOT EXISTS idx_environmental_records_org_type ON environmental_records(organization_id, record_type, record_date DESC);

CREATE TABLE IF NOT EXISTS environmental_record_attachments (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  record_id TEXT NOT NULL,
  object_key TEXT NOT NULL,
  file_name TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  uploaded_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (record_id) REFERENCES environmental_records(id) ON DELETE CASCADE,
  FOREIGN KEY (uploaded_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_environmental_record_attachments_record ON environmental_record_attachments(record_id, created_at);

CREATE TABLE IF NOT EXISTS environmental_events (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  program_id TEXT,
  obligation_id TEXT,
  instance_id TEXT,
  record_id TEXT,
  user_id TEXT,
  event_type TEXT NOT NULL,
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (program_id) REFERENCES environmental_programs(id) ON DELETE CASCADE,
  FOREIGN KEY (obligation_id) REFERENCES environmental_obligations(id) ON DELETE CASCADE,
  FOREIGN KEY (instance_id) REFERENCES environmental_instances(id) ON DELETE CASCADE,
  FOREIGN KEY (record_id) REFERENCES environmental_records(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_environmental_events_program ON environmental_events(program_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_environmental_events_instance ON environmental_events(instance_id, created_at);
