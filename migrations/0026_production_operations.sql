PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS production_validation_runs (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  validation_type TEXT NOT NULL CHECK (validation_type IN ('READINESS','BACKUP_DRILL','RESTORE_DRILL','LOAD_TEST','ACCESSIBILITY','BROWSER_DEVICE','PEN_TEST','TENANT_ISOLATION','INCIDENT_EXERCISE','RECOVERY_EXERCISE','DEPENDENCY_SCAN')),
  status TEXT NOT NULL CHECK (status IN ('PASS','WARN','FAIL','PENDING','EXTERNAL_REQUIRED')),
  environment TEXT NOT NULL DEFAULT 'production',
  summary TEXT NOT NULL DEFAULT '',
  evidence_json TEXT NOT NULL DEFAULT '{}',
  performed_by_user_id TEXT,
  performed_at TEXT NOT NULL DEFAULT (datetime('now')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (performed_by_user_id) REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_production_validation_org ON production_validation_runs(organization_id, performed_at DESC);
CREATE INDEX IF NOT EXISTS idx_production_validation_type ON production_validation_runs(organization_id, validation_type, performed_at DESC);

CREATE TABLE IF NOT EXISTS operational_incidents (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  title TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('SEV1','SEV2','SEV3','SEV4')),
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','INVESTIGATING','CONTAINED','RECOVERING','RESOLVED','POSTMORTEM_COMPLETE')),
  detected_at TEXT NOT NULL,
  contained_at TEXT,
  resolved_at TEXT,
  impact_summary TEXT NOT NULL DEFAULT '',
  response_notes TEXT NOT NULL DEFAULT '',
  created_by_user_id TEXT NOT NULL,
  updated_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE RESTRICT,
  FOREIGN KEY (updated_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_operational_incidents_org ON operational_incidents(organization_id, status, detected_at DESC);

CREATE TABLE IF NOT EXISTS recovery_exercises (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  exercise_type TEXT NOT NULL CHECK (exercise_type IN ('TABLETOP','D1_EXPORT','D1_TIME_TRAVEL','R2_RECOVERY','FULL_RESTORE')),
  status TEXT NOT NULL CHECK (status IN ('PLANNED','PASS','WARN','FAIL')),
  started_at TEXT,
  completed_at TEXT,
  rto_minutes INTEGER,
  rpo_minutes INTEGER,
  evidence_json TEXT NOT NULL DEFAULT '{}',
  notes TEXT NOT NULL DEFAULT '',
  performed_by_user_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (performed_by_user_id) REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_recovery_exercises_org ON recovery_exercises(organization_id, created_at DESC);
