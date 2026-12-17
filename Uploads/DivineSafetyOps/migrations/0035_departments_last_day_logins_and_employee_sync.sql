PRAGMA foreign_keys = ON;

-- 1. Departments become a list admins manage, like job types and equipment.
CREATE TABLE IF NOT EXISTS departments (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name TEXT NOT NULL COLLATE NOCASE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (organization_id, name)
);
ALTER TABLE employee_training_profiles ADD COLUMN department_id TEXT REFERENCES departments(id);
INSERT INTO departments (id, organization_id, name)
SELECT lower(hex(randomblob(16))), organization_id, trim(department) FROM employee_training_profiles WHERE trim(department) != '' GROUP BY organization_id, lower(trim(department));
UPDATE employee_training_profiles SET department_id = (SELECT d.id FROM departments d WHERE d.organization_id=employee_training_profiles.organization_id AND d.name=trim(employee_training_profiles.department)) WHERE trim(department) != '';
ALTER TABLE employee_training_profiles DROP COLUMN department;
CREATE INDEX IF NOT EXISTS idx_employee_profiles_department ON employee_training_profiles(department_id);

-- 2. Last day with the company. Access ends when that date begins in the organization's time zone.
ALTER TABLE employee_training_profiles ADD COLUMN last_day TEXT;
CREATE INDEX IF NOT EXISTS idx_employee_profiles_last_day ON employee_training_profiles(last_day) WHERE last_day IS NOT NULL AND archived_at IS NULL;
ALTER TABLE organizations ADD COLUMN timezone TEXT;

-- 3. A login can be made for someone directly. work_email is where it would go until they have one.
ALTER TABLE employee_training_profiles ADD COLUMN work_email TEXT;
ALTER TABLE users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0 CHECK (must_change_password IN (0,1));

-- 4. Employee sync: HR platforms and shared spreadsheets use the existing connections, with their credential encrypted.
ALTER TABLE integration_connections ADD COLUMN secret_ciphertext TEXT;
ALTER TABLE integration_connections ADD COLUMN secret_iv TEXT;
ALTER TABLE external_directory_people ADD COLUMN last_day TEXT;
ALTER TABLE directory_sync_runs ADD COLUMN summary_json TEXT NOT NULL DEFAULT '{}';
-- Directory connections are read in full each time now, so the old Microsoft change markers are no longer used.
UPDATE integration_sync_cursors SET cursor_value=NULL WHERE cursor_type='MICROSOFT_GRAPH_USERS_DELTA';

-- Only real employee IDs are kept as such. People are linked to their source by external_directory_people instead of by a platform's internal key.
UPDATE employee_training_profiles SET hr_employee_id=NULL WHERE hr_employee_id GLOB '????????-????-????-????-????????????';

-- 5. Invitations from before names were asked for get an employee record too, named by their email until someone fills it in.
INSERT INTO users (id, email, name, password_hash, password_salt)
SELECT 'invited-' || id, 'invited-' || id || '@no-login.invalid', email, 'NO_LOGIN', '' FROM invitations WHERE person_user_id IS NULL AND accepted_at IS NULL AND cancelled_at IS NULL;
INSERT INTO employee_training_profiles (id, organization_id, user_id, no_login, employee_number, first_name, work_email)
SELECT lower(hex(randomblob(16))), i.organization_id, 'invited-' || i.id, 1,
  (SELECT COALESCE(MAX(n.employee_number), 0) FROM employee_training_profiles n WHERE n.organization_id=i.organization_id) + ROW_NUMBER() OVER (PARTITION BY i.organization_id ORDER BY i.created_at, i.rowid), i.email, i.email
FROM invitations i WHERE i.person_user_id IS NULL AND i.accepted_at IS NULL AND i.cancelled_at IS NULL;
UPDATE invitations SET person_user_id = 'invited-' || id WHERE person_user_id IS NULL AND accepted_at IS NULL AND cancelled_at IS NULL;
