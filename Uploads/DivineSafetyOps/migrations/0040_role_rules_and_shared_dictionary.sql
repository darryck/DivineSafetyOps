PRAGMA foreign_keys = ON;

-- 1. Rules that give imported employees their role in the app. The first rule that fits, from the top, decides.
CREATE TABLE IF NOT EXISTS role_rules (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('ADMIN','EHS_ADMIN','SAFETY_MANAGER','SUPERVISOR','EMPLOYEE','AUDITOR','OCC_HEALTH','EXECUTIVE')),
  has_reports INTEGER NOT NULL DEFAULT 0 CHECK (has_reports IN (0,1)),
  created_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_role_rules_organization ON role_rules(organization_id, position);
CREATE TABLE IF NOT EXISTS role_rule_job_types (
  rule_id TEXT NOT NULL REFERENCES role_rules(id) ON DELETE CASCADE,
  job_type_id TEXT NOT NULL REFERENCES training_job_types(id),
  PRIMARY KEY (rule_id, job_type_id)
);
CREATE INDEX IF NOT EXISTS idx_role_rule_job_types ON role_rule_job_types(job_type_id);
CREATE TABLE IF NOT EXISTS role_rule_departments (
  rule_id TEXT NOT NULL REFERENCES role_rules(id) ON DELETE CASCADE,
  department_id TEXT NOT NULL REFERENCES departments(id),
  PRIMARY KEY (rule_id, department_id)
);
CREATE INDEX IF NOT EXISTS idx_role_rule_departments ON role_rule_departments(department_id);
CREATE TABLE IF NOT EXISTS role_rule_facilities (
  rule_id TEXT NOT NULL REFERENCES role_rules(id) ON DELETE CASCADE,
  facility_id TEXT NOT NULL REFERENCES facilities(id) ON DELETE CASCADE,
  PRIMARY KEY (rule_id, facility_id)
);
CREATE INDEX IF NOT EXISTS idx_role_rule_facilities ON role_rule_facilities(facility_id);

-- 2. Who decided somebody's role: a rule, a person, or nobody yet (the usual Employee). Rules never change what a person chose.
--    app_role is the role somebody gets once they have a login. With a login or an open invitation, the role is there.
ALTER TABLE employee_training_profiles ADD COLUMN app_role TEXT;
ALTER TABLE employee_training_profiles ADD COLUMN role_by TEXT NOT NULL DEFAULT '' CHECK (role_by IN ('','RULE','PERSON'));
UPDATE employee_training_profiles SET role_by='PERSON' WHERE EXISTS (SELECT 1 FROM memberships m WHERE m.user_id=employee_training_profiles.user_id AND m.organization_id=employee_training_profiles.organization_id AND m.role!='EMPLOYEE')
  OR EXISTS (SELECT 1 FROM invitations i WHERE i.person_user_id=employee_training_profiles.user_id AND i.organization_id=employee_training_profiles.organization_id AND i.accepted_at IS NULL AND i.cancelled_at IS NULL AND i.role!='EMPLOYEE');

-- 3. Words people here added to the spell check. They count for everybody in the organization.
CREATE TABLE IF NOT EXISTS organization_words (
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  word TEXT NOT NULL COLLATE NOCASE,
  added_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (organization_id, word)
);
