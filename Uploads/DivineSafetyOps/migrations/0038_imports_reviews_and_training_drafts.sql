PRAGMA foreign_keys = ON;

-- 1. A training is a draft until it is turned on for the first time. Turning it on is what the form offers by default, so a
--    draft has to be told apart from training somebody switched off.
ALTER TABLE training_courses ADD COLUMN activated_at TEXT;
UPDATE training_courses SET activated_at=created_at WHERE active=1 OR EXISTS (SELECT 1 FROM training_assignments ta WHERE ta.course_id=training_courses.id);

-- 2. How the columns of uploaded files were matched, remembered by column name for everybody in the organization.
--    An empty field means the column was left out on purpose.
CREATE TABLE IF NOT EXISTS import_column_mappings (
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  import_type TEXT NOT NULL CHECK (import_type IN ('EMPLOYEE','EQUIPMENT','DEPARTMENT','JOB_TYPE')),
  heading TEXT NOT NULL,
  field TEXT NOT NULL DEFAULT '',
  updated_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (organization_id, import_type, heading)
);

-- 3. Entries from an employee list that a person has to look at: no certain match, or a row that cannot be used as it is.
--    row_key is the entry as the list has it (ID or email, and name). A correction is kept and applied again at every sync,
--    until the list itself changes that value.
CREATE TABLE IF NOT EXISTS employee_review_items (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  connection_id TEXT NOT NULL REFERENCES integration_connections(id) ON DELETE CASCADE,
  row_key TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','DONE','IGNORED')),
  raw_json TEXT NOT NULL DEFAULT '{}',
  corrections_json TEXT NOT NULL DEFAULT '{}',
  problem TEXT NOT NULL DEFAULT '',
  decided_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  decided_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  decided_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (connection_id, row_key)
);
CREATE INDEX IF NOT EXISTS idx_employee_review_open ON employee_review_items(organization_id, status);
