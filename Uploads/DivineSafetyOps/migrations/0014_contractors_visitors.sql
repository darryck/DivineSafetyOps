PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS contractor_companies (
  id TEXT PRIMARY KEY,
  public_id TEXT NOT NULL UNIQUE,
  organization_id TEXT NOT NULL,
  name TEXT NOT NULL,
  trade_name TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','APPROVED','REJECTED','SUSPENDED','INACTIVE')),
  contact_name TEXT NOT NULL DEFAULT '',
  contact_email TEXT NOT NULL DEFAULT '',
  contact_phone TEXT NOT NULL DEFAULT '',
  vendor_number TEXT NOT NULL DEFAULT '',
  scope_of_work TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  approved_at TEXT,
  approved_by_user_id TEXT,
  created_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (approved_by_user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_contractor_companies_org_status ON contractor_companies(organization_id, status, name);

CREATE TABLE IF NOT EXISTS contractor_company_facilities (
  company_id TEXT NOT NULL,
  facility_id TEXT NOT NULL,
  organization_id TEXT NOT NULL,
  PRIMARY KEY (company_id, facility_id),
  FOREIGN KEY (company_id) REFERENCES contractor_companies(id) ON DELETE CASCADE,
  FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_contractor_company_facilities_org ON contractor_company_facilities(organization_id, facility_id, company_id);

CREATE TABLE IF NOT EXISTS contractor_workers (
  id TEXT PRIMARY KEY,
  public_id TEXT NOT NULL UNIQUE,
  organization_id TEXT NOT NULL,
  company_id TEXT NOT NULL,
  name TEXT NOT NULL,
  email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  job_title TEXT NOT NULL DEFAULT '',
  employee_number TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','INACTIVE','SUSPENDED')),
  emergency_contact TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (company_id) REFERENCES contractor_companies(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_contractor_workers_company ON contractor_workers(organization_id, company_id, status, name);

CREATE TABLE IF NOT EXISTS contractor_documents (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  company_id TEXT NOT NULL,
  worker_id TEXT,
  document_type TEXT NOT NULL CHECK (document_type IN ('INSURANCE','CERTIFICATION','LICENSE','TRAINING','OTHER')),
  title TEXT NOT NULL,
  document_number TEXT NOT NULL DEFAULT '',
  issuer TEXT NOT NULL DEFAULT '',
  issue_date TEXT,
  expiration_date TEXT,
  object_key TEXT NOT NULL,
  file_name TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  uploaded_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (company_id) REFERENCES contractor_companies(id) ON DELETE CASCADE,
  FOREIGN KEY (worker_id) REFERENCES contractor_workers(id) ON DELETE CASCADE,
  FOREIGN KEY (uploaded_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_contractor_documents_expiry ON contractor_documents(organization_id, expiration_date, document_type);
CREATE INDEX IF NOT EXISTS idx_contractor_documents_company ON contractor_documents(company_id, worker_id, document_type);

CREATE TABLE IF NOT EXISTS contractor_orientations (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  company_id TEXT NOT NULL,
  worker_id TEXT NOT NULL,
  facility_id TEXT NOT NULL,
  orientation_name TEXT NOT NULL,
  orientation_version TEXT NOT NULL DEFAULT '',
  safety_rules_version TEXT NOT NULL DEFAULT '',
  safety_rules_acknowledged INTEGER NOT NULL DEFAULT 0 CHECK (safety_rules_acknowledged IN (0,1)),
  completed_date TEXT NOT NULL,
  expiration_date TEXT,
  completed_by_user_id TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (company_id) REFERENCES contractor_companies(id) ON DELETE CASCADE,
  FOREIGN KEY (worker_id) REFERENCES contractor_workers(id) ON DELETE CASCADE,
  FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE CASCADE,
  FOREIGN KEY (completed_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_contractor_orientations_worker_facility ON contractor_orientations(worker_id, facility_id, completed_date DESC);

CREATE TABLE IF NOT EXISTS contractor_access_passes (
  id TEXT PRIMARY KEY,
  public_id TEXT NOT NULL UNIQUE,
  organization_id TEXT NOT NULL,
  company_id TEXT NOT NULL,
  worker_id TEXT NOT NULL,
  facility_id TEXT NOT NULL,
  task_id TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','APPROVED','DENIED','REVOKED','EXPIRED','CANCELLED')),
  purpose TEXT NOT NULL,
  work_area TEXT NOT NULL DEFAULT '',
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  host_user_id TEXT,
  approved_at TEXT,
  approved_by_user_id TEXT,
  approval_notes TEXT NOT NULL DEFAULT '',
  badge_number TEXT NOT NULL DEFAULT '',
  created_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (company_id) REFERENCES contractor_companies(id) ON DELETE CASCADE,
  FOREIGN KEY (worker_id) REFERENCES contractor_workers(id) ON DELETE CASCADE,
  FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE CASCADE,
  FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE,
  FOREIGN KEY (host_user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (approved_by_user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_contractor_access_org_status ON contractor_access_passes(organization_id, status, start_date, end_date);
CREATE INDEX IF NOT EXISTS idx_contractor_access_worker ON contractor_access_passes(worker_id, facility_id, status);

CREATE TABLE IF NOT EXISTS contractor_safety_events (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  company_id TEXT NOT NULL,
  worker_id TEXT,
  facility_id TEXT,
  event_type TEXT NOT NULL CHECK (event_type IN ('HAZARD_REPORT','INCIDENT','CORRECTIVE_ACTION','NEAR_MISS','POSITIVE','OTHER')),
  event_date TEXT NOT NULL,
  report_id TEXT,
  incident_id TEXT,
  corrective_action_id TEXT,
  summary TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  created_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (company_id) REFERENCES contractor_companies(id) ON DELETE CASCADE,
  FOREIGN KEY (worker_id) REFERENCES contractor_workers(id) ON DELETE SET NULL,
  FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE SET NULL,
  FOREIGN KEY (report_id) REFERENCES safety_reports(id) ON DELETE SET NULL,
  FOREIGN KEY (incident_id) REFERENCES incidents(id) ON DELETE SET NULL,
  FOREIGN KEY (corrective_action_id) REFERENCES corrective_actions(id) ON DELETE SET NULL,
  FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_contractor_safety_events_company ON contractor_safety_events(company_id, event_date DESC);

CREATE TABLE IF NOT EXISTS visitor_entries (
  id TEXT PRIMARY KEY,
  public_id TEXT NOT NULL UNIQUE,
  organization_id TEXT NOT NULL,
  facility_id TEXT NOT NULL,
  visitor_name TEXT NOT NULL,
  visitor_company TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  host_user_id TEXT,
  purpose TEXT NOT NULL,
  planned_arrival TEXT,
  planned_departure TEXT,
  status TEXT NOT NULL DEFAULT 'PRE_REGISTERED' CHECK (status IN ('PRE_REGISTERED','CHECKED_IN','CHECKED_OUT','DENIED','CANCELLED')),
  badge_number TEXT NOT NULL DEFAULT '',
  safety_briefing_acknowledged INTEGER NOT NULL DEFAULT 0 CHECK (safety_briefing_acknowledged IN (0,1)),
  safety_briefing_version TEXT NOT NULL DEFAULT '',
  checked_in_at TEXT,
  checked_out_at TEXT,
  notes TEXT NOT NULL DEFAULT '',
  created_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE CASCADE,
  FOREIGN KEY (host_user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_visitor_entries_org_status ON visitor_entries(organization_id, status, planned_arrival);
CREATE INDEX IF NOT EXISTS idx_visitor_entries_facility ON visitor_entries(facility_id, status, checked_in_at);

CREATE TABLE IF NOT EXISTS contractor_events (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  company_id TEXT,
  worker_id TEXT,
  access_pass_id TEXT,
  visitor_entry_id TEXT,
  user_id TEXT,
  event_type TEXT NOT NULL,
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (company_id) REFERENCES contractor_companies(id) ON DELETE CASCADE,
  FOREIGN KEY (worker_id) REFERENCES contractor_workers(id) ON DELETE CASCADE,
  FOREIGN KEY (access_pass_id) REFERENCES contractor_access_passes(id) ON DELETE CASCADE,
  FOREIGN KEY (visitor_entry_id) REFERENCES visitor_entries(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_contractor_events_company ON contractor_events(company_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_contractor_events_access ON contractor_events(access_pass_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_contractor_events_visitor ON contractor_events(visitor_entry_id, created_at DESC);
