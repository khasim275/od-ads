-- Recovery only: review G1 schema output before uncommenting any column drops.
-- This file removes Phase 10 tables and indexes; existing columns are intentionally retained by default.
DROP INDEX IF EXISTS audit_log_entity_idx;
DROP INDEX IF EXISTS admin_notifications_normal_idx;
DROP INDEX IF EXISTS message_templates_key_idx;
DROP INDEX IF EXISTS lead_notes_inquiry_idx;
DROP INDEX IF EXISTS lead_status_log_inquiry_idx;
DROP INDEX IF EXISTS campaign_leads_phone_normalized_idx;
DROP INDEX IF EXISTS inquiries_phone_normalized_idx;
DROP INDEX IF EXISTS bookings_status_created_idx;
DROP INDEX IF EXISTS bookings_location_dates_idx;
DROP INDEX IF EXISTS quote_line_items_quote_idx;
DROP INDEX IF EXISTS quotes_status_created_idx;
DROP INDEX IF EXISTS quotes_public_token_idx;
DROP TABLE IF EXISTS ad_spend;
DROP TABLE IF EXISTS audit_log;
DROP TABLE IF EXISTS customer_messages;
DROP TABLE IF EXISTS app_settings;
DROP TABLE IF EXISTS lead_notes;
DROP TABLE IF EXISTS lead_status_log;
DROP TABLE IF EXISTS bookings;
DROP TABLE IF EXISTS quote_line_items;
DROP TABLE IF EXISTS quotes;
DROP TABLE IF EXISTS ad_locations;
-- Uncomment only columns proven absent before migration 004:
-- ALTER TABLE inquiries DROP COLUMN IF EXISTS phone_normalized;
-- ALTER TABLE campaign_leads DROP COLUMN IF EXISTS phone_normalized;
-- ALTER TABLE campaign_leads DROP COLUMN IF EXISTS submission_id;
-- ALTER TABLE campaign_leads DROP COLUMN IF EXISTS spam_check;
-- ALTER TABLE campaign_leads DROP COLUMN IF EXISTS speed_alert_sent_at;
