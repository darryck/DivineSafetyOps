PRAGMA foreign_keys = ON;

-- 1. Every employee has an id. employee_number is ours and never changes; hr_employee_id comes from the HR system
--    and is the one shown when present.
ALTER TABLE employee_training_profiles ADD COLUMN employee_number INTEGER;
ALTER TABLE employee_training_profiles ADD COLUMN hr_employee_id TEXT;
ALTER TABLE employee_training_profiles ADD COLUMN first_name TEXT NOT NULL DEFAULT '';
ALTER TABLE employee_training_profiles ADD COLUMN middle_name TEXT NOT NULL DEFAULT '';
ALTER TABLE employee_training_profiles ADD COLUMN last_name TEXT NOT NULL DEFAULT '';
ALTER TABLE employee_training_profiles ADD COLUMN manager_user_id TEXT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE employee_training_profiles ADD COLUMN start_date TEXT;
-- UNCONFIRMED: signed in by name and could not be matched to one employee for certain. A manager confirms or matches them.
ALTER TABLE employee_training_profiles ADD COLUMN identity_status TEXT NOT NULL DEFAULT 'CONFIRMED' CHECK (identity_status IN ('CONFIRMED','UNCONFIRMED'));

INSERT INTO employee_training_profiles (id, organization_id, user_id)
SELECT lower(hex(randomblob(16))), m.organization_id, m.user_id FROM memberships m
WHERE NOT EXISTS (SELECT 1 FROM employee_training_profiles p WHERE p.organization_id=m.organization_id AND p.user_id=m.user_id);
UPDATE employee_training_profiles SET employee_number = (
  SELECT n.number FROM (SELECT id, ROW_NUMBER() OVER (PARTITION BY organization_id ORDER BY created_at, rowid) AS number FROM employee_training_profiles) n WHERE n.id=employee_training_profiles.id);
-- First word, last word, and anything between them. (rtrim with every non-space character leaves all but the last word.)
UPDATE employee_training_profiles SET
  first_name = (SELECT substr(trim(u.name), 1, instr(trim(u.name) || ' ', ' ') - 1) FROM users u WHERE u.id=user_id),
  last_name = (SELECT CASE WHEN instr(trim(u.name), ' ') = 0 THEN '' ELSE substr(trim(u.name), length(rtrim(trim(u.name), replace(trim(u.name), ' ', ''))) + 1) END FROM users u WHERE u.id=user_id);
UPDATE employee_training_profiles SET middle_name = (
  SELECT trim(substr(trim(u.name), length(first_name) + 1, max(0, length(trim(u.name)) - length(first_name) - length(last_name)))) FROM users u WHERE u.id=user_id)
WHERE last_name != '';
CREATE UNIQUE INDEX IF NOT EXISTS idx_employee_profiles_number ON employee_training_profiles(organization_id, employee_number);
CREATE UNIQUE INDEX IF NOT EXISTS idx_employee_profiles_hr_id ON employee_training_profiles(organization_id, hr_employee_id) WHERE hr_employee_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_employee_profiles_manager ON employee_training_profiles(manager_user_id);

-- 2. An invitation belongs to an employee record, can be cancelled, and there is at most one open per email address.
ALTER TABLE invitations ADD COLUMN person_user_id TEXT REFERENCES users(id) ON DELETE CASCADE;
ALTER TABLE invitations ADD COLUMN cancelled_at TEXT;
UPDATE invitations SET cancelled_at=datetime('now') WHERE accepted_at IS NULL AND id NOT IN (
  SELECT id FROM (SELECT id, ROW_NUMBER() OVER (PARTITION BY organization_id, lower(email) ORDER BY created_at DESC, rowid DESC) AS recent FROM invitations WHERE accepted_at IS NULL) WHERE recent=1);
CREATE UNIQUE INDEX IF NOT EXISTS idx_invitations_one_open ON invitations(organization_id, email) WHERE accepted_at IS NULL AND cancelled_at IS NULL;

-- 3. What the HR system sends, kept next to the existing directory record.
ALTER TABLE external_directory_people ADD COLUMN employee_id TEXT NOT NULL DEFAULT '';
ALTER TABLE external_directory_people ADD COLUMN manager_external_id TEXT NOT NULL DEFAULT '';
-- The Microsoft directory is read in full once more, now with names and employee ids.
UPDATE integration_sync_cursors SET cursor_value=NULL WHERE cursor_type='MICROSOFT_GRAPH_USERS_DELTA';

-- 4. How much of each file someone has really seen: merged [start, end] ranges, as fractions of a document or
--    seconds of a video. view_total is 1 for documents and the length in seconds for videos.
ALTER TABLE training_material_reviews ADD COLUMN view_ranges_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE training_material_reviews ADD COLUMN view_total REAL;
ALTER TABLE training_material_reviews ADD COLUMN viewed_at TEXT;
ALTER TABLE training_material_revisions ADD COLUMN duration_seconds REAL;
