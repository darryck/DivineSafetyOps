PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS chemicals (
  id TEXT PRIMARY KEY,
  public_id TEXT NOT NULL UNIQUE,
  organization_id TEXT NOT NULL,
  facility_id TEXT NOT NULL,
  product_name TEXT NOT NULL,
  manufacturer TEXT NOT NULL DEFAULT '',
  product_code TEXT NOT NULL DEFAULT '',
  cas_number TEXT NOT NULL DEFAULT '',
  physical_form TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','ARCHIVED')),
  signal_word TEXT NOT NULL DEFAULT 'NONE' CHECK (signal_word IN ('NONE','WARNING','DANGER')),
  hazard_summary TEXT NOT NULL DEFAULT '',
  ppe_guidance TEXT NOT NULL DEFAULT '',
  storage_guidance TEXT NOT NULL DEFAULT '',
  first_aid_guidance TEXT NOT NULL DEFAULT '',
  spill_guidance TEXT NOT NULL DEFAULT '',
  training_required INTEGER NOT NULL DEFAULT 0 CHECK (training_required IN (0,1)),
  training_course_id TEXT,
  hazcom_review_status TEXT NOT NULL DEFAULT 'PENDING_REVIEW' CHECK (hazcom_review_status IN ('PENDING_REVIEW','APPROVED','NEEDS_ACTION')),
  hazcom_review_notes TEXT NOT NULL DEFAULT '',
  hazcom_reviewed_by_user_id TEXT,
  hazcom_reviewed_at TEXT,
  review_task_id TEXT,
  current_sds_revision_id TEXT,
  qr_token TEXT NOT NULL UNIQUE,
  created_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE CASCADE,
  FOREIGN KEY (training_course_id) REFERENCES training_courses(id) ON DELETE SET NULL,
  FOREIGN KEY (hazcom_reviewed_by_user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (review_task_id) REFERENCES tasks(id) ON DELETE SET NULL,
  FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_chemicals_org_status ON chemicals(organization_id, status, hazcom_review_status);
CREATE INDEX IF NOT EXISTS idx_chemicals_facility ON chemicals(facility_id, status, product_name);
CREATE INDEX IF NOT EXISTS idx_chemicals_review ON chemicals(organization_id, hazcom_review_status, updated_at);

CREATE TABLE IF NOT EXISTS chemical_locations (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  chemical_id TEXT NOT NULL,
  location_name TEXT NOT NULL,
  quantity REAL,
  quantity_unit TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  created_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (chemical_id) REFERENCES chemicals(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_chemical_locations_chemical ON chemical_locations(chemical_id, active, location_name);

CREATE TABLE IF NOT EXISTS chemical_hazards (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  chemical_id TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('PHYSICAL','HEALTH','ENVIRONMENTAL','OTHER')),
  hazard_code TEXT NOT NULL DEFAULT '',
  hazard_text TEXT NOT NULL,
  created_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (chemical_id) REFERENCES chemicals(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE RESTRICT,
  UNIQUE (chemical_id, category, hazard_code, hazard_text)
);
CREATE INDEX IF NOT EXISTS idx_chemical_hazards_chemical ON chemical_hazards(chemical_id, category);

CREATE TABLE IF NOT EXISTS chemical_sds_revisions (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  chemical_id TEXT NOT NULL,
  revision_label TEXT NOT NULL DEFAULT '',
  revision_date TEXT,
  received_date TEXT,
  object_key TEXT NOT NULL UNIQUE,
  file_name TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  is_current INTEGER NOT NULL DEFAULT 1 CHECK (is_current IN (0,1)),
  uploaded_by_user_id TEXT NOT NULL,
  uploaded_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (chemical_id) REFERENCES chemicals(id) ON DELETE CASCADE,
  FOREIGN KEY (uploaded_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_chemical_sds_chemical ON chemical_sds_revisions(chemical_id, is_current, uploaded_at DESC);

CREATE TABLE IF NOT EXISTS chemical_training_targets (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  chemical_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  added_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (chemical_id) REFERENCES chemicals(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (added_by_user_id) REFERENCES users(id) ON DELETE RESTRICT,
  UNIQUE (chemical_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_chemical_training_targets ON chemical_training_targets(chemical_id, active, user_id);

CREATE TABLE IF NOT EXISTS chemical_training_links (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  chemical_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  training_assignment_id TEXT NOT NULL,
  triggered_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (chemical_id) REFERENCES chemicals(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (training_assignment_id) REFERENCES training_assignments(id) ON DELETE CASCADE,
  FOREIGN KEY (triggered_by_user_id) REFERENCES users(id) ON DELETE RESTRICT,
  UNIQUE (chemical_id, training_assignment_id)
);
CREATE INDEX IF NOT EXISTS idx_chemical_training_links ON chemical_training_links(chemical_id, user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS chemical_events (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  chemical_id TEXT NOT NULL,
  user_id TEXT,
  event_type TEXT NOT NULL,
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (chemical_id) REFERENCES chemicals(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_chemical_events ON chemical_events(chemical_id, created_at DESC);
