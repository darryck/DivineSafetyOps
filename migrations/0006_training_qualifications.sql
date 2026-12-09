PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS training_courses (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'SAFETY',
  delivery_type TEXT NOT NULL DEFAULT 'INSTRUCTOR_LED' CHECK (delivery_type IN ('INSTRUCTOR_LED','ONLINE','TOOLBOX_TALK','ON_THE_JOB','DOCUMENT_REVIEW','OTHER')),
  regulatory_citation TEXT,
  source_url TEXT,
  duration_minutes INTEGER CHECK (duration_minutes IS NULL OR duration_minutes >= 0),
  passing_score INTEGER CHECK (passing_score IS NULL OR (passing_score >= 0 AND passing_score <= 100)),
  acknowledgment_required INTEGER NOT NULL DEFAULT 1 CHECK (acknowledgment_required IN (0,1)),
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  starter_key TEXT,
  created_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE RESTRICT,
  UNIQUE (organization_id, starter_key)
);

CREATE INDEX IF NOT EXISTS idx_training_courses_org
  ON training_courses(organization_id, active, title);

CREATE TABLE IF NOT EXISTS employee_training_profiles (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  primary_facility_id TEXT,
  job_title TEXT NOT NULL DEFAULT '',
  department TEXT NOT NULL DEFAULT '',
  equipment_tags_json TEXT NOT NULL DEFAULT '[]',
  hazard_tags_json TEXT NOT NULL DEFAULT '[]',
  notes TEXT NOT NULL DEFAULT '',
  updated_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (primary_facility_id) REFERENCES facilities(id) ON DELETE SET NULL,
  FOREIGN KEY (updated_by_user_id) REFERENCES users(id) ON DELETE RESTRICT,
  UNIQUE (organization_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_employee_training_profiles_org
  ON employee_training_profiles(organization_id, primary_facility_id, user_id);

CREATE TABLE IF NOT EXISTS training_requirements (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  course_id TEXT NOT NULL,
  facility_id TEXT,
  name TEXT NOT NULL,
  training_type TEXT NOT NULL DEFAULT 'AWARENESS' CHECK (training_type IN ('AWARENESS','AUTHORIZED','QUALIFIED','SUPERVISOR','REFRESHER','CERTIFICATION')),
  required_roles_json TEXT NOT NULL DEFAULT '[]',
  equipment_tags_json TEXT NOT NULL DEFAULT '[]',
  hazard_tags_json TEXT NOT NULL DEFAULT '[]',
  due_within_days INTEGER NOT NULL DEFAULT 30 CHECK (due_within_days >= 0 AND due_within_days <= 3650),
  recurrence_months INTEGER CHECK (recurrence_months IS NULL OR (recurrence_months >= 1 AND recurrence_months <= 120)),
  evidence_required INTEGER NOT NULL DEFAULT 0 CHECK (evidence_required IN (0,1)),
  verification_required INTEGER NOT NULL DEFAULT 1 CHECK (verification_required IN (0,1)),
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  created_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (course_id) REFERENCES training_courses(id) ON DELETE CASCADE,
  FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_training_requirements_org
  ON training_requirements(organization_id, active, facility_id, course_id);

CREATE TABLE IF NOT EXISTS training_assignments (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  facility_id TEXT,
  course_id TEXT NOT NULL,
  requirement_id TEXT,
  employee_user_id TEXT NOT NULL,
  task_id TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'ASSIGNED' CHECK (status IN ('ASSIGNED','IN_PROGRESS','COMPLETED','VERIFIED','EXPIRED','WAIVED')),
  due_date TEXT,
  assigned_at TEXT NOT NULL DEFAULT (datetime('now')),
  started_at TEXT,
  completed_at TEXT,
  completed_by_user_id TEXT,
  verified_at TEXT,
  verified_by_user_id TEXT,
  expires_at TEXT,
  score INTEGER CHECK (score IS NULL OR (score >= 0 AND score <= 100)),
  acknowledgment_text TEXT NOT NULL DEFAULT '',
  completion_notes TEXT NOT NULL DEFAULT '',
  waiver_reason TEXT NOT NULL DEFAULT '',
  source_assignment_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE SET NULL,
  FOREIGN KEY (course_id) REFERENCES training_courses(id) ON DELETE CASCADE,
  FOREIGN KEY (requirement_id) REFERENCES training_requirements(id) ON DELETE SET NULL,
  FOREIGN KEY (employee_user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE,
  FOREIGN KEY (completed_by_user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (verified_by_user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (source_assignment_id) REFERENCES training_assignments(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_training_assignments_org_status
  ON training_assignments(organization_id, status, due_date);
CREATE INDEX IF NOT EXISTS idx_training_assignments_employee
  ON training_assignments(employee_user_id, status, due_date);
CREATE INDEX IF NOT EXISTS idx_training_assignments_expiry
  ON training_assignments(organization_id, expires_at, status);

CREATE TABLE IF NOT EXISTS training_assignment_events (
  id TEXT PRIMARY KEY,
  assignment_id TEXT NOT NULL,
  organization_id TEXT NOT NULL,
  user_id TEXT,
  event_type TEXT NOT NULL,
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (assignment_id) REFERENCES training_assignments(id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_training_assignment_events_assignment
  ON training_assignment_events(assignment_id, created_at ASC);

CREATE TABLE IF NOT EXISTS training_attachments (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  assignment_id TEXT,
  certification_id TEXT,
  object_key TEXT NOT NULL UNIQUE,
  file_name TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  uploaded_by_user_id TEXT,
  uploaded_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (assignment_id) REFERENCES training_assignments(id) ON DELETE CASCADE,
  FOREIGN KEY (uploaded_by_user_id) REFERENCES users(id) ON DELETE SET NULL,
  CHECK ((assignment_id IS NOT NULL AND certification_id IS NULL) OR (assignment_id IS NULL AND certification_id IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS idx_training_attachments_assignment
  ON training_attachments(assignment_id, uploaded_at ASC);

CREATE TABLE IF NOT EXISTS employee_certifications (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  facility_id TEXT,
  title TEXT NOT NULL,
  issuer TEXT NOT NULL DEFAULT '',
  credential_number TEXT NOT NULL DEFAULT '',
  issued_date TEXT,
  expiration_date TEXT,
  renewal_required INTEGER NOT NULL DEFAULT 1 CHECK (renewal_required IN (0,1)),
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','EXPIRED','REVOKED','PENDING_RENEWAL')),
  renewal_task_id TEXT UNIQUE,
  notes TEXT NOT NULL DEFAULT '',
  created_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE SET NULL,
  FOREIGN KEY (renewal_task_id) REFERENCES tasks(id) ON DELETE SET NULL,
  FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_employee_certifications_org_expiry
  ON employee_certifications(organization_id, expiration_date, status);
CREATE INDEX IF NOT EXISTS idx_employee_certifications_user
  ON employee_certifications(user_id, status, expiration_date);

-- training_attachments references employee_certifications by ID without a foreign key because
-- SQLite cannot add the circular table reference cleanly in the same portable migration.
