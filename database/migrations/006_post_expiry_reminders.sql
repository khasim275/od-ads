BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS campaign_expiry_reminders (
  id BIGSERIAL PRIMARY KEY,
  campaign_lead_id INTEGER NOT NULL REFERENCES campaign_leads(id) ON DELETE CASCADE,
  offset_days INTEGER NOT NULL CHECK (offset_days > 0 AND offset_days <= 365),
  due_at TIMESTAMPTZ NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  claimed_at TIMESTAMPTZ,
  sent_at TIMESTAMPTZ,
  last_error_code TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (campaign_lead_id, offset_days)
);

CREATE INDEX IF NOT EXISTS campaign_expiry_reminders_due_idx
  ON campaign_expiry_reminders (due_at, sent_at, claimed_at)
  WHERE sent_at IS NULL;

COMMIT;
