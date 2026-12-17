PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS jsa_templates (
  id TEXT PRIMARY KEY,
  public_id TEXT NOT NULL UNIQUE,
  organization_id TEXT NOT NULL,
  facility_id TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  work_area TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','APPROVED','ARCHIVED')),
  version_number INTEGER NOT NULL DEFAULT 1,
  owner_user_id TEXT,
  approved_by_user_id TEXT,
  approved_at TEXT,
  created_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE CASCADE,
  FOREIGN KEY (owner_user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (approved_by_user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_jsa_templates_org_status ON jsa_templates(organization_id,status,updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_jsa_templates_facility ON jsa_templates(facility_id,status,title);

CREATE TABLE IF NOT EXISTS jsa_template_steps (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  template_id TEXT NOT NULL,
  sequence_number INTEGER NOT NULL,
  task_step TEXT NOT NULL,
  hazard TEXT NOT NULL,
  severity INTEGER NOT NULL CHECK (severity BETWEEN 1 AND 5),
  likelihood INTEGER NOT NULL CHECK (likelihood BETWEEN 1 AND 5),
  exposure INTEGER NOT NULL CHECK (exposure BETWEEN 1 AND 5),
  risk_score INTEGER NOT NULL,
  risk_level TEXT NOT NULL CHECK (risk_level IN ('LOW','MEDIUM','HIGH','CRITICAL')),
  controls TEXT NOT NULL,
  ppe TEXT NOT NULL DEFAULT '',
  created_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (template_id) REFERENCES jsa_templates(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE RESTRICT,
  UNIQUE(template_id, sequence_number)
);
CREATE INDEX IF NOT EXISTS idx_jsa_template_steps ON jsa_template_steps(template_id,sequence_number);

CREATE TABLE IF NOT EXISTS jsa_runs (
  id TEXT PRIMARY KEY,
  public_id TEXT NOT NULL UNIQUE,
  organization_id TEXT NOT NULL,
  facility_id TEXT NOT NULL,
  template_id TEXT NOT NULL,
  template_version_snapshot INTEGER NOT NULL,
  title_snapshot TEXT NOT NULL,
  work_description TEXT NOT NULL DEFAULT '',
  work_location TEXT NOT NULL DEFAULT '',
  scheduled_date TEXT,
  supervisor_user_id TEXT,
  task_id TEXT,
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','READY','ACTIVE','COMPLETED','CANCELLED')),
  started_at TEXT,
  completed_at TEXT,
  completed_by_user_id TEXT,
  created_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE CASCADE,
  FOREIGN KEY (template_id) REFERENCES jsa_templates(id) ON DELETE RESTRICT,
  FOREIGN KEY (supervisor_user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE SET NULL,
  FOREIGN KEY (completed_by_user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_jsa_runs_org_status ON jsa_runs(organization_id,status,scheduled_date);
CREATE INDEX IF NOT EXISTS idx_jsa_runs_facility ON jsa_runs(facility_id,status,scheduled_date);

CREATE TABLE IF NOT EXISTS jsa_run_steps (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  run_id TEXT NOT NULL,
  template_step_id TEXT,
  sequence_number INTEGER NOT NULL,
  task_step TEXT NOT NULL,
  hazard TEXT NOT NULL,
  severity INTEGER NOT NULL,
  likelihood INTEGER NOT NULL,
  exposure INTEGER NOT NULL,
  risk_score INTEGER NOT NULL,
  risk_level TEXT NOT NULL,
  controls TEXT NOT NULL,
  ppe TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (run_id) REFERENCES jsa_runs(id) ON DELETE CASCADE,
  FOREIGN KEY (template_step_id) REFERENCES jsa_template_steps(id) ON DELETE SET NULL,
  UNIQUE(run_id, sequence_number)
);
CREATE INDEX IF NOT EXISTS idx_jsa_run_steps ON jsa_run_steps(run_id,sequence_number);

CREATE TABLE IF NOT EXISTS jsa_run_workers (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  run_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  role_label TEXT NOT NULL DEFAULT 'WORKER',
  acknowledged_at TEXT,
  acknowledged_by_user_id TEXT,
  added_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (run_id) REFERENCES jsa_runs(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (acknowledged_by_user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (added_by_user_id) REFERENCES users(id) ON DELETE RESTRICT,
  UNIQUE(run_id,user_id)
);
CREATE INDEX IF NOT EXISTS idx_jsa_run_workers ON jsa_run_workers(run_id,user_id,acknowledged_at);

CREATE TABLE IF NOT EXISTS jsa_events (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  template_id TEXT,
  run_id TEXT,
  user_id TEXT,
  event_type TEXT NOT NULL,
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (template_id) REFERENCES jsa_templates(id) ON DELETE CASCADE,
  FOREIGN KEY (run_id) REFERENCES jsa_runs(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_jsa_events_template ON jsa_events(template_id,created_at DESC);
CREATE INDEX IF NOT EXISTS idx_jsa_events_run ON jsa_events(run_id,created_at DESC);

CREATE TABLE IF NOT EXISTS work_permits (
  id TEXT PRIMARY KEY,
  public_id TEXT NOT NULL UNIQUE,
  organization_id TEXT NOT NULL,
  facility_id TEXT NOT NULL,
  permit_type TEXT NOT NULL CHECK (permit_type IN ('HOT_WORK','CONFINED_SPACE','LOTO','ELECTRICAL','LINE_BREAKING','ELEVATED_WORK','OTHER')),
  custom_type TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  work_location TEXT NOT NULL DEFAULT '',
  hazards TEXT NOT NULL DEFAULT '',
  controls TEXT NOT NULL DEFAULT '',
  ppe TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'REQUESTED' CHECK (status IN ('REQUESTED','UNDER_REVIEW','APPROVED','ACTIVE','SUSPENDED','CLOSED','CANCELLED')),
  jsa_required INTEGER NOT NULL DEFAULT 1 CHECK (jsa_required IN (0,1)),
  jsa_run_id TEXT,
  responsible_user_id TEXT,
  requested_by_user_id TEXT NOT NULL,
  reviewed_by_user_id TEXT,
  reviewed_at TEXT,
  approved_by_user_id TEXT,
  approved_at TEXT,
  planned_start TEXT,
  planned_end TEXT,
  actual_start TEXT,
  actual_end TEXT,
  closeout_notes TEXT NOT NULL DEFAULT '',
  task_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE CASCADE,
  FOREIGN KEY (jsa_run_id) REFERENCES jsa_runs(id) ON DELETE SET NULL,
  FOREIGN KEY (responsible_user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (requested_by_user_id) REFERENCES users(id) ON DELETE RESTRICT,
  FOREIGN KEY (reviewed_by_user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (approved_by_user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_work_permits_org_status ON work_permits(organization_id,status,planned_start);
CREATE INDEX IF NOT EXISTS idx_work_permits_facility ON work_permits(facility_id,status,planned_start);
CREATE INDEX IF NOT EXISTS idx_work_permits_jsa ON work_permits(jsa_run_id,status);

CREATE TABLE IF NOT EXISTS permit_checklist_items (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  permit_id TEXT NOT NULL,
  sequence_number INTEGER NOT NULL,
  code TEXT NOT NULL DEFAULT '',
  prompt TEXT NOT NULL,
  required INTEGER NOT NULL DEFAULT 1 CHECK (required IN (0,1)),
  response TEXT NOT NULL DEFAULT 'PENDING' CHECK (response IN ('PENDING','YES','NO','NA')),
  notes TEXT NOT NULL DEFAULT '',
  completed_by_user_id TEXT,
  completed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (permit_id) REFERENCES work_permits(id) ON DELETE CASCADE,
  FOREIGN KEY (completed_by_user_id) REFERENCES users(id) ON DELETE SET NULL,
  UNIQUE(permit_id,sequence_number)
);
CREATE INDEX IF NOT EXISTS idx_permit_checklist ON permit_checklist_items(permit_id,sequence_number);

CREATE TABLE IF NOT EXISTS permit_workers (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  permit_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  worker_role TEXT NOT NULL DEFAULT 'WORKER' CHECK (worker_role IN ('WORKER','RESPONSIBLE_PERSON','FIRE_WATCH','ATTENDANT','ENTRANT','ENTRY_SUPERVISOR','QUALIFIED_PERSON','OTHER')),
  acknowledged_at TEXT,
  acknowledged_by_user_id TEXT,
  added_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (permit_id) REFERENCES work_permits(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (acknowledged_by_user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (added_by_user_id) REFERENCES users(id) ON DELETE RESTRICT,
  UNIQUE(permit_id,user_id)
);
CREATE INDEX IF NOT EXISTS idx_permit_workers ON permit_workers(permit_id,user_id,acknowledged_at);

CREATE TABLE IF NOT EXISTS permit_measurements (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  permit_id TEXT NOT NULL,
  metric TEXT NOT NULL,
  reading_value REAL NOT NULL,
  unit TEXT NOT NULL,
  reading_at TEXT NOT NULL,
  location TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  recorded_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (permit_id) REFERENCES work_permits(id) ON DELETE CASCADE,
  FOREIGN KEY (recorded_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_permit_measurements ON permit_measurements(permit_id,reading_at DESC);

CREATE TABLE IF NOT EXISTS permit_attachments (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  permit_id TEXT NOT NULL,
  attachment_type TEXT NOT NULL DEFAULT 'EVIDENCE' CHECK (attachment_type IN ('EVIDENCE','PHOTO','PROCEDURE','TEST_RECORD','OTHER')),
  object_key TEXT NOT NULL UNIQUE,
  file_name TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  uploaded_by_user_id TEXT NOT NULL,
  uploaded_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (permit_id) REFERENCES work_permits(id) ON DELETE CASCADE,
  FOREIGN KEY (uploaded_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_permit_attachments ON permit_attachments(permit_id,uploaded_at DESC);

CREATE TABLE IF NOT EXISTS permit_events (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  permit_id TEXT NOT NULL,
  user_id TEXT,
  event_type TEXT NOT NULL,
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (permit_id) REFERENCES work_permits(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_permit_events ON permit_events(permit_id,created_at DESC);
