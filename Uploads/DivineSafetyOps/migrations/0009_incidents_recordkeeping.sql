PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS incidents (
  id TEXT PRIMARY KEY,
  public_id TEXT NOT NULL UNIQUE,
  organization_id TEXT NOT NULL,
  facility_id TEXT NOT NULL,
  safety_report_id TEXT,
  task_id TEXT NOT NULL UNIQUE,
  incident_type TEXT NOT NULL CHECK (incident_type IN ('INJURY','ILLNESS','NEAR_MISS','PROPERTY_DAMAGE','ENVIRONMENTAL','OTHER')),
  status TEXT NOT NULL DEFAULT 'UNDER_INVESTIGATION' CHECK (status IN ('DRAFT','UNDER_INVESTIGATION','RECORDABILITY_REVIEW','CLOSED')),
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  location_text TEXT NOT NULL DEFAULT '',
  occurred_at TEXT NOT NULL,
  employer_learned_at TEXT NOT NULL,
  affected_person_name TEXT NOT NULL DEFAULT '',
  affected_person_job_title TEXT NOT NULL DEFAULT '',
  injury_illness_description TEXT NOT NULL DEFAULT '',
  body_part TEXT NOT NULL DEFAULT '',
  treatment_description TEXT NOT NULL DEFAULT '',
  privacy_case INTEGER NOT NULL DEFAULT 0 CHECK (privacy_case IN (0,1)),
  fatality INTEGER NOT NULL DEFAULT 0 CHECK (fatality IN (0,1)),
  inpatient_hospitalization INTEGER NOT NULL DEFAULT 0 CHECK (inpatient_hospitalization IN (0,1)),
  amputation INTEGER NOT NULL DEFAULT 0 CHECK (amputation IN (0,1)),
  loss_of_eye INTEGER NOT NULL DEFAULT 0 CHECK (loss_of_eye IN (0,1)),
  severe_reporting_status TEXT NOT NULL DEFAULT 'NOT_REQUIRED' CHECK (severe_reporting_status IN ('NOT_REQUIRED','PENDING_REVIEW','REPORTED','NOT_REPORTABLE')),
  severe_reporting_deadline TEXT,
  severe_reported_at TEXT,
  severe_reporting_notes TEXT NOT NULL DEFAULT '',
  recordability_status TEXT NOT NULL DEFAULT 'PENDING' CHECK (recordability_status IN ('PENDING','NOT_RECORDABLE','RECORDABLE')),
  recordability_rationale TEXT NOT NULL DEFAULT '',
  recordability_decided_at TEXT,
  recordability_decided_by_user_id TEXT,
  case_classification TEXT NOT NULL DEFAULT 'OTHER_RECORDABLE' CHECK (case_classification IN ('DEATH','DAYS_AWAY','JOB_TRANSFER_RESTRICTION','OTHER_RECORDABLE')),
  days_away INTEGER NOT NULL DEFAULT 0 CHECK (days_away >= 0),
  days_restricted INTEGER NOT NULL DEFAULT 0 CHECK (days_restricted >= 0),
  health_outcome_type TEXT NOT NULL DEFAULT 'INJURY' CHECK (health_outcome_type IN ('INJURY','SKIN_DISORDER','RESPIRATORY_CONDITION','POISONING','HEARING_LOSS','OTHER_ILLNESS')),
  assigned_to_user_id TEXT,
  created_by_user_id TEXT NOT NULL,
  closed_at TEXT,
  closed_by_user_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE CASCADE,
  FOREIGN KEY (safety_report_id) REFERENCES safety_reports(id) ON DELETE SET NULL,
  FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE,
  FOREIGN KEY (assigned_to_user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE RESTRICT,
  FOREIGN KEY (recordability_decided_by_user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (closed_by_user_id) REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_incidents_org_status ON incidents(organization_id, status, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_incidents_facility ON incidents(facility_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_incidents_recordability ON incidents(organization_id, recordability_status, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_incidents_severe ON incidents(organization_id, severe_reporting_status, severe_reporting_deadline);

CREATE TABLE IF NOT EXISTS incident_investigations (
  incident_id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  immediate_causes TEXT NOT NULL DEFAULT '',
  root_causes TEXT NOT NULL DEFAULT '',
  contributing_factors TEXT NOT NULL DEFAULT '',
  corrective_summary TEXT NOT NULL DEFAULT '',
  investigator_user_id TEXT,
  started_at TEXT,
  completed_at TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (incident_id) REFERENCES incidents(id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (investigator_user_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS incident_witnesses (
  id TEXT PRIMARY KEY,
  incident_id TEXT NOT NULL,
  organization_id TEXT NOT NULL,
  name TEXT NOT NULL,
  contact TEXT NOT NULL DEFAULT '',
  statement TEXT NOT NULL DEFAULT '',
  created_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (incident_id) REFERENCES incidents(id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_incident_witnesses_incident ON incident_witnesses(incident_id, created_at);

CREATE TABLE IF NOT EXISTS incident_attachments (
  id TEXT PRIMARY KEY,
  incident_id TEXT NOT NULL,
  organization_id TEXT NOT NULL,
  object_key TEXT NOT NULL UNIQUE,
  file_name TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  uploaded_by_user_id TEXT NOT NULL,
  uploaded_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (incident_id) REFERENCES incidents(id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (uploaded_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_incident_attachments_incident ON incident_attachments(incident_id, uploaded_at);

CREATE TABLE IF NOT EXISTS incident_events (
  id TEXT PRIMARY KEY,
  incident_id TEXT NOT NULL,
  organization_id TEXT NOT NULL,
  user_id TEXT,
  event_type TEXT NOT NULL,
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (incident_id) REFERENCES incidents(id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_incident_events_incident ON incident_events(incident_id, created_at);

CREATE TABLE IF NOT EXISTS osha_annual_establishment_data (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  facility_id TEXT NOT NULL,
  calendar_year INTEGER NOT NULL CHECK (calendar_year BETWEEN 1900 AND 2200),
  annual_average_employees INTEGER CHECK (annual_average_employees IS NULL OR annual_average_employees >= 0),
  total_hours_worked REAL CHECK (total_hours_worked IS NULL OR total_hours_worked >= 0),
  certified_by_user_id TEXT,
  certified_at TEXT,
  certification_title TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE CASCADE,
  FOREIGN KEY (certified_by_user_id) REFERENCES users(id) ON DELETE SET NULL,
  UNIQUE (facility_id, calendar_year)
);
CREATE INDEX IF NOT EXISTS idx_osha_annual_org_year ON osha_annual_establishment_data(organization_id, calendar_year, facility_id);
