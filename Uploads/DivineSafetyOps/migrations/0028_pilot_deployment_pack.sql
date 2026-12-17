PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS pilot_deployment_runs (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  pilot_id TEXT NOT NULL,
  target_version TEXT NOT NULL DEFAULT '1.0.0',
  environment TEXT NOT NULL DEFAULT 'production',
  hostname TEXT NOT NULL DEFAULT '',
  provider_deployment_id TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'PLANNED' CHECK (status IN ('PLANNED','DEPLOYING','ACTIVE','FAILED','ROLLED_BACK')),
  manifest_sha256 TEXT,
  notes TEXT NOT NULL DEFAULT '',
  started_at TEXT,
  completed_at TEXT,
  created_by_user_id TEXT NOT NULL,
  updated_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (pilot_id) REFERENCES pilot_programs(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE RESTRICT,
  FOREIGN KEY (updated_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_pilot_deployment_runs_org ON pilot_deployment_runs(organization_id,pilot_id,created_at DESC);

CREATE TABLE IF NOT EXISTS pilot_acceptance_evidence (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  pilot_id TEXT NOT NULL,
  acceptance_run_id TEXT,
  scenario_id TEXT,
  evidence_type TEXT NOT NULL CHECK (evidence_type IN ('DEPLOYMENT','RESTORE','DEVICE_BROWSER','SECURITY_REVIEW','REGULATORY_REVIEW','PRIVACY_LEGAL','NOTIFICATION','QR_MOBILE','OFFLINE_SYNC','WORKFLOW','REPORT_EXPORT','OTHER')),
  status TEXT NOT NULL DEFAULT 'INFO' CHECK (status IN ('PASS','WARN','FAIL','INFO')),
  source_kind TEXT NOT NULL DEFAULT 'USER_RECORDED' CHECK (source_kind IN ('USER_RECORDED','TOOL_OUTPUT','EXTERNAL_REPORT','SYSTEM')),
  title TEXT NOT NULL,
  artifact_reference TEXT NOT NULL DEFAULT '',
  artifact_sha256 TEXT,
  notes TEXT NOT NULL DEFAULT '',
  observed_at TEXT NOT NULL,
  captured_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (pilot_id) REFERENCES pilot_programs(id) ON DELETE CASCADE,
  FOREIGN KEY (acceptance_run_id) REFERENCES manufacturer_acceptance_runs(id) ON DELETE SET NULL,
  FOREIGN KEY (scenario_id) REFERENCES manufacturer_acceptance_scenarios(id) ON DELETE SET NULL,
  FOREIGN KEY (captured_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_pilot_acceptance_evidence_org ON pilot_acceptance_evidence(organization_id,pilot_id,observed_at DESC);
CREATE INDEX IF NOT EXISTS idx_pilot_acceptance_evidence_scenario ON pilot_acceptance_evidence(organization_id,scenario_id,observed_at DESC);

CREATE TABLE IF NOT EXISTS pilot_device_test_results (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  pilot_id TEXT NOT NULL,
  platform TEXT NOT NULL,
  browser TEXT NOT NULL,
  browser_version TEXT NOT NULL DEFAULT '',
  device_model TEXT NOT NULL DEFAULT '',
  network_mode TEXT NOT NULL DEFAULT 'ONLINE' CHECK (network_mode IN ('ONLINE','POOR','OFFLINE_RECONNECT')),
  workflow TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('PASS','WARN','FAIL')),
  notes TEXT NOT NULL DEFAULT '',
  tested_by TEXT NOT NULL,
  tested_at TEXT NOT NULL,
  recorded_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (pilot_id) REFERENCES pilot_programs(id) ON DELETE CASCADE,
  FOREIGN KEY (recorded_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_pilot_device_tests_org ON pilot_device_test_results(organization_id,pilot_id,tested_at DESC);
