PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS controlled_documents (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  facility_id TEXT,
  document_type TEXT NOT NULL DEFAULT 'PROCEDURE' CHECK (document_type IN ('POLICY','PROCEDURE','SAFETY_PROGRAM','EMERGENCY_PLAN','FORM','WORK_INSTRUCTION','OTHER')),
  title TEXT NOT NULL,
  document_number TEXT,
  description TEXT NOT NULL DEFAULT '',
  owner_user_id TEXT,
  review_interval_months INTEGER CHECK (review_interval_months IS NULL OR (review_interval_months >= 1 AND review_interval_months <= 120)),
  acknowledgment_required INTEGER NOT NULL DEFAULT 0 CHECK (acknowledgment_required IN (0,1)),
  acknowledgment_roles_json TEXT NOT NULL DEFAULT '[]',
  acknowledgment_due_days INTEGER NOT NULL DEFAULT 14 CHECK (acknowledgment_due_days >= 0 AND acknowledgment_due_days <= 3650),
  retraining_on_change INTEGER NOT NULL DEFAULT 0 CHECK (retraining_on_change IN (0,1)),
  linked_training_course_id TEXT,
  current_published_version_id TEXT,
  last_reviewed_at TEXT,
  next_review_date TEXT,
  periodic_review_task_id TEXT,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  created_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE SET NULL,
  FOREIGN KEY (owner_user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (linked_training_course_id) REFERENCES training_courses(id) ON DELETE SET NULL,
  FOREIGN KEY (periodic_review_task_id) REFERENCES tasks(id) ON DELETE SET NULL,
  FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_controlled_documents_number
  ON controlled_documents(organization_id, document_number)
  WHERE document_number IS NOT NULL AND document_number <> '';
CREATE INDEX IF NOT EXISTS idx_controlled_documents_org
  ON controlled_documents(organization_id, active, facility_id, document_type);
CREATE INDEX IF NOT EXISTS idx_controlled_documents_review
  ON controlled_documents(organization_id, next_review_date, active);

CREATE TABLE IF NOT EXISTS document_versions (
  id TEXT PRIMARY KEY,
  document_id TEXT NOT NULL,
  organization_id TEXT NOT NULL,
  version_number INTEGER NOT NULL CHECK (version_number >= 1),
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','IN_REVIEW','APPROVED','PUBLISHED','SUPERSEDED','ARCHIVED')),
  title_snapshot TEXT NOT NULL,
  content_text TEXT NOT NULL DEFAULT '',
  change_summary TEXT NOT NULL DEFAULT '',
  effective_date TEXT,
  review_due_date TEXT,
  submitted_at TEXT,
  submitted_by_user_id TEXT,
  approved_at TEXT,
  approved_by_user_id TEXT,
  published_at TEXT,
  published_by_user_id TEXT,
  superseded_at TEXT,
  created_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (document_id) REFERENCES controlled_documents(id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (submitted_by_user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (approved_by_user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (published_by_user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE RESTRICT,
  UNIQUE (document_id, version_number)
);

CREATE INDEX IF NOT EXISTS idx_document_versions_doc
  ON document_versions(document_id, version_number DESC);
CREATE INDEX IF NOT EXISTS idx_document_versions_org_status
  ON document_versions(organization_id, status, published_at);

CREATE TABLE IF NOT EXISTS document_attachments (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  document_id TEXT NOT NULL,
  version_id TEXT NOT NULL,
  object_key TEXT NOT NULL UNIQUE,
  file_name TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  uploaded_by_user_id TEXT NOT NULL,
  uploaded_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (document_id) REFERENCES controlled_documents(id) ON DELETE CASCADE,
  FOREIGN KEY (version_id) REFERENCES document_versions(id) ON DELETE CASCADE,
  FOREIGN KEY (uploaded_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_document_attachments_version
  ON document_attachments(version_id, uploaded_at);

CREATE TABLE IF NOT EXISTS document_acknowledgments (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  document_id TEXT NOT NULL,
  version_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  task_id TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'ASSIGNED' CHECK (status IN ('ASSIGNED','ACKNOWLEDGED','WAIVED')),
  due_date TEXT,
  assigned_at TEXT NOT NULL DEFAULT (datetime('now')),
  acknowledged_at TEXT,
  acknowledgment_text TEXT NOT NULL DEFAULT '',
  waived_at TEXT,
  waived_by_user_id TEXT,
  waiver_reason TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (document_id) REFERENCES controlled_documents(id) ON DELETE CASCADE,
  FOREIGN KEY (version_id) REFERENCES document_versions(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE,
  FOREIGN KEY (waived_by_user_id) REFERENCES users(id) ON DELETE SET NULL,
  UNIQUE (version_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_document_ack_user
  ON document_acknowledgments(organization_id, user_id, status, due_date);
CREATE INDEX IF NOT EXISTS idx_document_ack_version
  ON document_acknowledgments(version_id, status);

CREATE TABLE IF NOT EXISTS document_retraining_triggers (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  document_id TEXT NOT NULL,
  version_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  training_course_id TEXT,
  training_assignment_id TEXT,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','ASSIGNED','NOT_REQUIRED','CLOSED')),
  reason TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (document_id) REFERENCES controlled_documents(id) ON DELETE CASCADE,
  FOREIGN KEY (version_id) REFERENCES document_versions(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (training_course_id) REFERENCES training_courses(id) ON DELETE SET NULL,
  FOREIGN KEY (training_assignment_id) REFERENCES training_assignments(id) ON DELETE SET NULL,
  UNIQUE (version_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_document_retraining_org
  ON document_retraining_triggers(organization_id, status, user_id);

CREATE TABLE IF NOT EXISTS document_reviews (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  document_id TEXT NOT NULL,
  version_id TEXT,
  task_id TEXT,
  outcome TEXT NOT NULL CHECK (outcome IN ('NO_CHANGE','REVISION_REQUIRED','RETIRE')),
  notes TEXT NOT NULL DEFAULT '',
  reviewed_by_user_id TEXT NOT NULL,
  reviewed_at TEXT NOT NULL DEFAULT (datetime('now')),
  next_review_date TEXT,
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (document_id) REFERENCES controlled_documents(id) ON DELETE CASCADE,
  FOREIGN KEY (version_id) REFERENCES document_versions(id) ON DELETE SET NULL,
  FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE SET NULL,
  FOREIGN KEY (reviewed_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_document_reviews_doc
  ON document_reviews(document_id, reviewed_at DESC);

CREATE TABLE IF NOT EXISTS document_events (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  document_id TEXT NOT NULL,
  version_id TEXT,
  user_id TEXT,
  event_type TEXT NOT NULL,
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (document_id) REFERENCES controlled_documents(id) ON DELETE CASCADE,
  FOREIGN KEY (version_id) REFERENCES document_versions(id) ON DELETE SET NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_document_events_doc
  ON document_events(document_id, created_at);
