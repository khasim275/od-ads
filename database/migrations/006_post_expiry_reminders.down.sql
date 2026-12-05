-- Recovery only: restore the database backup taken before migration 006 first.
DROP INDEX IF EXISTS campaign_expiry_reminders_due_idx;
DROP TABLE IF EXISTS campaign_expiry_reminders;
