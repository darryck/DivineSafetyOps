PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS pilot_programs (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','ACTIVE','COMPLETED','CANCELLED')),
  start_date TEXT,
  target_end_date TEXT,
  sponsor_user_id TEXT,
  lead_user_id TEXT,
  goals_json TEXT NOT NULL DEFAULT '[]',
  notes TEXT NOT NULL DEFAULT '',
  activated_at TEXT,
  completed_at TEXT,
  created_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (sponsor_user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (lead_user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_pilot_programs_org_status ON pilot_programs(organization_id,status,created_at DESC);

CREATE TABLE IF NOT EXISTS pilot_osha_mappings (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  pilot_id TEXT NOT NULL,
  facility_id TEXT NOT NULL,
  program_key TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  source_url TEXT,
  status TEXT NOT NULL DEFAULT 'NOT_REVIEWED' CHECK (status IN ('NOT_REVIEWED','IN_SCOPE','OUT_OF_SCOPE','NEEDS_REVIEW')),
  owner_user_id TEXT,
  notes TEXT NOT NULL DEFAULT '',
  reviewed_by_user_id TEXT,
  reviewed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (pilot_id) REFERENCES pilot_programs(id) ON DELETE CASCADE,
  FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE CASCADE,
  FOREIGN KEY (owner_user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (reviewed_by_user_id) REFERENCES users(id) ON DELETE SET NULL,
  UNIQUE (pilot_id,facility_id,program_key)
);
CREATE INDEX IF NOT EXISTS idx_pilot_osha_mapping ON pilot_osha_mappings(organization_id,pilot_id,facility_id,status);

CREATE TABLE IF NOT EXISTS pilot_metric_snapshots (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  pilot_id TEXT NOT NULL,
  snapshot_type TEXT NOT NULL DEFAULT 'CHECKPOINT' CHECK (snapshot_type IN ('BASELINE','CHECKPOINT','FINAL')),
  label TEXT NOT NULL DEFAULT '',
  metrics_json TEXT NOT NULL DEFAULT '{}',
  created_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (pilot_id) REFERENCES pilot_programs(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_pilot_snapshots ON pilot_metric_snapshots(pilot_id,created_at DESC);
