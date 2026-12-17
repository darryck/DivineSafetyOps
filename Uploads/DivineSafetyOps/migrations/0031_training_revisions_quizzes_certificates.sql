PRAGMA foreign_keys = ON;

-- Course-level certificate rules.
--   certificate_enabled: issue a certificate when training on this course is verified.
--   auto_verify_quiz:    for hand-made assignments on a course with a published quiz, passing the
--                        server-graded quiz stands in for a separate human verifier.
--                        (Assignments made by a requirement follow that requirement's own setting.)
ALTER TABLE training_courses ADD COLUMN certificate_enabled INTEGER NOT NULL DEFAULT 1 CHECK (certificate_enabled IN (0,1));
ALTER TABLE training_courses ADD COLUMN auto_verify_quiz INTEGER NOT NULL DEFAULT 1 CHECK (auto_verify_quiz IN (0,1));

-- training_course_materials keeps describing the CURRENT file; every file ever used is a revision row.
ALTER TABLE training_course_materials ADD COLUMN current_revision_id TEXT;
ALTER TABLE training_course_materials ADD COLUMN revision_number INTEGER NOT NULL DEFAULT 1;

CREATE TABLE IF NOT EXISTS training_material_revisions (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  material_id TEXT NOT NULL,
  revision_number INTEGER NOT NULL CHECK (revision_number >= 1),
  version_label TEXT NOT NULL DEFAULT '',
  change_summary TEXT NOT NULL DEFAULT '',
  object_key TEXT NOT NULL UNIQUE,
  file_name TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  uploaded_by_user_id TEXT,
  created_at TEXT NOT NULL,
  superseded_at TEXT,
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (material_id) REFERENCES training_course_materials(id) ON DELETE CASCADE,
  FOREIGN KEY (uploaded_by_user_id) REFERENCES users(id) ON DELETE SET NULL,
  UNIQUE (material_id, revision_number)
);

-- Files uploaded before this migration become revision 1 of their material.
INSERT INTO training_material_revisions
  (id, organization_id, material_id, revision_number, version_label, change_summary, object_key, file_name, content_type, size_bytes, uploaded_by_user_id, created_at)
SELECT id, organization_id, id, 1, version_label, 'Original upload', object_key, file_name, content_type, size_bytes, uploaded_by_user_id, uploaded_at
FROM training_course_materials;
UPDATE training_course_materials SET current_revision_id = id;

-- training_cycle increases when a closed record is reopened, so earlier reviews and quiz passes stop counting.
ALTER TABLE training_assignments ADD COLUMN training_cycle INTEGER NOT NULL DEFAULT 1;
ALTER TABLE training_assignments ADD COLUMN extra_quiz_attempts INTEGER NOT NULL DEFAULT 0;
-- What the person was actually trained on, frozen at completion.
ALTER TABLE training_assignments ADD COLUMN completion_snapshot_json TEXT NOT NULL DEFAULT '{}';

CREATE TABLE IF NOT EXISTS training_material_reviews (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  assignment_id TEXT NOT NULL,
  training_cycle INTEGER NOT NULL,
  material_id TEXT NOT NULL,
  revision_id TEXT NOT NULL,
  opened_at TEXT NOT NULL,
  reviewed_at TEXT,
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (assignment_id) REFERENCES training_assignments(id) ON DELETE CASCADE,
  FOREIGN KEY (material_id) REFERENCES training_course_materials(id) ON DELETE CASCADE,
  FOREIGN KEY (revision_id) REFERENCES training_material_revisions(id) ON DELETE CASCADE,
  UNIQUE (assignment_id, training_cycle, revision_id)
);

-- One row per quiz version. A DRAFT is editable; PUBLISHED and ARCHIVED rows are never changed.
-- questions_json: [{ "type", "prompt", "options": [text], "correct": [option index], "explanation" }]
CREATE TABLE IF NOT EXISTS training_quizzes (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  course_id TEXT NOT NULL,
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
  FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (published_by_user_id) REFERENCES users(id) ON DELETE SET NULL,
  UNIQUE (course_id, version_number)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_training_quizzes_one_published ON training_quizzes(course_id) WHERE status='PUBLISHED';
CREATE UNIQUE INDEX IF NOT EXISTS idx_training_quizzes_one_draft ON training_quizzes(course_id) WHERE status='DRAFT';

CREATE TABLE IF NOT EXISTS training_quiz_attempts (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  assignment_id TEXT NOT NULL,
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
  FOREIGN KEY (quiz_id) REFERENCES training_quizzes(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  UNIQUE (assignment_id, attempt_number)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_training_quiz_attempts_one_open ON training_quiz_attempts(assignment_id) WHERE status='IN_PROGRESS';
CREATE INDEX IF NOT EXISTS idx_training_quiz_attempts_quiz ON training_quiz_attempts(quiz_id, status);

-- Certificates issued by training reuse employee_certifications. Rows with a training_assignment_id
-- are system-issued: issued_at and details_json are the permanent record of what was certified.
ALTER TABLE employee_certifications ADD COLUMN training_assignment_id TEXT REFERENCES training_assignments(id) ON DELETE SET NULL;
ALTER TABLE employee_certifications ADD COLUMN training_cycle INTEGER;
ALTER TABLE employee_certifications ADD COLUMN issued_at TEXT;
ALTER TABLE employee_certifications ADD COLUMN details_json TEXT NOT NULL DEFAULT '{}';
ALTER TABLE employee_certifications ADD COLUMN revoked_at TEXT;
ALTER TABLE employee_certifications ADD COLUMN revoked_reason TEXT NOT NULL DEFAULT '';
CREATE UNIQUE INDEX IF NOT EXISTS idx_employee_certifications_assignment
  ON employee_certifications(training_assignment_id, training_cycle) WHERE training_assignment_id IS NOT NULL AND status != 'REVOKED';
CREATE UNIQUE INDEX IF NOT EXISTS idx_employee_certifications_issued_number
  ON employee_certifications(organization_id, credential_number) WHERE issued_at IS NOT NULL;
