PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS inspection_templates (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  facility_id TEXT,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'GENERAL',
  requires_verification INTEGER NOT NULL DEFAULT 1 CHECK (requires_verification IN (0,1)),
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  created_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE SET NULL,
  FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_inspection_templates_org
  ON inspection_templates(organization_id, active, facility_id, category);

CREATE TABLE IF NOT EXISTS inspection_template_sections (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  template_id TEXT NOT NULL,
  title TEXT NOT NULL,
  instructions TEXT NOT NULL DEFAULT '',
  position INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (template_id) REFERENCES inspection_templates(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_inspection_sections_template
  ON inspection_template_sections(template_id, position, id);

CREATE TABLE IF NOT EXISTS inspection_template_items (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  template_id TEXT NOT NULL,
  section_id TEXT NOT NULL,
  prompt TEXT NOT NULL,
  guidance TEXT NOT NULL DEFAULT '',
  required INTEGER NOT NULL DEFAULT 1 CHECK (required IN (0,1)),
  allow_attachment INTEGER NOT NULL DEFAULT 1 CHECK (allow_attachment IN (0,1)),
  default_priority TEXT NOT NULL DEFAULT 'MEDIUM' CHECK (default_priority IN ('LOW','MEDIUM','HIGH','CRITICAL')),
  position INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (template_id) REFERENCES inspection_templates(id) ON DELETE CASCADE,
  FOREIGN KEY (section_id) REFERENCES inspection_template_sections(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_inspection_items_template
  ON inspection_template_items(template_id, section_id, position, id);

CREATE TABLE IF NOT EXISTS inspection_schedules (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  template_id TEXT NOT NULL,
  facility_id TEXT NOT NULL,
  assigned_to_user_id TEXT,
  recurrence_type TEXT NOT NULL DEFAULT 'MONTHLY' CHECK (recurrence_type IN ('ONE_TIME','DAILY','WEEKLY','MONTHLY','QUARTERLY','ANNUAL','CUSTOM_DAYS')),
  recurrence_interval INTEGER NOT NULL DEFAULT 1 CHECK (recurrence_interval >= 1 AND recurrence_interval <= 3650),
  next_due_date TEXT,
  last_generated_due_date TEXT,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  created_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (template_id) REFERENCES inspection_templates(id) ON DELETE CASCADE,
  FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE CASCADE,
  FOREIGN KEY (assigned_to_user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_inspection_schedules_due
  ON inspection_schedules(organization_id, active, next_due_date);
CREATE INDEX IF NOT EXISTS idx_inspection_schedules_facility
  ON inspection_schedules(facility_id, active);

CREATE TABLE IF NOT EXISTS inspection_runs (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  schedule_id TEXT,
  template_id TEXT NOT NULL,
  template_name_snapshot TEXT NOT NULL,
  facility_id TEXT NOT NULL,
  assigned_to_user_id TEXT,
  task_id TEXT NOT NULL UNIQUE,
  due_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'SCHEDULED' CHECK (status IN ('SCHEDULED','IN_PROGRESS','SUBMITTED','VERIFIED','CANCELLED')),
  notes TEXT NOT NULL DEFAULT '',
  finding_count INTEGER NOT NULL DEFAULT 0 CHECK (finding_count >= 0),
  started_at TEXT,
  performed_by_user_id TEXT,
  submitted_at TEXT,
  verified_at TEXT,
  verified_by_user_id TEXT,
  verification_notes TEXT NOT NULL DEFAULT '',
  created_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (schedule_id) REFERENCES inspection_schedules(id) ON DELETE SET NULL,
  FOREIGN KEY (template_id) REFERENCES inspection_templates(id) ON DELETE RESTRICT,
  FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE CASCADE,
  FOREIGN KEY (assigned_to_user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE,
  FOREIGN KEY (performed_by_user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (verified_by_user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE RESTRICT,
  UNIQUE (schedule_id, due_date)
);

CREATE INDEX IF NOT EXISTS idx_inspection_runs_org_status
  ON inspection_runs(organization_id, status, due_date);
CREATE INDEX IF NOT EXISTS idx_inspection_runs_assignee
  ON inspection_runs(assigned_to_user_id, status, due_date);
CREATE INDEX IF NOT EXISTS idx_inspection_runs_facility
  ON inspection_runs(facility_id, status, due_date);

CREATE TABLE IF NOT EXISTS inspection_responses (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  run_id TEXT NOT NULL,
  item_id TEXT NOT NULL,
  section_title_snapshot TEXT NOT NULL,
  prompt_snapshot TEXT NOT NULL,
  result TEXT CHECK (result IS NULL OR result IN ('COMPLIANT','FINDING','NA')),
  notes TEXT NOT NULL DEFAULT '',
  priority TEXT NOT NULL DEFAULT 'MEDIUM' CHECK (priority IN ('LOW','MEDIUM','HIGH','CRITICAL')),
  corrective_action_id TEXT,
  responded_by_user_id TEXT,
  responded_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (run_id) REFERENCES inspection_runs(id) ON DELETE CASCADE,
  FOREIGN KEY (item_id) REFERENCES inspection_template_items(id) ON DELETE RESTRICT,
  FOREIGN KEY (corrective_action_id) REFERENCES corrective_actions(id) ON DELETE SET NULL,
  FOREIGN KEY (responded_by_user_id) REFERENCES users(id) ON DELETE SET NULL,
  UNIQUE (run_id, item_id)
);

CREATE INDEX IF NOT EXISTS idx_inspection_responses_run
  ON inspection_responses(run_id, result, priority);

CREATE TABLE IF NOT EXISTS inspection_attachments (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  run_id TEXT NOT NULL,
  response_id TEXT,
  object_key TEXT NOT NULL UNIQUE,
  file_name TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  uploaded_by_user_id TEXT NOT NULL,
  uploaded_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (run_id) REFERENCES inspection_runs(id) ON DELETE CASCADE,
  FOREIGN KEY (response_id) REFERENCES inspection_responses(id) ON DELETE CASCADE,
  FOREIGN KEY (uploaded_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_inspection_attachments_run
  ON inspection_attachments(run_id, response_id, uploaded_at);

CREATE TABLE IF NOT EXISTS inspection_events (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  run_id TEXT NOT NULL,
  user_id TEXT,
  event_type TEXT NOT NULL,
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (run_id) REFERENCES inspection_runs(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_inspection_events_run
  ON inspection_events(run_id, created_at);
