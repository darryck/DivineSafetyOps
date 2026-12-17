PRAGMA foreign_keys = ON;

-- 1. Fixed choices as reference tables, so records point at them and reports can join to their names.
CREATE TABLE IF NOT EXISTS training_delivery_types (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  in_person INTEGER NOT NULL CHECK (in_person IN (0,1)), -- employees type their name to sign, and can use the sign-in link
  sort_order INTEGER NOT NULL
);
INSERT INTO training_delivery_types (code, name, in_person, sort_order) VALUES
  ('INSTRUCTOR_LED','Instructor-led',1,1), ('TOOLBOX_TALK','Toolbox talk',1,2), ('ON_THE_JOB','On-the-job / practical',1,3),
  ('ONLINE','Online',0,4), ('DOCUMENT_REVIEW','Document review',0,5), ('OTHER','Other',0,6);

CREATE TABLE IF NOT EXISTS training_material_types (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  sort_order INTEGER NOT NULL
);
INSERT INTO training_material_types (code, name, sort_order) VALUES
  ('TRAINING_DOCUMENT','Training Document',1), ('TRAINING_VIDEO','Training Video',2), ('PROCEDURE','Procedure / SOP',3),
  ('INSTRUCTOR_GUIDE','Instructor Guide',4), ('OTHER','Other Supporting Document',5);

-- 2. Each pick list is its own table. Ids carry over from training_lists.
CREATE TABLE IF NOT EXISTS training_categories (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name TEXT NOT NULL COLLATE NOCASE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (organization_id, name)
);
CREATE TABLE IF NOT EXISTS training_job_types (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name TEXT NOT NULL COLLATE NOCASE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (organization_id, name)
);
CREATE TABLE IF NOT EXISTS training_equipment (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name TEXT NOT NULL COLLATE NOCASE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (organization_id, name)
);
INSERT INTO training_categories (id, organization_id, name, created_at, updated_at) SELECT id, organization_id, name, created_at, updated_at FROM training_lists WHERE list_type='CATEGORY';
INSERT INTO training_job_types (id, organization_id, name, created_at, updated_at) SELECT id, organization_id, name, created_at, updated_at FROM training_lists WHERE list_type='JOB_TYPE';
INSERT INTO training_equipment (id, organization_id, name, created_at, updated_at) SELECT id, organization_id, name, created_at, updated_at FROM training_lists WHERE list_type='EQUIPMENT';
-- Anything still only written as text joins its list, so no link below can be lost.
INSERT OR IGNORE INTO training_categories (id, organization_id, name) SELECT lower(hex(randomblob(16))), organization_id, COALESCE(NULLIF(trim(category),''),'Safety') FROM training_courses;
INSERT OR IGNORE INTO training_equipment (id, organization_id, name) SELECT lower(hex(randomblob(16))), l.organization_id, trim(e.value) FROM training_lists l, json_each(l.equipment_tags_json) e WHERE trim(e.value)!='';
INSERT OR IGNORE INTO training_equipment (id, organization_id, name) SELECT lower(hex(randomblob(16))), p.organization_id, trim(e.value) FROM employee_training_profiles p, json_each(p.equipment_tags_json) e WHERE trim(e.value)!='';
INSERT OR IGNORE INTO training_equipment (id, organization_id, name) SELECT lower(hex(randomblob(16))), r.organization_id, trim(e.value) FROM training_requirements r, json_each(r.equipment_tags_json) e WHERE trim(e.value)!='';

-- An entry in use cannot be deleted: these links have no cascade on the pick-list side.
CREATE TABLE IF NOT EXISTS training_job_type_equipment (
  job_type_id TEXT NOT NULL REFERENCES training_job_types(id) ON DELETE CASCADE,
  equipment_id TEXT NOT NULL REFERENCES training_equipment(id),
  PRIMARY KEY (job_type_id, equipment_id)
);
CREATE INDEX IF NOT EXISTS idx_training_job_type_equipment_equipment ON training_job_type_equipment(equipment_id);
INSERT OR IGNORE INTO training_job_type_equipment (job_type_id, equipment_id)
SELECT l.id, q.id FROM training_lists l, json_each(l.equipment_tags_json) e JOIN training_equipment q ON q.organization_id=l.organization_id AND q.name=trim(e.value) WHERE l.list_type='JOB_TYPE';

