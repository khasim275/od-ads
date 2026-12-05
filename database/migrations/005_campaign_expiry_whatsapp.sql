BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE campaign_leads
  ADD COLUMN IF NOT EXISTS expiry_alert_sent_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS campaign_leads_expiry_alert_idx
  ON campaign_leads (status, expiry_alert_sent_at, end_at, end_date)
  WHERE status = 'active';

COMMIT;
