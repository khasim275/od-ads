-- Recovery: restore the database backup taken before applying migration 005.
DROP INDEX IF EXISTS campaign_leads_expiry_alert_idx;
-- Uncomment only if expiry_alert_sent_at did not exist before migration 005:
-- ALTER TABLE campaign_leads DROP COLUMN IF EXISTS expiry_alert_sent_at;
