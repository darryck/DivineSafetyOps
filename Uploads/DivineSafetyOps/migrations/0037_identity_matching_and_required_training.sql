PRAGMA foreign_keys = ON;

-- 1. "Everyone" is something a person chooses for a training. Until now a training without any groups was required for
--    everyone by default, which also swept up training meant for the users of one machine.
ALTER TABLE training_courses ADD COLUMN assign_everyone INTEGER NOT NULL DEFAULT 0 CHECK (assign_everyone IN (0,1));
-- A group that names nobody in particular was another way of saying everyone.
CREATE TABLE migration_0037_open_groups AS
SELECT r.id, r.course_id FROM training_requirements r WHERE r.active=1
  AND COALESCE(NULLIF(trim(r.required_roles_json), ''), '[]')='[]' AND COALESCE(NULLIF(trim(r.hazard_tags_json), ''), '[]')='[]'
  AND NOT EXISTS (SELECT 1 FROM training_requirement_job_types x WHERE x.requirement_id=r.id)
  AND NOT EXISTS (SELECT 1 FROM training_requirement_facilities x WHERE x.requirement_id=r.id)
  AND NOT EXISTS (SELECT 1 FROM training_requirement_equipment x WHERE x.requirement_id=r.id);
-- Active training that everyone is assigned today stays that way. Drafts are asked about when they are turned on.
UPDATE training_courses SET assign_everyone=1 WHERE assign_mode='AUTO' AND (id IN (SELECT course_id FROM migration_0037_open_groups)
  OR (active=1 AND NOT EXISTS (SELECT 1 FROM training_requirements r WHERE r.course_id=training_courses.id AND r.active=1)));
UPDATE training_requirements SET active=0 WHERE id IN (SELECT id FROM migration_0037_open_groups);
DROP TABLE migration_0037_open_groups;

-- 2. Training the app takes back by itself (someone left, changed jobs, or had two records) is told apart from a waiver a
--    manager gave. A waiver keeps the training from being assigned again; this does not.
ALTER TABLE training_assignments ADD COLUMN withdrawn_at TEXT;
UPDATE training_assignments SET withdrawn_at=updated_at WHERE status='WAIVED' AND waiver_reason IN ('No longer on the employee list.', 'Duplicate after two records for the same person were joined.');

-- 3. Which HR source vouches for an employee ID. Empty means someone typed it here, which proves less.
ALTER TABLE employee_training_profiles ADD COLUMN hr_id_confirmed_by TEXT;
UPDATE employee_training_profiles SET hr_id_confirmed_by=(SELECT x.source_connection_id FROM external_directory_people x
  WHERE x.organization_id=employee_training_profiles.organization_id AND x.matched_user_id=employee_training_profiles.user_id AND x.employee_id=employee_training_profiles.hr_employee_id ORDER BY x.last_synced_at DESC LIMIT 1)
WHERE hr_employee_id IS NOT NULL;

-- 4. Names and email addresses someone had before, so they are still recognized after a change.
CREATE TABLE IF NOT EXISTS employee_former_identities (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  first_name TEXT NOT NULL DEFAULT '',
  middle_name TEXT NOT NULL DEFAULT '',
  last_name TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '' COLLATE NOCASE,
  replaced_at TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK (email != '' OR (first_name != '' AND last_name != ''))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_former_identities_once ON employee_former_identities(organization_id, user_id, first_name, middle_name, last_name, email);

-- 5. What an administrator decided about an entry the sync could not match for certain. user_id NULL: someone new.
CREATE TABLE IF NOT EXISTS employee_match_decisions (
  connection_id TEXT NOT NULL REFERENCES integration_connections(id) ON DELETE CASCADE,
  external_id TEXT NOT NULL,
  entry_name TEXT NOT NULL,
  user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  decided_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  decided_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (connection_id, external_id)
);

-- 6. What someone typed when the sign-in code had to tell apart people with the same name, for the manager who confirms them.
ALTER TABLE training_link_sessions ADD COLUMN answers_json TEXT NOT NULL DEFAULT '{}';
-- Answers are limited per connection, so nobody can find out about others by trying.
CREATE TABLE IF NOT EXISTS training_link_guesses (
  link_id TEXT NOT NULL REFERENCES training_links(id) ON DELETE CASCADE,
  ip_hash TEXT NOT NULL,
  window_start TEXT NOT NULL,
  guesses INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (link_id, ip_hash, window_start)
);
