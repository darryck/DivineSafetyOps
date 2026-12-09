PRAGMA foreign_keys = ON;

ALTER TABLE safety_reports ADD COLUMN hazard_fingerprint TEXT;
CREATE INDEX IF NOT EXISTS idx_safety_reports_hazard_fingerprint
  ON safety_reports(organization_id, hazard_fingerprint, submitted_at DESC);

CREATE TABLE IF NOT EXISTS corrective_actions (
  id TEXT PRIMARY KEY,
  public_id TEXT NOT NULL UNIQUE,
  organization_id TEXT NOT NULL,
  facility_id TEXT,
  report_id TEXT UNIQUE,
  task_id TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  hazard_description TEXT NOT NULL DEFAULT '',
  root_cause TEXT NOT NULL DEFAULT '',
  interim_controls TEXT NOT NULL DEFAULT '',
  control_type TEXT NOT NULL DEFAULT 'UNSPECIFIED' CHECK (control_type IN (
    'UNSPECIFIED','ELIMINATION','SUBSTITUTION','ENGINEERING','ADMINISTRATIVE','PPE','MULTIPLE'
  )),
  permanent_action TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN (
    'OPEN','IN_PROGRESS','READY_FOR_VERIFICATION','VERIFIED','CLOSED','CANCELLED'
  )),
  priority TEXT NOT NULL DEFAULT 'MEDIUM' CHECK (priority IN ('LOW','MEDIUM','HIGH','CRITICAL')),
  assigned_to_user_id TEXT,
  created_by_user_id TEXT NOT NULL,
  target_date TEXT,
  implementation_date TEXT,
  submitted_for_verification_at TEXT,
  verified_at TEXT,
  verified_by_user_id TEXT,
  verification_notes TEXT NOT NULL DEFAULT '',
  reinspection_required INTEGER NOT NULL DEFAULT 0 CHECK (reinspection_required IN (0,1)),
  reinspection_due_date TEXT,
  reinspection_completed_at TEXT,
  reinspection_result TEXT NOT NULL DEFAULT 'NOT_REQUIRED' CHECK (reinspection_result IN ('NOT_REQUIRED','PENDING','PASS','FAIL')),
  cost_cents INTEGER CHECK (cost_cents IS NULL OR cost_cents >= 0),
  closed_at TEXT,
  closed_by_user_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE SET NULL,
  FOREIGN KEY (report_id) REFERENCES safety_reports(id) ON DELETE SET NULL,
  FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE,
  FOREIGN KEY (assigned_to_user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE RESTRICT,
  FOREIGN KEY (verified_by_user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (closed_by_user_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_corrective_actions_org_status ON corrective_actions(organization_id, status);
CREATE INDEX IF NOT EXISTS idx_corrective_actions_facility ON corrective_actions(facility_id, status);
CREATE INDEX IF NOT EXISTS idx_corrective_actions_assignee ON corrective_actions(assigned_to_user_id, status);
CREATE INDEX IF NOT EXISTS idx_corrective_actions_target ON corrective_actions(organization_id, target_date);

CREATE TABLE IF NOT EXISTS corrective_action_events (
  id TEXT PRIMARY KEY,
  corrective_action_id TEXT NOT NULL,
  organization_id TEXT NOT NULL,
  user_id TEXT,
  event_type TEXT NOT NULL,
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (corrective_action_id) REFERENCES corrective_actions(id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_corrective_action_events_action
  ON corrective_action_events(corrective_action_id, created_at ASC);

CREATE TABLE IF NOT EXISTS corrective_action_attachments (
  id TEXT PRIMARY KEY,
  corrective_action_id TEXT NOT NULL,
  organization_id TEXT NOT NULL,
  object_key TEXT NOT NULL UNIQUE,
  file_name TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  uploaded_by_user_id TEXT,
  evidence_stage TEXT NOT NULL DEFAULT 'IMPLEMENTATION' CHECK (evidence_stage IN ('INTERIM','IMPLEMENTATION','VERIFICATION','REINSPECTION')),
  uploaded_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (corrective_action_id) REFERENCES corrective_actions(id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (uploaded_by_user_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_corrective_action_attachments_action
  ON corrective_action_attachments(corrective_action_id, uploaded_at ASC);
