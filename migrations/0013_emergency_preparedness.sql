PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS emergency_plans (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  facility_id TEXT NOT NULL,
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','ACTIVE','ARCHIVED')),
  coordinator_user_id TEXT,
  alarm_methods TEXT NOT NULL DEFAULT '',
  evacuation_procedures TEXT NOT NULL DEFAULT '',
  critical_operations TEXT NOT NULL DEFAULT '',
  rescue_medical TEXT NOT NULL DEFAULT '',
  reporting_procedures TEXT NOT NULL DEFAULT '',
  employee_accounting TEXT NOT NULL DEFAULT '',
  special_assistance TEXT NOT NULL DEFAULT '',
  effective_date TEXT,
  review_due_date TEXT,
  activated_at TEXT,
  activated_by_user_id TEXT,
  created_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE CASCADE,
  FOREIGN KEY (coordinator_user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (activated_by_user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_emergency_plans_org_facility ON emergency_plans(organization_id, facility_id, status);

CREATE TABLE IF NOT EXISTS emergency_contacts (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  facility_id TEXT NOT NULL,
  name TEXT NOT NULL,
  contact_role TEXT NOT NULL DEFAULT '',
  contact_type TEXT NOT NULL DEFAULT 'INTERNAL' CHECK (contact_type IN ('INTERNAL','EXTERNAL')),
  phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  priority INTEGER NOT NULL DEFAULT 100,
  notes TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  created_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_emergency_contacts_facility ON emergency_contacts(organization_id, facility_id, active, priority);

CREATE TABLE IF NOT EXISTS muster_points (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  facility_id TEXT NOT NULL,
  name TEXT NOT NULL,
  location_description TEXT NOT NULL,
  instructions TEXT NOT NULL DEFAULT '',
  capacity INTEGER,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  created_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_muster_points_facility ON muster_points(organization_id, facility_id, active);

CREATE TABLE IF NOT EXISTS emergency_drill_schedules (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  facility_id TEXT NOT NULL,
  title TEXT NOT NULL,
  drill_type TEXT NOT NULL DEFAULT 'EVACUATION' CHECK (drill_type IN ('EVACUATION','FIRE','SEVERE_WEATHER','CHEMICAL_RELEASE','MEDICAL','ACTIVE_THREAT','OTHER')),
  scenario TEXT NOT NULL DEFAULT '',
  recurrence_type TEXT NOT NULL DEFAULT 'ONE_TIME' CHECK (recurrence_type IN ('ONE_TIME','MONTHLY','QUARTERLY','SEMIANNUAL','ANNUAL','CUSTOM_DAYS')),
  custom_days INTEGER CHECK (custom_days IS NULL OR custom_days BETWEEN 1 AND 3650),
  next_due_date TEXT NOT NULL,
  lead_user_id TEXT,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  created_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE CASCADE,
  FOREIGN KEY (lead_user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_emergency_drill_schedules_due ON emergency_drill_schedules(organization_id, active, next_due_date);

CREATE TABLE IF NOT EXISTS emergency_drills (
  id TEXT PRIMARY KEY,
  public_id TEXT NOT NULL UNIQUE,
  organization_id TEXT NOT NULL,
  facility_id TEXT NOT NULL,
  schedule_id TEXT,
  task_id TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  drill_type TEXT NOT NULL CHECK (drill_type IN ('EVACUATION','FIRE','SEVERE_WEATHER','CHEMICAL_RELEASE','MEDICAL','ACTIVE_THREAT','OTHER')),
  scenario TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'SCHEDULED' CHECK (status IN ('SCHEDULED','IN_PROGRESS','COMPLETED','VERIFIED','CANCELLED')),
  scheduled_date TEXT NOT NULL,
  lead_user_id TEXT,
  started_at TEXT,
  ended_at TEXT,
  completion_notes TEXT NOT NULL DEFAULT '',
  verified_at TEXT,
  verified_by_user_id TEXT,
  verification_notes TEXT NOT NULL DEFAULT '',
  created_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE CASCADE,
  FOREIGN KEY (schedule_id) REFERENCES emergency_drill_schedules(id) ON DELETE SET NULL,
  FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE,
  FOREIGN KEY (lead_user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (verified_by_user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_emergency_drills_org_status ON emergency_drills(organization_id, status, scheduled_date);
CREATE INDEX IF NOT EXISTS idx_emergency_drills_facility ON emergency_drills(facility_id, status, scheduled_date);

CREATE TABLE IF NOT EXISTS emergency_drill_participants (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  drill_id TEXT NOT NULL,
  user_id TEXT,
  display_name TEXT NOT NULL,
  participant_role TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','ACCOUNTED','MISSING','EXCUSED')),
  muster_point_id TEXT,
  accounted_at TEXT,
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (drill_id) REFERENCES emergency_drills(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (muster_point_id) REFERENCES muster_points(id) ON DELETE SET NULL,
  UNIQUE (drill_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_emergency_drill_participants_drill ON emergency_drill_participants(drill_id, status);

CREATE TABLE IF NOT EXISTS emergency_drill_observations (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  drill_id TEXT NOT NULL,
  observation_type TEXT NOT NULL DEFAULT 'NOTE' CHECK (observation_type IN ('NOTE','POSITIVE','FINDING')),
  severity TEXT NOT NULL DEFAULT 'LOW' CHECK (severity IN ('LOW','MEDIUM','HIGH','CRITICAL')),
  description TEXT NOT NULL,
  corrective_action_id TEXT,
  created_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (drill_id) REFERENCES emergency_drills(id) ON DELETE CASCADE,
  FOREIGN KEY (corrective_action_id) REFERENCES corrective_actions(id) ON DELETE SET NULL,
  FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_emergency_drill_observations_drill ON emergency_drill_observations(drill_id, observation_type, created_at);

CREATE TABLE IF NOT EXISTS emergency_drill_events (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  drill_id TEXT NOT NULL,
  user_id TEXT,
  event_type TEXT NOT NULL,
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (drill_id) REFERENCES emergency_drills(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_emergency_drill_events_drill ON emergency_drill_events(drill_id, created_at);
