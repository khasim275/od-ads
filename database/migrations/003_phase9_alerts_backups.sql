BEGIN;

CREATE TABLE IF NOT EXISTS email_log (
  id BIGSERIAL PRIMARY KEY,
  to_address TEXT NOT NULL,
  subject TEXT NOT NULL,
  status VARCHAR(30) NOT NULL,
  error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS email_log_created_at_idx ON email_log (created_at DESC);
CREATE INDEX IF NOT EXISTS email_log_status_created_at_idx ON email_log (status, created_at DESC);

CREATE TABLE IF NOT EXISTS scheduler_state (
  job_name VARCHAR(80) PRIMARY KEY,
  last_run_at TIMESTAMPTZ,
  last_success_at TIMESTAMPTZ,
  last_error TEXT,
  run_count INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS backup_log (
  id BIGSERIAL PRIMARY KEY,
  file_path TEXT,
  status VARCHAR(20) NOT NULL CHECK (status IN ('started', 'ok', 'failed')),
  size_bytes BIGINT,
  error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS backup_log_created_at_idx ON backup_log (created_at DESC);

CREATE TABLE IF NOT EXISTS app_state (
  key VARCHAR(100) PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMIT;
