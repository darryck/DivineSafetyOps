PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS training_course_materials (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  course_id TEXT NOT NULL,
  material_type TEXT NOT NULL DEFAULT 'TRAINING_DOCUMENT' CHECK (material_type IN ('TRAINING_DOCUMENT','PROCEDURE','QUIZ','INSTRUCTOR_GUIDE','ROSTER_TEMPLATE','OTHER')),
  title TEXT NOT NULL DEFAULT '',
  version_label TEXT NOT NULL DEFAULT '',
  required INTEGER NOT NULL DEFAULT 1 CHECK (required IN (0,1)),
  object_key TEXT NOT NULL UNIQUE,
  file_name TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  uploaded_by_user_id TEXT,
  uploaded_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (course_id) REFERENCES training_courses(id) ON DELETE CASCADE,
  FOREIGN KEY (uploaded_by_user_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_training_course_materials_course
  ON training_course_materials(course_id, uploaded_at ASC);
