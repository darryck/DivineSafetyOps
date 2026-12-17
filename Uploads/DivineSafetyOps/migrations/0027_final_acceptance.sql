PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS manufacturer_acceptance_runs (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  pilot_id TEXT NOT NULL,
  launch_id TEXT,
  name TEXT NOT NULL DEFAULT 'Safety Platform 1.0 manufacturer acceptance',
  target_version TEXT NOT NULL DEFAULT '1.0.0',
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','IN_PROGRESS','BLOCKED','READY_FOR_SIGNOFF','ACCEPTED','REJECTED')),
  final_decision TEXT,
  notes TEXT NOT NULL DEFAULT '',
  started_at TEXT,
  completed_at TEXT,
  created_by_user_id TEXT NOT NULL,
  updated_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (pilot_id) REFERENCES pilot_programs(id) ON DELETE CASCADE,
  FOREIGN KEY (launch_id) REFERENCES pilot_tenant_launches(id) ON DELETE SET NULL,
  FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE RESTRICT,
  FOREIGN KEY (updated_by_user_id) REFERENCES users(id) ON DELETE RESTRICT,
  UNIQUE (organization_id, pilot_id, target_version)
);
CREATE INDEX IF NOT EXISTS idx_acceptance_runs_org ON manufacturer_acceptance_runs(organization_id, status, updated_at DESC);

CREATE TABLE IF NOT EXISTS manufacturer_acceptance_scenarios (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  acceptance_run_id TEXT NOT NULL,
  code TEXT NOT NULL,
  category TEXT NOT NULL,
  role_label TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  verification_mode TEXT NOT NULL DEFAULT 'HUMAN' CHECK (verification_mode IN ('HUMAN','EVIDENCE','AUTO')),
  required INTEGER NOT NULL DEFAULT 1 CHECK (required IN (0,1)),
  position INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'NOT_STARTED' CHECK (status IN ('NOT_STARTED','IN_PROGRESS','PASS','FAIL','BLOCKED','N_A')),
  evidence_note TEXT NOT NULL DEFAULT '',
  tester_name TEXT,
  tested_at TEXT,
  completed_by_user_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (acceptance_run_id) REFERENCES manufacturer_acceptance_runs(id) ON DELETE CASCADE,
  FOREIGN KEY (completed_by_user_id) REFERENCES users(id) ON DELETE SET NULL,
  UNIQUE (acceptance_run_id, code)
);
CREATE INDEX IF NOT EXISTS idx_acceptance_scenarios_run ON manufacturer_acceptance_scenarios(organization_id, acceptance_run_id, position, status);

CREATE TABLE IF NOT EXISTS manufacturer_acceptance_signoffs (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  acceptance_run_id TEXT NOT NULL,
  signoff_type TEXT NOT NULL CHECK (signoff_type IN ('MANUFACTURER_EHS','MANUFACTURER_ADMIN','PLATFORM_OWNER')),
  signer_name TEXT NOT NULL,
  signer_title TEXT NOT NULL DEFAULT '',
  decision TEXT NOT NULL CHECK (decision IN ('ACCEPT','ACCEPT_WITH_ACTIONS','REJECT')),
  notes TEXT NOT NULL DEFAULT '',
  recorded_by_user_id TEXT NOT NULL,
  signed_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (acceptance_run_id) REFERENCES manufacturer_acceptance_runs(id) ON DELETE CASCADE,
  FOREIGN KEY (recorded_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_acceptance_signoffs_run ON manufacturer_acceptance_signoffs(organization_id, acceptance_run_id, signed_at DESC);

CREATE TABLE IF NOT EXISTS release_freezes (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  acceptance_run_id TEXT NOT NULL,
  version TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'FROZEN' CHECK (status IN ('FROZEN','RELEASED','SUPERSEDED')),
  regression_summary TEXT NOT NULL DEFAULT '',
  known_issues_json TEXT NOT NULL DEFAULT '[]',
  external_gates_json TEXT NOT NULL DEFAULT '[]',
  manifest_sha256 TEXT,
  frozen_by_user_id TEXT NOT NULL,
  frozen_at TEXT NOT NULL DEFAULT (datetime('now')),
  released_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (acceptance_run_id) REFERENCES manufacturer_acceptance_runs(id) ON DELETE CASCADE,
  FOREIGN KEY (frozen_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_release_freezes_org ON release_freezes(organization_id, frozen_at DESC);
