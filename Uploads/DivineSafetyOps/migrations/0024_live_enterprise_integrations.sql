PRAGMA foreign_keys = ON;

ALTER TABLE sso_configs ADD COLUMN secret_binding_name TEXT;
ALTER TABLE sso_configs ADD COLUMN scopes TEXT NOT NULL DEFAULT 'openid profile email';

ALTER TABLE integration_outbox ADD COLUMN next_attempt_at TEXT;
ALTER TABLE integration_outbox ADD COLUMN max_attempts INTEGER NOT NULL DEFAULT 5;
ALTER TABLE integration_outbox ADD COLUMN lease_until TEXT;
ALTER TABLE integration_outbox ADD COLUMN response_code INTEGER;
ALTER TABLE integration_outbox ADD COLUMN response_excerpt TEXT NOT NULL DEFAULT '';
ALTER TABLE integration_outbox ADD COLUMN updated_at TEXT;

CREATE INDEX IF NOT EXISTS idx_integration_outbox_delivery
  ON integration_outbox(status, next_attempt_at, lease_until, created_at);

CREATE TABLE IF NOT EXISTS oidc_auth_states (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  requested_email TEXT NOT NULL,
  state_hash TEXT NOT NULL UNIQUE,
  nonce_hash TEXT NOT NULL,
  code_verifier_ciphertext TEXT NOT NULL,
  code_verifier_iv TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_oidc_auth_states_expiry ON oidc_auth_states(expires_at);

CREATE TABLE IF NOT EXISTS external_identities (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  provider TEXT NOT NULL,
  issuer TEXT NOT NULL,
  subject TEXT NOT NULL,
  email TEXT NOT NULL COLLATE NOCASE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_login_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(organization_id, issuer, subject),
  UNIQUE(organization_id, user_id, issuer),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_external_identities_user ON external_identities(user_id, organization_id);

CREATE TABLE IF NOT EXISTS integration_sync_cursors (
  connection_id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  cursor_type TEXT NOT NULL DEFAULT 'MICROSOFT_GRAPH_USERS_DELTA',
  cursor_value TEXT,
  last_synced_at TEXT,
  next_sync_at TEXT,
  last_error TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (connection_id) REFERENCES integration_connections(id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_integration_sync_due ON integration_sync_cursors(next_sync_at, organization_id);

CREATE TABLE IF NOT EXISTS integration_delivery_attempts (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  outbox_id TEXT NOT NULL,
  connection_id TEXT,
  attempt_number INTEGER NOT NULL,
  provider TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('SENT','FAILED')),
  response_code INTEGER,
  response_excerpt TEXT NOT NULL DEFAULT '',
  error_message TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (outbox_id) REFERENCES integration_outbox(id) ON DELETE CASCADE,
  FOREIGN KEY (connection_id) REFERENCES integration_connections(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_integration_attempts_outbox ON integration_delivery_attempts(outbox_id, created_at DESC);

CREATE TABLE IF NOT EXISTS osha_ita_establishment_links (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  connection_id TEXT NOT NULL,
  facility_id TEXT NOT NULL,
  external_establishment_id TEXT NOT NULL,
  environment TEXT NOT NULL DEFAULT 'PREVIEW' CHECK (environment IN ('PREVIEW','PRODUCTION')),
  created_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(organization_id, connection_id, facility_id, environment),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (connection_id) REFERENCES integration_connections(id) ON DELETE CASCADE,
  FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS osha_ita_submissions (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  connection_id TEXT NOT NULL,
  facility_id TEXT NOT NULL,
  calendar_year INTEGER NOT NULL,
  environment TEXT NOT NULL CHECK (environment IN ('PREVIEW','PRODUCTION')),
  stage TEXT NOT NULL CHECK (stage IN ('FORM_CREATED','SUBMITTED','FAILED')),
  external_establishment_id TEXT NOT NULL,
  external_form300a_id TEXT,
  external_submission_id TEXT,
  response_json TEXT NOT NULL DEFAULT '{}',
  last_error TEXT NOT NULL DEFAULT '',
  created_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (connection_id) REFERENCES integration_connections(id) ON DELETE CASCADE,
  FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_osha_ita_submissions_org ON osha_ita_submissions(organization_id, facility_id, calendar_year, created_at DESC);
