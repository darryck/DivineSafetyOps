PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS integration_connections (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  connection_type TEXT NOT NULL,
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'CONFIGURED' CHECK (status IN ('CONFIGURED','ACTIVE','PAUSED','ERROR')),
  provider TEXT NOT NULL DEFAULT '',
  config_json TEXT NOT NULL DEFAULT '{}',
  secret_binding_name TEXT,
  created_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_integration_connections_org ON integration_connections(organization_id, connection_type, status);

CREATE TABLE IF NOT EXISTS sso_configs (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL UNIQUE,
  provider TEXT NOT NULL CHECK (provider IN ('MICROSOFT_ENTRA','OIDC')),
  issuer_url TEXT NOT NULL,
  client_id TEXT NOT NULL,
  tenant_hint TEXT,
  email_domain TEXT,
  enabled INTEGER NOT NULL DEFAULT 0,
  created_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS directory_sync_runs (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  source_connection_id TEXT,
  initiated_by_user_id TEXT NOT NULL,
  mode TEXT NOT NULL DEFAULT 'PREVIEW' CHECK (mode IN ('PREVIEW','APPLY')),
  total_records INTEGER NOT NULL DEFAULT 0,
  matched_members INTEGER NOT NULL DEFAULT 0,
  unmatched_people INTEGER NOT NULL DEFAULT 0,
  invalid_records INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (source_connection_id) REFERENCES integration_connections(id) ON DELETE SET NULL,
  FOREIGN KEY (initiated_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS external_directory_people (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  source_connection_id TEXT,
  external_id TEXT NOT NULL,
  email TEXT NOT NULL,
  display_name TEXT NOT NULL,
  job_title TEXT NOT NULL DEFAULT '',
  department TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1,
  matched_user_id TEXT,
  last_sync_run_id TEXT NOT NULL,
  last_synced_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(organization_id, source_connection_id, external_id),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (source_connection_id) REFERENCES integration_connections(id) ON DELETE CASCADE,
  FOREIGN KEY (matched_user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (last_sync_run_id) REFERENCES directory_sync_runs(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_external_directory_people_org ON external_directory_people(organization_id, email);

CREATE TABLE IF NOT EXISTS integration_outbox (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  connection_id TEXT,
  event_type TEXT NOT NULL,
  entity_type TEXT NOT NULL DEFAULT '',
  entity_id TEXT,
  payload_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','SENT','FAILED','CANCELLED')),
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  sent_at TEXT,
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (connection_id) REFERENCES integration_connections(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_integration_outbox_org ON integration_outbox(organization_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS cmms_work_order_links (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  connection_id TEXT NOT NULL,
  source_type TEXT NOT NULL CHECK (source_type IN ('CORRECTIVE_ACTION','ASSET','INSPECTION_FINDING','SAFETY_REPORT')),
  source_id TEXT NOT NULL,
  external_work_order_id TEXT,
  external_status TEXT NOT NULL DEFAULT 'QUEUED',
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  created_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(organization_id, connection_id, source_type, source_id),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (connection_id) REFERENCES integration_connections(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS osha_ita_export_events (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  facility_id TEXT NOT NULL,
  calendar_year INTEGER NOT NULL,
  created_by_user_id TEXT NOT NULL,
  record_count INTEGER NOT NULL DEFAULT 0,
  export_format TEXT NOT NULL DEFAULT 'CSV',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_osha_ita_exports_org ON osha_ita_export_events(organization_id, facility_id, calendar_year);
