PRAGMA foreign_keys = ON;

-- 1. Training titles are unique within an organization (ignoring case and outer spaces).
--    Later duplicates are numbered, then anything still colliding gets part of its id.
UPDATE training_courses SET title = trim(title) || ' (' || (
    SELECT r.n FROM (SELECT id, ROW_NUMBER() OVER (PARTITION BY organization_id, lower(trim(title)) ORDER BY created_at, rowid) AS n FROM training_courses) r WHERE r.id = training_courses.id
  ) || ')'
WHERE id IN (SELECT id FROM (SELECT id, ROW_NUMBER() OVER (PARTITION BY organization_id, lower(trim(title)) ORDER BY created_at, rowid) AS n FROM training_courses) WHERE n > 1);
UPDATE training_courses SET title = trim(title) || ' [' || substr(id, 1, 8) || ']'
WHERE id IN (SELECT id FROM (SELECT id, ROW_NUMBER() OVER (PARTITION BY organization_id, lower(trim(title)) ORDER BY created_at, rowid) AS n FROM training_courses) WHERE n > 1);
CREATE UNIQUE INDEX IF NOT EXISTS idx_training_courses_unique_title ON training_courses(organization_id, lower(trim(title)));

-- 2. Pick lists managed in Settings. A job type carries the equipment that job uses.
CREATE TABLE IF NOT EXISTS training_lists (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  list_type TEXT NOT NULL CHECK (list_type IN ('CATEGORY','JOB_TYPE','EQUIPMENT')),
  name TEXT NOT NULL COLLATE NOCASE,
  equipment_tags_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  UNIQUE (organization_id, list_type, name)
);
INSERT OR IGNORE INTO training_lists (id, organization_id, list_type, name)
SELECT lower(hex(randomblob(16))), o.id, 'CATEGORY', d.value
FROM organizations o, json_each('["OSHA","Safety","Equipment","Environmental","Emergency response","Quality","Company policy"]') d;
INSERT OR IGNORE INTO training_lists (id, organization_id, list_type, name)
SELECT lower(hex(randomblob(16))), organization_id, 'CATEGORY', trim(category) FROM training_courses WHERE trim(category) != '';
UPDATE training_courses SET category = COALESCE(
  (SELECT l.name FROM training_lists l WHERE l.organization_id=training_courses.organization_id AND l.list_type='CATEGORY' AND l.name=trim(training_courses.category)), 'Safety');
INSERT OR IGNORE INTO training_lists (id, organization_id, list_type, name)
SELECT lower(hex(randomblob(16))), organization_id, 'JOB_TYPE', trim(job_title) FROM employee_training_profiles WHERE trim(job_title) != '';
INSERT OR IGNORE INTO training_lists (id, organization_id, list_type, name)
SELECT lower(hex(randomblob(16))), p.organization_id, 'EQUIPMENT', e.value FROM employee_training_profiles p, json_each(p.equipment_tags_json) e WHERE trim(e.value) != '';
INSERT OR IGNORE INTO training_lists (id, organization_id, list_type, name)
SELECT lower(hex(randomblob(16))), r.organization_id, 'EQUIPMENT', e.value FROM training_requirements r, json_each(r.equipment_tags_json) e WHERE trim(e.value) != '';

ALTER TABLE employee_training_profiles ADD COLUMN job_type_id TEXT REFERENCES training_lists(id) ON DELETE SET NULL;
UPDATE employee_training_profiles SET job_type_id =
  (SELECT l.id FROM training_lists l WHERE l.organization_id=employee_training_profiles.organization_id AND l.list_type='JOB_TYPE' AND l.name=trim(employee_training_profiles.job_title));

-- 3. Assignment rules can target several job types and locations.
ALTER TABLE training_requirements ADD COLUMN job_type_ids_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE training_requirements ADD COLUMN facility_ids_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE training_requirements ADD COLUMN equipment_match TEXT NOT NULL DEFAULT 'ANY' CHECK (equipment_match IN ('ANY','ALL'));
UPDATE training_requirements SET facility_ids_json = json_array(facility_id) WHERE facility_id IS NOT NULL;
-- Existing rules required every listed item of equipment; they keep doing so.
UPDATE training_requirements SET equipment_match = 'ALL';

