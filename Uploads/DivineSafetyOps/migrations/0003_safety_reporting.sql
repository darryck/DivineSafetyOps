PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS safety_reports (
  id TEXT PRIMARY KEY,
  public_id TEXT NOT NULL UNIQUE,
  organization_id TEXT NOT NULL,
  facility_id TEXT,
  reporter_user_id TEXT,
  reporter_is_anonymous INTEGER NOT NULL DEFAULT 0 CHECK (reporter_is_anonymous IN (0,1)),
  tracking_code_hash TEXT,
  report_type TEXT NOT NULL CHECK (report_type IN (
    'UNSAFE_CONDITION','UNSAFE_BEHAVIOR_PROCESS','NEAR_MISS','INJURY','ILLNESS','EQUIPMENT','CHEMICAL','PPE','ENVIRONMENTAL','SAFETY_RETALIATION','OTHER'
  )),
  description TEXT NOT NULL,
  location_text TEXT,
  equipment_text TEXT,
  occurred_at TEXT,
  immediate_danger INTEGER NOT NULL DEFAULT 0 CHECK (immediate_danger IN (0,1)),
  injury_occurred INTEGER NOT NULL DEFAULT 0 CHECK (injury_occurred IN (0,1)),
  suggested_fix TEXT,
  status TEXT NOT NULL DEFAULT 'RECEIVED' CHECK (status IN (
    'RECEIVED','UNDER_REVIEW','ACTION_ASSIGNED','CORRECTED','VERIFIED','CLOSED'
  )),
  severity INTEGER CHECK (severity BETWEEN 1 AND 5),
  likelihood INTEGER CHECK (likelihood BETWEEN 1 AND 5),
  exposure INTEGER CHECK (exposure BETWEEN 1 AND 5),
  risk_score INTEGER,
  risk_level TEXT NOT NULL DEFAULT 'UNASSESSED' CHECK (risk_level IN ('UNASSESSED','LOW','MEDIUM','HIGH','CRITICAL')),
  assigned_to_user_id TEXT,
  followup_task_id TEXT,
  submitted_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE SET NULL,
  FOREIGN KEY (reporter_user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (assigned_to_user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (followup_task_id) REFERENCES tasks(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_safety_reports_org_time ON safety_reports(organization_id, submitted_at DESC);
CREATE INDEX IF NOT EXISTS idx_safety_reports_org_status ON safety_reports(organization_id, status);
CREATE INDEX IF NOT EXISTS idx_safety_reports_facility ON safety_reports(facility_id, submitted_at DESC);
CREATE INDEX IF NOT EXISTS idx_safety_reports_reporter ON safety_reports(reporter_user_id, submitted_at DESC);
CREATE INDEX IF NOT EXISTS idx_safety_reports_tracking ON safety_reports(public_id, tracking_code_hash);

CREATE TABLE IF NOT EXISTS safety_report_events (
  id TEXT PRIMARY KEY,
  report_id TEXT NOT NULL,
  organization_id TEXT NOT NULL,
  user_id TEXT,
  event_type TEXT NOT NULL,
  details_json TEXT NOT NULL DEFAULT '{}',
  public_visible INTEGER NOT NULL DEFAULT 0 CHECK (public_visible IN (0,1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (report_id) REFERENCES safety_reports(id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_report_events_report_time ON safety_report_events(report_id, created_at ASC);

CREATE TABLE IF NOT EXISTS safety_report_attachments (
  id TEXT PRIMARY KEY,
  report_id TEXT NOT NULL,
  organization_id TEXT NOT NULL,
  object_key TEXT NOT NULL UNIQUE,
  file_name TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  uploaded_by_user_id TEXT,
  uploaded_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (report_id) REFERENCES safety_reports(id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (uploaded_by_user_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_report_attachments_report ON safety_report_attachments(report_id, uploaded_at ASC);

CREATE TABLE IF NOT EXISTS public_report_rate_limits (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  ip_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_public_report_rate ON public_report_rate_limits(organization_id, ip_hash, created_at);
