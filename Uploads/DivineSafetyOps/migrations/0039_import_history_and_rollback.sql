PRAGMA foreign_keys = ON;

-- 1. Every import and sync is kept with who or what started it, what it changed, and whether it was undone.
--    The existing runs become that history; the ones from before this version have no list of changes.
ALTER TABLE directory_sync_runs ADD COLUMN kind TEXT NOT NULL DEFAULT 'EMPLOYEE' CHECK (kind IN ('EMPLOYEE','EQUIPMENT','DEPARTMENT','JOB_TYPE'));
ALTER TABLE directory_sync_runs ADD COLUMN started_by TEXT NOT NULL DEFAULT '' CHECK (started_by IN ('','SCHEDULE','PERSON','UPLOAD','REVIEW'));
ALTER TABLE directory_sync_runs ADD COLUMN source_name TEXT NOT NULL DEFAULT '';
ALTER TABLE directory_sync_runs ADD COLUMN file_name TEXT NOT NULL DEFAULT '';
ALTER TABLE directory_sync_runs ADD COLUMN initiated_by_name TEXT NOT NULL DEFAULT '';
ALTER TABLE directory_sync_runs ADD COLUMN status TEXT NOT NULL DEFAULT 'DONE' CHECK (status IN ('RUNNING','DONE','FAILED','ROLLED_BACK'));
ALTER TABLE directory_sync_runs ADD COLUMN error TEXT NOT NULL DEFAULT '';
ALTER TABLE directory_sync_runs ADD COLUMN change_count INTEGER;
ALTER TABLE directory_sync_runs ADD COLUMN rolled_back_at TEXT;
ALTER TABLE directory_sync_runs ADD COLUMN rolled_back_by_name TEXT NOT NULL DEFAULT '';
ALTER TABLE directory_sync_runs ADD COLUMN rollback_json TEXT NOT NULL DEFAULT '{}';
UPDATE directory_sync_runs SET initiated_by_name=COALESCE((SELECT u.name FROM users u WHERE u.id=initiated_by_user_id), ''),
  source_name=COALESCE((SELECT CASE c.connection_type WHEN 'EMPLOYEE_UPLOAD' THEN 'Uploaded file' ELSE c.name END FROM integration_connections c WHERE c.id=source_connection_id), ''),
  started_by=CASE WHEN json_valid(summary_json) AND json_extract(summary_json,'$.settling')=1 THEN 'REVIEW' WHEN EXISTS (SELECT 1 FROM integration_connections c WHERE c.id=source_connection_id AND c.connection_type='EMPLOYEE_UPLOAD') THEN 'UPLOAD' ELSE '' END;
CREATE INDEX IF NOT EXISTS idx_directory_sync_runs_history ON directory_sync_runs(organization_id, created_at);

-- One row per employee or list entry a run touched. fields_json is what people read; undo_json is what a rollback needs.
CREATE TABLE IF NOT EXISTS directory_sync_changes (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL REFERENCES directory_sync_runs(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  entity TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  name TEXT NOT NULL,
  change TEXT NOT NULL,
  fields_json TEXT NOT NULL DEFAULT '[]',
  undo_json TEXT NOT NULL DEFAULT '{}',
  outcome TEXT NOT NULL DEFAULT '' CHECK (outcome IN ('','UNDONE','PARTLY','KEPT')),
  outcome_note TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_directory_sync_changes_run ON directory_sync_changes(run_id, position);

-- 2. How long an entry is left out: until the list is read again, until a day, or until somebody changes it.
ALTER TABLE employee_review_items ADD COLUMN leave_out TEXT NOT NULL DEFAULT 'ALWAYS' CHECK (leave_out IN ('ONCE','UNTIL','ALWAYS'));
ALTER TABLE employee_review_items ADD COLUMN leave_out_until TEXT;
