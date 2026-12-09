-- Phase 23: offline/PWA reliability, conflict-safe field synchronization, and mutation idempotency.

ALTER TABLE corrective_actions ADD COLUMN sync_revision INTEGER NOT NULL DEFAULT 1;
ALTER TABLE inspection_runs ADD COLUMN sync_revision INTEGER NOT NULL DEFAULT 1;
ALTER TABLE jsa_runs ADD COLUMN sync_revision INTEGER NOT NULL DEFAULT 1;
ALTER TABLE work_permits ADD COLUMN sync_revision INTEGER NOT NULL DEFAULT 1;

CREATE TRIGGER IF NOT EXISTS trg_corrective_actions_sync_revision
AFTER UPDATE ON corrective_actions
FOR EACH ROW WHEN NEW.sync_revision = OLD.sync_revision
BEGIN
  UPDATE corrective_actions SET sync_revision = OLD.sync_revision + 1 WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS trg_inspection_runs_sync_revision
AFTER UPDATE ON inspection_runs
FOR EACH ROW WHEN NEW.sync_revision = OLD.sync_revision
BEGIN
  UPDATE inspection_runs SET sync_revision = OLD.sync_revision + 1 WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS trg_jsa_runs_sync_revision
AFTER UPDATE ON jsa_runs
FOR EACH ROW WHEN NEW.sync_revision = OLD.sync_revision
BEGIN
  UPDATE jsa_runs SET sync_revision = OLD.sync_revision + 1 WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS trg_work_permits_sync_revision
AFTER UPDATE ON work_permits
FOR EACH ROW WHEN NEW.sync_revision = OLD.sync_revision
BEGIN
  UPDATE work_permits SET sync_revision = OLD.sync_revision + 1 WHERE id = NEW.id;
END;

CREATE TABLE IF NOT EXISTS offline_mutation_receipts (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  method TEXT NOT NULL,
  path TEXT NOT NULL,
  response_status INTEGER NOT NULL,
  response_json TEXT NOT NULL DEFAULT '{}',
  applied_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_offline_mutation_receipts_org_applied
  ON offline_mutation_receipts(organization_id, applied_at DESC);
CREATE INDEX IF NOT EXISTS idx_offline_mutation_receipts_user_applied
  ON offline_mutation_receipts(user_id, applied_at DESC);