-- 3. Who must take a training. Each training_requirements row is one group of people; its conditions are links.
CREATE TABLE IF NOT EXISTS training_requirement_job_types (
  requirement_id TEXT NOT NULL REFERENCES training_requirements(id) ON DELETE CASCADE,
  job_type_id TEXT NOT NULL REFERENCES training_job_types(id),
  PRIMARY KEY (requirement_id, job_type_id)
);
CREATE TABLE IF NOT EXISTS training_requirement_facilities (
  requirement_id TEXT NOT NULL REFERENCES training_requirements(id) ON DELETE CASCADE,
  facility_id TEXT NOT NULL REFERENCES facilities(id) ON DELETE CASCADE,
  PRIMARY KEY (requirement_id, facility_id)
);
CREATE TABLE IF NOT EXISTS training_requirement_equipment (
  requirement_id TEXT NOT NULL REFERENCES training_requirements(id) ON DELETE CASCADE,
  equipment_id TEXT NOT NULL REFERENCES training_equipment(id),
  PRIMARY KEY (requirement_id, equipment_id)
);
CREATE INDEX IF NOT EXISTS idx_training_requirement_job_types_job ON training_requirement_job_types(job_type_id);
CREATE INDEX IF NOT EXISTS idx_training_requirement_facilities_facility ON training_requirement_facilities(facility_id);
CREATE INDEX IF NOT EXISTS idx_training_requirement_equipment_equipment ON training_requirement_equipment(equipment_id);
INSERT OR IGNORE INTO training_requirement_job_types SELECT r.id, j.id FROM training_requirements r, json_each(r.job_type_ids_json) e JOIN training_job_types j ON j.id=e.value;
INSERT OR IGNORE INTO training_requirement_facilities SELECT r.id, f.id FROM training_requirements r, json_each(r.facility_ids_json) e JOIN facilities f ON f.id=e.value;
INSERT OR IGNORE INTO training_requirement_equipment SELECT r.id, q.id FROM training_requirements r, json_each(r.equipment_tags_json) e JOIN training_equipment q ON q.organization_id=r.organization_id AND q.name=trim(e.value);

-- 4. Settings that used to sit on each rule belong to the training.
--    assign_mode AUTO: required for everyone, or only for the groups above when there are any. MANUAL: assigned by hand only.
ALTER TABLE training_courses ADD COLUMN category_id TEXT REFERENCES training_categories(id);
ALTER TABLE training_courses ADD COLUMN delivery_type_code TEXT REFERENCES training_delivery_types(code);
ALTER TABLE training_courses ADD COLUMN assign_mode TEXT NOT NULL DEFAULT 'MANUAL' CHECK (assign_mode IN ('AUTO','MANUAL'));
ALTER TABLE training_courses ADD COLUMN due_within_days INTEGER NOT NULL DEFAULT 30 CHECK (due_within_days >= 0 AND due_within_days <= 3650);
ALTER TABLE training_courses ADD COLUMN recurrence_months INTEGER CHECK (recurrence_months IS NULL OR (recurrence_months >= 1 AND recurrence_months <= 120));
ALTER TABLE training_courses ADD COLUMN evidence_required INTEGER NOT NULL DEFAULT 0 CHECK (evidence_required IN (0,1));
UPDATE training_courses SET
  category_id = (SELECT c.id FROM training_categories c WHERE c.organization_id=training_courses.organization_id AND c.name=COALESCE(NULLIF(trim(training_courses.category),''),'Safety')),
  delivery_type_code = delivery_type;
-- Where rules for one training differed, the stricter value is kept.
UPDATE training_courses SET
  assign_mode = 'AUTO',
  due_within_days = (SELECT MIN(r.due_within_days) FROM training_requirements r WHERE r.course_id=training_courses.id AND r.active=1),
  recurrence_months = (SELECT MIN(r.recurrence_months) FROM training_requirements r WHERE r.course_id=training_courses.id AND r.active=1),
  evidence_required = (SELECT MAX(r.evidence_required) FROM training_requirements r WHERE r.course_id=training_courses.id AND r.active=1),
  auto_verify_quiz = CASE WHEN (SELECT MAX(r.verification_required) FROM training_requirements r WHERE r.course_id=training_courses.id AND r.active=1)=1 THEN 0 ELSE auto_verify_quiz END
WHERE EXISTS (SELECT 1 FROM training_requirements r WHERE r.course_id=training_courses.id AND r.active=1);
CREATE INDEX IF NOT EXISTS idx_training_courses_category ON training_courses(category_id);
ALTER TABLE training_courses DROP COLUMN category;
ALTER TABLE training_courses DROP COLUMN delivery_type;
UPDATE training_requirements SET facility_id = NULL; -- superseded by training_requirement_facilities
ALTER TABLE training_requirements DROP COLUMN job_type_ids_json;
ALTER TABLE training_requirements DROP COLUMN facility_ids_json;
ALTER TABLE training_requirements DROP COLUMN equipment_tags_json;
ALTER TABLE training_requirements DROP COLUMN training_type;
ALTER TABLE training_requirements DROP COLUMN due_within_days;
ALTER TABLE training_requirements DROP COLUMN recurrence_months;
ALTER TABLE training_requirements DROP COLUMN evidence_required;
ALTER TABLE training_requirements DROP COLUMN verification_required;

