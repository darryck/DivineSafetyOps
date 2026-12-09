PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS customer_onboarding_runs (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  pilot_id TEXT NOT NULL,
  acceptance_run_id TEXT,
  deployment_run_id TEXT,
  release_freeze_id TEXT,
  name TEXT NOT NULL,
  baseline_version TEXT NOT NULL DEFAULT '1.0.0',
  package_version TEXT NOT NULL DEFAULT '1.0.2',
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','IN_PROGRESS','READY_FOR_GO_LIVE','BLOCKED','LIVE','CANCELLED')),
  launch_owner TEXT NOT NULL DEFAULT '',
  target_go_live_at TEXT,
  live_at TEXT,
  notes TEXT NOT NULL DEFAULT '',
  created_by_user_id TEXT NOT NULL,
  updated_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (pilot_id) REFERENCES pilot_programs(id) ON DELETE CASCADE,
  FOREIGN KEY (acceptance_run_id) REFERENCES manufacturer_acceptance_runs(id) ON DELETE SET NULL,
  FOREIGN KEY (deployment_run_id) REFERENCES pilot_deployment_runs(id) ON DELETE SET NULL,
  FOREIGN KEY (release_freeze_id) REFERENCES release_freezes(id) ON DELETE SET NULL,
  FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE RESTRICT,
  FOREIGN KEY (updated_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_customer_onboarding_runs_org ON customer_onboarding_runs(organization_id,pilot_id,created_at DESC);

CREATE TABLE IF NOT EXISTS customer_onboarding_checklist_items (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  onboarding_run_id TEXT NOT NULL,
  code TEXT NOT NULL,
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  verification_mode TEXT NOT NULL CHECK (verification_mode IN ('AUTO','HUMAN')),
  required INTEGER NOT NULL DEFAULT 1 CHECK (required IN (0,1)),
  position INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'NOT_STARTED' CHECK (status IN ('NOT_STARTED','IN_PROGRESS','PASS','BLOCKED','N_A')),
  owner_name TEXT NOT NULL DEFAULT '',
  evidence_note TEXT NOT NULL DEFAULT '',
  completed_by_user_id TEXT,
  completed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (onboarding_run_id, code),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (onboarding_run_id) REFERENCES customer_onboarding_runs(id) ON DELETE CASCADE,
  FOREIGN KEY (completed_by_user_id) REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_customer_onboarding_checklist ON customer_onboarding_checklist_items(organization_id,onboarding_run_id,position);

CREATE TABLE IF NOT EXISTS customer_data_import_validations (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  onboarding_run_id TEXT NOT NULL,
  dataset_type TEXT NOT NULL CHECK (dataset_type IN ('FACILITIES','PEOPLE','TRAINING_COURSES','ASSETS','CHEMICALS','OTHER')),
  source_name TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('VALIDATED','WARN','BLOCKED')),
  source_sha256 TEXT NOT NULL,
  row_count INTEGER NOT NULL DEFAULT 0,
  valid_rows INTEGER NOT NULL DEFAULT 0,
  invalid_rows INTEGER NOT NULL DEFAULT 0,
  headers_json TEXT NOT NULL DEFAULT '[]',
  errors_json TEXT NOT NULL DEFAULT '[]',
  notes TEXT NOT NULL DEFAULT '',
  validated_by_user_id TEXT NOT NULL,
  validated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (onboarding_run_id) REFERENCES customer_onboarding_runs(id) ON DELETE CASCADE,
  FOREIGN KEY (validated_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_customer_import_validations ON customer_data_import_validations(organization_id,onboarding_run_id,validated_at DESC);

CREATE TABLE IF NOT EXISTS customer_training_handoffs (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  onboarding_run_id TEXT NOT NULL,
  audience TEXT NOT NULL CHECK (audience IN ('ADMIN','EHS','SUPERVISOR','EMPLOYEE','IT','EXECUTIVE','OTHER')),
  title TEXT NOT NULL,
  trainer TEXT NOT NULL,
  attendee_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'SCHEDULED' CHECK (status IN ('SCHEDULED','PARTIAL','COMPLETE','CANCELLED')),
  session_at TEXT,
  evidence_reference TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  recorded_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (onboarding_run_id) REFERENCES customer_onboarding_runs(id) ON DELETE CASCADE,
  FOREIGN KEY (recorded_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_customer_training_handoffs ON customer_training_handoffs(organization_id,onboarding_run_id,created_at DESC);

CREATE TABLE IF NOT EXISTS customer_go_live_approvals (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  onboarding_run_id TEXT NOT NULL,
  approval_type TEXT NOT NULL CHECK (approval_type IN ('MANUFACTURER_EHS','MANUFACTURER_IT','PLATFORM_OWNER')),
  approver_name TEXT NOT NULL,
  approver_title TEXT NOT NULL DEFAULT '',
  decision TEXT NOT NULL CHECK (decision IN ('APPROVE','APPROVE_WITH_ACTIONS','REJECT')),
  notes TEXT NOT NULL DEFAULT '',
  approved_at TEXT NOT NULL DEFAULT (datetime('now')),
  recorded_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (onboarding_run_id) REFERENCES customer_onboarding_runs(id) ON DELETE CASCADE,
  FOREIGN KEY (recorded_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_customer_go_live_approvals ON customer_go_live_approvals(organization_id,onboarding_run_id,approved_at DESC);
