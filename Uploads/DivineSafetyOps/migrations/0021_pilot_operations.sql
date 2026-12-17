PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS pilot_tenant_launches (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  pilot_id TEXT NOT NULL,
  primary_facility_id TEXT,
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','READY','LIVE','PAUSED','ENDED')),
  environment_label TEXT NOT NULL DEFAULT 'pilot',
  launch_url TEXT,
  support_email TEXT,
  go_live_date TEXT,
  notes TEXT NOT NULL DEFAULT '',
  initialized_by_user_id TEXT NOT NULL,
  initialized_at TEXT NOT NULL DEFAULT (datetime('now')),
  live_at TEXT,
  ended_at TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (pilot_id) REFERENCES pilot_programs(id) ON DELETE CASCADE,
  FOREIGN KEY (primary_facility_id) REFERENCES facilities(id) ON DELETE SET NULL,
  FOREIGN KEY (initialized_by_user_id) REFERENCES users(id) ON DELETE RESTRICT,
  UNIQUE (pilot_id)
);
CREATE INDEX IF NOT EXISTS idx_pilot_launches_org_status ON pilot_tenant_launches(organization_id,status,updated_at DESC);

CREATE TABLE IF NOT EXISTS pilot_launch_checklist_items (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  pilot_id TEXT NOT NULL,
  launch_id TEXT NOT NULL,
  code TEXT NOT NULL,
  label TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  required INTEGER NOT NULL DEFAULT 1 CHECK (required IN (0,1)),
  position INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'NOT_STARTED' CHECK (status IN ('NOT_STARTED','IN_PROGRESS','PASS','BLOCKED','N_A')),
  owner_user_id TEXT,
  evidence_note TEXT NOT NULL DEFAULT '',
  completed_by_user_id TEXT,
  completed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (pilot_id) REFERENCES pilot_programs(id) ON DELETE CASCADE,
  FOREIGN KEY (launch_id) REFERENCES pilot_tenant_launches(id) ON DELETE CASCADE,
  FOREIGN KEY (owner_user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (completed_by_user_id) REFERENCES users(id) ON DELETE SET NULL,
  UNIQUE (launch_id,code)
);
CREATE INDEX IF NOT EXISTS idx_pilot_launch_checklist ON pilot_launch_checklist_items(organization_id,pilot_id,launch_id,status,position);

CREATE TABLE IF NOT EXISTS pilot_feedback_links (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  pilot_id TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL DEFAULT 'Pilot feedback',
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  expires_at TEXT,
  created_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  revoked_at TEXT,
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (pilot_id) REFERENCES pilot_programs(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_pilot_feedback_links ON pilot_feedback_links(organization_id,pilot_id,active,created_at DESC);

CREATE TABLE IF NOT EXISTS pilot_feedback_rate_limits (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  ip_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_pilot_feedback_rate_limits ON pilot_feedback_rate_limits(organization_id,ip_hash,created_at);

CREATE TABLE IF NOT EXISTS pilot_feedback_submissions (
  id TEXT PRIMARY KEY,
  public_id TEXT NOT NULL UNIQUE,
  organization_id TEXT NOT NULL,
  pilot_id TEXT NOT NULL,
  feedback_link_id TEXT,
  source TEXT NOT NULL DEFAULT 'PUBLIC' CHECK (source IN ('PUBLIC','INTERNAL','MEETING','EMAIL','OTHER')),
  category TEXT NOT NULL DEFAULT 'GENERAL' CHECK (category IN ('BUG','FEATURE','USABILITY','WORKFLOW','COMPLIANCE_CONTENT','INTEGRATION','TRAINING','GENERAL','OTHER')),
  rating INTEGER CHECK (rating IS NULL OR (rating >= 1 AND rating <= 5)),
  submitter_name TEXT,
  submitter_email TEXT,
  submitter_role TEXT,
  subject TEXT NOT NULL,
  message TEXT NOT NULL,
  follow_up_ok INTEGER NOT NULL DEFAULT 0 CHECK (follow_up_ok IN (0,1)),
  status TEXT NOT NULL DEFAULT 'NEW' CHECK (status IN ('NEW','REVIEWING','PLANNED','DECLINED','RESOLVED')),
  priority TEXT NOT NULL DEFAULT 'MEDIUM' CHECK (priority IN ('LOW','MEDIUM','HIGH','CRITICAL')),
  assigned_to_user_id TEXT,
  internal_notes TEXT NOT NULL DEFAULT '',
  created_by_user_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (pilot_id) REFERENCES pilot_programs(id) ON DELETE CASCADE,
  FOREIGN KEY (feedback_link_id) REFERENCES pilot_feedback_links(id) ON DELETE SET NULL,
  FOREIGN KEY (assigned_to_user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_pilot_feedback_org ON pilot_feedback_submissions(organization_id,pilot_id,status,priority,created_at DESC);

CREATE TABLE IF NOT EXISTS pilot_triage_items (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  pilot_id TEXT NOT NULL,
  feedback_id TEXT,
  item_type TEXT NOT NULL DEFAULT 'OTHER' CHECK (item_type IN ('BUG','FEATURE','USABILITY','WORKFLOW','COMPLIANCE_CONTENT','INTEGRATION','SECURITY','PERFORMANCE','OTHER')),
  title TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  priority TEXT NOT NULL DEFAULT 'MEDIUM' CHECK (priority IN ('LOW','MEDIUM','HIGH','CRITICAL')),
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','PLANNED','IN_PROGRESS','DONE','WONT_DO')),
  assigned_to_user_id TEXT,
  due_date TEXT,
  task_id TEXT,
  resolution TEXT NOT NULL DEFAULT '',
  created_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (pilot_id) REFERENCES pilot_programs(id) ON DELETE CASCADE,
  FOREIGN KEY (feedback_id) REFERENCES pilot_feedback_submissions(id) ON DELETE SET NULL,
  FOREIGN KEY (assigned_to_user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE SET NULL,
  FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_pilot_triage_org ON pilot_triage_items(organization_id,pilot_id,status,priority,created_at DESC);

CREATE TABLE IF NOT EXISTS pilot_success_reviews (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  pilot_id TEXT NOT NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('CONTINUE','EXTEND','PAUSE','CONCLUDE')),
  goal_results_json TEXT NOT NULL DEFAULT '[]',
  wins TEXT NOT NULL DEFAULT '',
  gaps TEXT NOT NULL DEFAULT '',
  risks TEXT NOT NULL DEFAULT '',
  customer_decision TEXT NOT NULL DEFAULT '',
  next_steps TEXT NOT NULL DEFAULT '',
  reviewer_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (pilot_id) REFERENCES pilot_programs(id) ON DELETE CASCADE,
  FOREIGN KEY (reviewer_user_id) REFERENCES users(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_pilot_success_reviews ON pilot_success_reviews(organization_id,pilot_id,created_at DESC);
