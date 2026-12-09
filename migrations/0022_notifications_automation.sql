PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS organization_notification_settings (
  organization_id TEXT PRIMARY KEY,
  email_enabled INTEGER NOT NULL DEFAULT 1 CHECK (email_enabled IN (0,1)),
  sms_enabled INTEGER NOT NULL DEFAULT 0 CHECK (sms_enabled IN (0,1)),
  push_enabled INTEGER NOT NULL DEFAULT 0 CHECK (push_enabled IN (0,1)),
  due_soon_enabled INTEGER NOT NULL DEFAULT 1 CHECK (due_soon_enabled IN (0,1)),
  due_today_enabled INTEGER NOT NULL DEFAULT 1 CHECK (due_today_enabled IN (0,1)),
  overdue_escalation_enabled INTEGER NOT NULL DEFAULT 1 CHECK (overdue_escalation_enabled IN (0,1)),
  escalation_roles_json TEXT NOT NULL DEFAULT '["OWNER","ADMIN","EHS_ADMIN","SAFETY_MANAGER"]',
  max_attempts INTEGER NOT NULL DEFAULT 5 CHECK (max_attempts BETWEEN 1 AND 10),
  retry_base_minutes INTEGER NOT NULL DEFAULT 15 CHECK (retry_base_minutes BETWEEN 1 AND 1440),
  updated_by_user_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (updated_by_user_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS notification_endpoints (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  channel TEXT NOT NULL CHECK (channel IN ('SMS','PUSH')),
  address TEXT NOT NULL,
  label TEXT NOT NULL DEFAULT '',
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1)),
  verified_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  UNIQUE (organization_id, user_id, channel, address)
);

CREATE INDEX IF NOT EXISTS idx_notification_endpoints_user
  ON notification_endpoints(organization_id, user_id, channel, enabled);

CREATE TABLE IF NOT EXISTS notification_outbox (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  recipient_user_id TEXT,
  channel TEXT NOT NULL CHECK (channel IN ('EMAIL','SMS','PUSH')),
  recipient_address TEXT NOT NULL,
  notification_type TEXT NOT NULL,
  source_type TEXT,
  source_id TEXT,
  dedupe_key TEXT NOT NULL,
  subject TEXT NOT NULL DEFAULT '',
  body_text TEXT NOT NULL DEFAULT '',
  body_html TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','PROCESSING','DELIVERED','FAILED','DEAD_LETTER','CANCELLED')),
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  max_attempts INTEGER NOT NULL DEFAULT 5 CHECK (max_attempts BETWEEN 1 AND 10),
  next_attempt_at TEXT NOT NULL DEFAULT (datetime('now')),
  provider TEXT,
  provider_message_id TEXT,
  last_error TEXT,
  delivered_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (recipient_user_id) REFERENCES users(id) ON DELETE SET NULL,
  UNIQUE (organization_id, channel, dedupe_key)
);

CREATE INDEX IF NOT EXISTS idx_notification_outbox_due
  ON notification_outbox(status, next_attempt_at, created_at);
CREATE INDEX IF NOT EXISTS idx_notification_outbox_org
  ON notification_outbox(organization_id, created_at DESC);

CREATE TABLE IF NOT EXISTS notification_delivery_attempts (
  id TEXT PRIMARY KEY,
  notification_id TEXT NOT NULL,
  organization_id TEXT NOT NULL,
  attempt_number INTEGER NOT NULL,
  provider TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('DELIVERED','FAILED')),
  provider_message_id TEXT,
  error_message TEXT,
  attempted_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (notification_id) REFERENCES notification_outbox(id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_notification_attempts_notification
  ON notification_delivery_attempts(notification_id, attempted_at DESC);

CREATE TABLE IF NOT EXISTS automation_runs (
  id TEXT PRIMARY KEY,
  trigger_type TEXT NOT NULL CHECK (trigger_type IN ('CRON','MANUAL')),
  organization_id TEXT,
  status TEXT NOT NULL CHECK (status IN ('RUNNING','SUCCEEDED','PARTIAL','FAILED','SKIPPED')),
  compliance_created INTEGER NOT NULL DEFAULT 0,
  training_created INTEGER NOT NULL DEFAULT 0,
  inspections_created INTEGER NOT NULL DEFAULT 0,
  reminders_processed INTEGER NOT NULL DEFAULT 0,
  notifications_queued INTEGER NOT NULL DEFAULT 0,
  deliveries_succeeded INTEGER NOT NULL DEFAULT 0,
  deliveries_failed INTEGER NOT NULL DEFAULT 0,
  details_json TEXT NOT NULL DEFAULT '{}',
  error_message TEXT,
  started_at TEXT NOT NULL DEFAULT (datetime('now')),
  finished_at TEXT,
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_automation_runs_org
  ON automation_runs(organization_id, started_at DESC);

CREATE TABLE IF NOT EXISTS automation_locks (
  lock_name TEXT PRIMARY KEY,
  owner_token TEXT,
  locked_until TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
