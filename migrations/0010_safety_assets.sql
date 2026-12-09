PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS safety_assets (
  id TEXT PRIMARY KEY,
  public_id TEXT NOT NULL UNIQUE,
  organization_id TEXT NOT NULL,
  facility_id TEXT NOT NULL,
  asset_tag TEXT NOT NULL,
  asset_type TEXT NOT NULL CHECK (asset_type IN ('FORKLIFT','MACHINE','FIRE_EXTINGUISHER','LADDER','RESPIRATOR','FALL_PROTECTION','EMERGENCY_SHOWER','AED','OTHER')),
  name TEXT NOT NULL,
  manufacturer TEXT NOT NULL DEFAULT '',
  model TEXT NOT NULL DEFAULT '',
  serial_number TEXT NOT NULL DEFAULT '',
  location_text TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','OUT_OF_SERVICE','RETIRED')),
  requires_authorization INTEGER NOT NULL DEFAULT 0 CHECK (requires_authorization IN (0,1)),
  inspection_interval_days INTEGER CHECK (inspection_interval_days IS NULL OR (inspection_interval_days >= 1 AND inspection_interval_days <= 3650)),
  maintenance_interval_days INTEGER CHECK (maintenance_interval_days IS NULL OR (maintenance_interval_days >= 1 AND maintenance_interval_days <= 3650)),
  last_inspection_date TEXT,
  next_inspection_date TEXT,
  last_maintenance_date TEXT,
  next_maintenance_date TEXT,
  inspection_task_id TEXT,
  maintenance_task_id TEXT,
  safety_notes TEXT NOT NULL DEFAULT '',
  qr_token TEXT NOT NULL UNIQUE,
  created_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE CASCADE,
  FOREIGN KEY (inspection_task_id) REFERENCES tasks(id) ON DELETE SET NULL,
  FOREIGN KEY (maintenance_task_id) REFERENCES tasks(id) ON DELETE SET NULL,
  FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE RESTRICT,
  UNIQUE (organization_id, asset_tag)
);
CREATE INDEX IF NOT EXISTS idx_safety_assets_org_status ON safety_assets(organization_id, status, asset_type);
CREATE INDEX IF NOT EXISTS idx_safety_assets_facility ON safety_assets(facility_id, status, name);
CREATE INDEX IF NOT EXISTS idx_safety_assets_inspection_due ON safety_assets(organization_id, next_inspection_date, status);
CREATE INDEX IF NOT EXISTS idx_safety_assets_maintenance_due ON safety_assets(organization_id, next_maintenance_date, status);

CREATE TABLE IF NOT EXISTS asset_authorizations (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  asset_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  authorization_type TEXT NOT NULL DEFAULT 'OPERATOR' CHECK (authorization_type IN ('OPERATOR','INSPECTOR','MAINTENANCE','OTHER')),
  qualification TEXT NOT NULL DEFAULT '',
  expires_on TEXT,
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','EXPIRED','REVOKED')),
  granted_by_user_id TEXT NOT NULL,
  granted_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (asset_id) REFERENCES safety_assets(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (granted_by_user_id) REFERENCES users(id) ON DELETE RESTRICT,
  UNIQUE (asset_id, user_id, authorization_type)
);
CREATE INDEX IF NOT EXISTS idx_asset_authorizations_asset ON asset_authorizations(asset_id, status, expires_on);
CREATE INDEX IF NOT EXISTS idx_asset_authorizations_user ON asset_authorizations(user_id, status, expires_on);

CREATE TABLE IF NOT EXISTS asset_inspections (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  asset_id TEXT NOT NULL,
  inspection_date TEXT NOT NULL,
  result TEXT NOT NULL CHECK (result IN ('PASS','FINDING','OUT_OF_SERVICE')),
  priority TEXT NOT NULL DEFAULT 'MEDIUM' CHECK (priority IN ('LOW','MEDIUM','HIGH','CRITICAL')),
  notes TEXT NOT NULL DEFAULT '',
  next_due_date TEXT,
  corrective_action_id TEXT,
  inspected_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (asset_id) REFERENCES safety_assets(id) ON DELETE CASCADE,
  FOREIGN KEY (corrective_action_id) REFERENCES corrective_actions(id) ON DELETE SET NULL,
  FOREIGN KEY (inspected_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_asset_inspections_asset ON asset_inspections(asset_id, inspection_date DESC);

CREATE TABLE IF NOT EXISTS asset_maintenance_records (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  asset_id TEXT NOT NULL,
  performed_on TEXT NOT NULL,
  service_type TEXT NOT NULL,
  description TEXT NOT NULL,
  result TEXT NOT NULL DEFAULT 'RETURNED_TO_SERVICE' CHECK (result IN ('RETURNED_TO_SERVICE','REMAINS_OUT_OF_SERVICE','OTHER')),
  work_order_ref TEXT NOT NULL DEFAULT '',
  cost_cents INTEGER CHECK (cost_cents IS NULL OR cost_cents >= 0),
  next_due_date TEXT,
  performed_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (asset_id) REFERENCES safety_assets(id) ON DELETE CASCADE,
  FOREIGN KEY (performed_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_asset_maintenance_asset ON asset_maintenance_records(asset_id, performed_on DESC);

CREATE TABLE IF NOT EXISTS asset_attachments (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  asset_id TEXT NOT NULL,
  attachment_type TEXT NOT NULL DEFAULT 'OTHER' CHECK (attachment_type IN ('PHOTO','MANUAL','CERTIFICATE','INSPECTION_EVIDENCE','MAINTENANCE_EVIDENCE','OTHER')),
  object_key TEXT NOT NULL UNIQUE,
  file_name TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  uploaded_by_user_id TEXT NOT NULL,
  uploaded_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (asset_id) REFERENCES safety_assets(id) ON DELETE CASCADE,
  FOREIGN KEY (uploaded_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_asset_attachments_asset ON asset_attachments(asset_id, uploaded_at);

CREATE TABLE IF NOT EXISTS asset_record_links (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  asset_id TEXT NOT NULL,
  record_type TEXT NOT NULL CHECK (record_type IN ('SAFETY_REPORT','INCIDENT','CORRECTIVE_ACTION','INSPECTION_RUN')),
  record_id TEXT NOT NULL,
  linked_by_user_id TEXT NOT NULL,
  linked_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (asset_id) REFERENCES safety_assets(id) ON DELETE CASCADE,
  FOREIGN KEY (linked_by_user_id) REFERENCES users(id) ON DELETE RESTRICT,
  UNIQUE (asset_id, record_type, record_id)
);
CREATE INDEX IF NOT EXISTS idx_asset_record_links_asset ON asset_record_links(asset_id, record_type, linked_at);

CREATE TABLE IF NOT EXISTS asset_events (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  asset_id TEXT NOT NULL,
  user_id TEXT,
  event_type TEXT NOT NULL,
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (asset_id) REFERENCES safety_assets(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_asset_events_asset ON asset_events(asset_id, created_at);
