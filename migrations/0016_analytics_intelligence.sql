PRAGMA foreign_keys = ON;

-- Phase 16 keeps analytics derived from operational source records so metrics cannot
-- drift away from the underlying EHS data. This table only records report exports
-- for auditability; it does not cache or duplicate safety metrics.
CREATE TABLE IF NOT EXISTS analytics_export_events (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  facility_id TEXT,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  export_format TEXT NOT NULL DEFAULT 'CSV' CHECK (export_format IN ('CSV')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT,
  FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_analytics_exports_org_time
  ON analytics_export_events(organization_id, created_at DESC);
