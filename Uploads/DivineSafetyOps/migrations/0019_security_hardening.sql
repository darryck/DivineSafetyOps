PRAGMA foreign_keys = ON;

ALTER TABLE sessions ADD COLUMN last_seen_at TEXT;
ALTER TABLE sessions ADD COLUMN user_agent_hash TEXT;
ALTER TABLE sessions ADD COLUMN ip_hash TEXT;
ALTER TABLE sessions ADD COLUMN device_label TEXT;
ALTER TABLE sessions ADD COLUMN revoked_at TEXT;
ALTER TABLE sessions ADD COLUMN step_up_until INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS user_mfa_totp (
  user_id TEXT PRIMARY KEY,
  secret_ciphertext TEXT NOT NULL,
  secret_iv TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0,1)),
  recovery_code_hashes_json TEXT NOT NULL DEFAULT '[]',
  last_used_step INTEGER NOT NULL DEFAULT 0,
  enabled_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS mfa_challenges (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at INTEGER NOT NULL,
  ip_hash TEXT,
  user_agent_hash TEXT,
  used_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_mfa_challenges_user ON mfa_challenges(user_id, expires_at);

CREATE TABLE IF NOT EXISTS organization_security_policies (
  organization_id TEXT PRIMARY KEY,
  require_mfa_for_privileged INTEGER NOT NULL DEFAULT 0 CHECK (require_mfa_for_privileged IN (0,1)),
  session_idle_minutes INTEGER NOT NULL DEFAULT 720,
  step_up_minutes INTEGER NOT NULL DEFAULT 15,
  max_active_sessions INTEGER NOT NULL DEFAULT 10,
  updated_by_user_id TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (updated_by_user_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS security_events (
  id TEXT PRIMARY KEY,
  organization_id TEXT,
  user_id TEXT,
  session_id TEXT,
  event_type TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'INFO' CHECK (severity IN ('INFO','NOTICE','WARNING','CRITICAL')),
  ip_hash TEXT,
  user_agent_hash TEXT,
  details_json TEXT NOT NULL DEFAULT '{}',
  reviewed_at TEXT,
  reviewed_by_user_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (reviewed_by_user_id) REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_security_events_org ON security_events(organization_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_security_events_user ON security_events(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS retention_policies (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  record_type TEXT NOT NULL,
  retention_days INTEGER NOT NULL,
  disposition TEXT NOT NULL DEFAULT 'REVIEW_ONLY' CHECK (disposition IN ('REVIEW_ONLY','EXPORT_THEN_DELETE','ARCHIVE')),
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1)),
  notes TEXT NOT NULL DEFAULT '',
  created_by_user_id TEXT NOT NULL,
  updated_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(organization_id, record_type),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE RESTRICT,
  FOREIGN KEY (updated_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS legal_holds (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  name TEXT NOT NULL,
  scope_type TEXT NOT NULL DEFAULT 'ORGANIZATION' CHECK (scope_type IN ('ORGANIZATION','FACILITY','INCIDENT','DOCUMENT','EMPLOYEE','CUSTOM')),
  scope_id TEXT,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','RELEASED')),
  created_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  released_by_user_id TEXT,
  released_at TEXT,
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE RESTRICT,
  FOREIGN KEY (released_by_user_id) REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_legal_holds_org ON legal_holds(organization_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS backup_verifications (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  verification_type TEXT NOT NULL CHECK (verification_type IN ('MANIFEST','RESTORE_CHECK')),
  status TEXT NOT NULL CHECK (status IN ('VERIFIED','DRIFT','FAILED')),
  source_manifest_id TEXT,
  checksum TEXT NOT NULL,
  object_counts_json TEXT NOT NULL DEFAULT '{}',
  notes TEXT NOT NULL DEFAULT '',
  created_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (source_manifest_id) REFERENCES backup_verifications(id) ON DELETE SET NULL,
  FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_backup_verifications_org ON backup_verifications(organization_id, created_at DESC);