-- 4. Materials: viewing order, retirement, and the oldest revision that still counts as trained.
--    A revision uploaded with "require retraining" raises required_revision_number to itself.
ALTER TABLE training_course_materials ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0;
ALTER TABLE training_course_materials ADD COLUMN required_revision_number INTEGER NOT NULL DEFAULT 1;
ALTER TABLE training_course_materials ADD COLUMN retired_at TEXT;
UPDATE training_course_materials SET sort_order =
  (SELECT r.n FROM (SELECT id, ROW_NUMBER() OVER (PARTITION BY course_id ORDER BY uploaded_at, rowid) AS n FROM training_course_materials) r WHERE r.id = training_course_materials.id);
ALTER TABLE training_material_revisions ADD COLUMN retraining_required INTEGER NOT NULL DEFAULT 0 CHECK (retraining_required IN (0,1));
-- Large files (videos) are stored as numbered parts: <object_key>.part-0001, ... of part_size bytes each.
ALTER TABLE training_material_revisions ADD COLUMN part_count INTEGER NOT NULL DEFAULT 1;
ALTER TABLE training_material_revisions ADD COLUMN part_size INTEGER;

CREATE TABLE IF NOT EXISTS training_uploads (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  course_id TEXT NOT NULL,
  object_key TEXT NOT NULL UNIQUE,
  file_name TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  part_size INTEGER NOT NULL,
  part_count INTEGER NOT NULL,
  created_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (course_id) REFERENCES training_courses(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS training_upload_parts (
  upload_id TEXT NOT NULL,
  part_number INTEGER NOT NULL,
  PRIMARY KEY (upload_id, part_number),
  FOREIGN KEY (upload_id) REFERENCES training_uploads(id) ON DELETE CASCADE
);

-- 5. A course can have several quizzes, each at its own place in the viewing order and with its own versions.
CREATE TABLE IF NOT EXISTS training_course_quizzes (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  course_id TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  retired_at TEXT,
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (course_id) REFERENCES training_courses(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_training_course_quizzes_course ON training_course_quizzes(course_id, retired_at);
-- Each course's existing quiz becomes one quiz placed after all of its material. It reuses the course id.
INSERT INTO training_course_quizzes (id, organization_id, course_id, sort_order, created_at, retired_at)
SELECT q.course_id, q.organization_id, q.course_id, (SELECT COUNT(*) FROM training_course_materials m WHERE m.course_id=q.course_id) + 1, MIN(q.created_at),
       CASE WHEN SUM(q.status IN ('PUBLISHED','DRAFT')) = 0 THEN MAX(q.archived_at) END
FROM training_quizzes q GROUP BY q.course_id, q.organization_id;

-- Version numbers were unique per course; they are now unique per quiz. SQLite cannot change that in place,
-- so both tables are copied out, recreated (attempts first out, last in), and copied back with the same ids.
CREATE TABLE training_quizzes_copy AS SELECT * FROM training_quizzes;
CREATE TABLE training_quiz_attempts_copy AS SELECT * FROM training_quiz_attempts;
DROP TABLE training_quiz_attempts;
DROP TABLE training_quizzes;

CREATE TABLE training_quizzes (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  course_id TEXT NOT NULL,
  course_quiz_id TEXT NOT NULL,
  version_number INTEGER NOT NULL CHECK (version_number >= 1),
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','PUBLISHED','ARCHIVED')),
  title TEXT NOT NULL,
  instructions TEXT NOT NULL DEFAULT '',
  passing_score INTEGER NOT NULL CHECK (passing_score >= 1 AND passing_score <= 100),
  max_attempts INTEGER CHECK (max_attempts IS NULL OR (max_attempts >= 1 AND max_attempts <= 50)),
  questions_json TEXT NOT NULL DEFAULT '[]',
  question_count INTEGER NOT NULL DEFAULT 0,
  change_summary TEXT NOT NULL DEFAULT '',
  created_by_user_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  published_at TEXT,
  published_by_user_id TEXT,
  archived_at TEXT,
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (course_id) REFERENCES training_courses(id) ON DELETE CASCADE,
  FOREIGN KEY (course_quiz_id) REFERENCES training_course_quizzes(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (published_by_user_id) REFERENCES users(id) ON DELETE SET NULL,
  UNIQUE (course_quiz_id, version_number)
);
CREATE UNIQUE INDEX idx_training_quizzes_one_published ON training_quizzes(course_quiz_id) WHERE status='PUBLISHED';
CREATE UNIQUE INDEX idx_training_quizzes_one_draft ON training_quizzes(course_quiz_id) WHERE status='DRAFT';
CREATE INDEX idx_training_quizzes_course ON training_quizzes(course_id, status);
INSERT INTO training_quizzes (id, organization_id, course_id, course_quiz_id, version_number, status, title, instructions, passing_score, max_attempts, questions_json, question_count, change_summary, created_by_user_id, created_at, updated_at, published_at, published_by_user_id, archived_at)
SELECT id, organization_id, course_id, course_id, version_number, status, title, instructions, passing_score, max_attempts, questions_json, question_count, change_summary, created_by_user_id, created_at, updated_at, published_at, published_by_user_id, archived_at FROM training_quizzes_copy;

CREATE TABLE training_quiz_attempts (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  assignment_id TEXT NOT NULL,
  course_quiz_id TEXT NOT NULL,
  quiz_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  training_cycle INTEGER NOT NULL,
  attempt_number INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'IN_PROGRESS' CHECK (status IN ('IN_PROGRESS','SUBMITTED','ABANDONED')),
  answers_json TEXT NOT NULL DEFAULT '[]',
  correct_count INTEGER,
  question_count INTEGER NOT NULL,
  score INTEGER CHECK (score IS NULL OR (score >= 0 AND score <= 100)),
  passing_score INTEGER NOT NULL,
  passed INTEGER CHECK (passed IS NULL OR passed IN (0,1)),
  started_at TEXT NOT NULL,
  submitted_at TEXT,
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (assignment_id) REFERENCES training_assignments(id) ON DELETE CASCADE,
  FOREIGN KEY (course_quiz_id) REFERENCES training_course_quizzes(id) ON DELETE CASCADE,
  FOREIGN KEY (quiz_id) REFERENCES training_quizzes(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  UNIQUE (assignment_id, course_quiz_id, attempt_number)
);
CREATE UNIQUE INDEX idx_training_quiz_attempts_one_open ON training_quiz_attempts(assignment_id, course_quiz_id) WHERE status='IN_PROGRESS';
CREATE INDEX idx_training_quiz_attempts_quiz ON training_quiz_attempts(quiz_id, status);
INSERT INTO training_quiz_attempts (id, organization_id, assignment_id, course_quiz_id, quiz_id, user_id, training_cycle, attempt_number, status, answers_json, correct_count, question_count, score, passing_score, passed, started_at, submitted_at)
SELECT a.id, a.organization_id, a.assignment_id, q.course_id, a.quiz_id, a.user_id, a.training_cycle, a.attempt_number, a.status, a.answers_json, a.correct_count, a.question_count, a.score, a.passing_score, a.passed, a.started_at, a.submitted_at
FROM training_quiz_attempts_copy a JOIN training_quizzes_copy q ON q.id=a.quiz_id;
DROP TABLE training_quiz_attempts_copy;
DROP TABLE training_quizzes_copy;

-- Extra attempts a manager allowed, per quiz (previously one counter per assignment).
CREATE TABLE IF NOT EXISTS training_quiz_extra_attempts (
  assignment_id TEXT NOT NULL,
  course_quiz_id TEXT NOT NULL,
  training_cycle INTEGER NOT NULL,
  extra INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (assignment_id, course_quiz_id, training_cycle),
  FOREIGN KEY (assignment_id) REFERENCES training_assignments(id) ON DELETE CASCADE,
  FOREIGN KEY (course_quiz_id) REFERENCES training_course_quizzes(id) ON DELETE CASCADE
);
INSERT INTO training_quiz_extra_attempts (assignment_id, course_quiz_id, training_cycle, extra)
SELECT ta.id, s.id, ta.training_cycle, ta.extra_quiz_attempts FROM training_assignments ta JOIN training_course_quizzes s ON s.course_id=ta.course_id WHERE ta.extra_quiz_attempts > 0;
ALTER TABLE training_assignments DROP COLUMN extra_quiz_attempts;