-- 5. Employee profiles: job type and equipment as links, plus people who have no login.
--    Someone without a login still has a users row (every training record points at one) but no membership,
--    so they cannot sign in and do not appear anywhere outside training.
CREATE TABLE employee_training_profiles_copy AS SELECT * FROM employee_training_profiles;
DROP TABLE employee_training_profiles;
CREATE TABLE employee_training_profiles (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  primary_facility_id TEXT REFERENCES facilities(id) ON DELETE SET NULL,
  job_type_id TEXT REFERENCES training_job_types(id),
  department TEXT NOT NULL DEFAULT '',
  hazard_tags_json TEXT NOT NULL DEFAULT '[]',
  notes TEXT NOT NULL DEFAULT '',
  no_login INTEGER NOT NULL DEFAULT 0 CHECK (no_login IN (0,1)),
  archived_at TEXT,
  updated_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (organization_id, user_id)
);
CREATE INDEX idx_employee_training_profiles_org ON employee_training_profiles(organization_id, primary_facility_id, user_id);
CREATE INDEX idx_employee_training_profiles_job ON employee_training_profiles(job_type_id);
INSERT INTO employee_training_profiles (id, organization_id, user_id, primary_facility_id, job_type_id, department, hazard_tags_json, notes, updated_by_user_id, created_at, updated_at)
SELECT c.id, c.organization_id, c.user_id, c.primary_facility_id,
  COALESCE((SELECT j.id FROM training_job_types j WHERE j.id=c.job_type_id), (SELECT j.id FROM training_job_types j WHERE j.organization_id=c.organization_id AND j.name=trim(c.job_title))),
  c.department, c.hazard_tags_json, c.notes, c.updated_by_user_id, c.created_at, c.updated_at
FROM employee_training_profiles_copy c;
CREATE TABLE IF NOT EXISTS training_profile_equipment (
  profile_id TEXT NOT NULL REFERENCES employee_training_profiles(id) ON DELETE CASCADE,
  equipment_id TEXT NOT NULL REFERENCES training_equipment(id),
  PRIMARY KEY (profile_id, equipment_id)
);
CREATE INDEX IF NOT EXISTS idx_training_profile_equipment_equipment ON training_profile_equipment(equipment_id);
INSERT OR IGNORE INTO training_profile_equipment
SELECT c.id, q.id FROM employee_training_profiles_copy c, json_each(c.equipment_tags_json) e JOIN training_equipment q ON q.organization_id=c.organization_id AND q.name=trim(e.value);
DROP TABLE employee_training_profiles_copy;
DROP TABLE training_lists;

-- 6. File types. Uploaded quiz files and roster templates become "Other", and like instructor guides they were never
--    something employees had to finish.
ALTER TABLE training_course_materials ADD COLUMN material_type_code TEXT REFERENCES training_material_types(code);
UPDATE training_course_materials SET
  required = CASE WHEN material_type IN ('QUIZ','INSTRUCTOR_GUIDE','ROSTER_TEMPLATE') THEN 0 ELSE required END,
  material_type_code = CASE WHEN content_type LIKE 'video/%' THEN 'TRAINING_VIDEO' WHEN material_type IN ('QUIZ','ROSTER_TEMPLATE') THEN 'OTHER' ELSE material_type END;
ALTER TABLE training_course_materials DROP COLUMN material_type;

-- 7. A quiz can belong to one file (it follows that file wherever it moves) or stand on its own.
ALTER TABLE training_course_quizzes ADD COLUMN material_id TEXT REFERENCES training_course_materials(id) ON DELETE SET NULL;

-- 8. How training was assigned, and who signed for it.
ALTER TABLE training_assignments ADD COLUMN source TEXT NOT NULL DEFAULT 'MANUAL' CHECK (source IN ('MANUAL','AUTOMATIC','RETRAINING','LINK'));
ALTER TABLE training_assignments ADD COLUMN acknowledged_at TEXT;
ALTER TABLE training_assignments ADD COLUMN signed_first_name TEXT NOT NULL DEFAULT '';
ALTER TABLE training_assignments ADD COLUMN signed_last_name TEXT NOT NULL DEFAULT '';
ALTER TABLE training_assignments ADD COLUMN signed_via TEXT CHECK (signed_via IS NULL OR signed_via IN ('ACCOUNT','LINK'));
UPDATE training_assignments SET source='AUTOMATIC' WHERE requirement_id IS NOT NULL;
UPDATE training_assignments SET source='RETRAINING' WHERE id IN (SELECT assignment_id FROM training_assignment_events WHERE event_type='training.assignment_created' AND json_extract(details_json,'$.reason') LIKE 'Retraining:%');
UPDATE training_assignments SET acknowledged_at=completed_at, signed_via='ACCOUNT' WHERE acknowledgment_text!='' AND completed_at IS NOT NULL;

-- 9. Sign-in links (QR codes) for in-person training, and the short sessions they open.
CREATE TABLE IF NOT EXISTS training_links (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  course_id TEXT NOT NULL REFERENCES training_courses(id) ON DELETE CASCADE,
  token TEXT NOT NULL UNIQUE,
  created_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  disabled_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_training_links_one_active ON training_links(course_id) WHERE disabled_at IS NULL;
CREATE TABLE IF NOT EXISTS training_link_sessions (
  token_hash TEXT PRIMARY KEY,
  link_id TEXT NOT NULL REFERENCES training_links(id) ON DELETE CASCADE,
  assignment_id TEXT NOT NULL REFERENCES training_assignments(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  ip_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_training_link_sessions_rate ON training_link_sessions(link_id, ip_hash, created_at);
