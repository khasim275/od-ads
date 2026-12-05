BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS ad_locations (
  id BIGSERIAL PRIMARY KEY,
  name VARCHAR(160) NOT NULL,
  location_type VARCHAR(80) NOT NULL DEFAULT 'outdoor',
  visibility VARCHAR(120),
  route_tags TEXT,
  daily_rate_paise BIGINT NOT NULL DEFAULT 0 CHECK (daily_rate_paise >= 0),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS quotes (
  id BIGSERIAL PRIMARY KEY,
  inquiry_id INTEGER REFERENCES inquiries(id) ON DELETE SET NULL,
  campaign_lead_id INTEGER REFERENCES campaign_leads(id) ON DELETE SET NULL,
  quote_no VARCHAR(40) NOT NULL UNIQUE,
  prepared_for VARCHAR(160) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'sent', 'accepted', 'rejected', 'expired')),
  subtotal_paise BIGINT NOT NULL DEFAULT 0 CHECK (subtotal_paise >= 0),
  discount_paise BIGINT NOT NULL DEFAULT 0 CHECK (discount_paise >= 0),
  gst_percent NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (gst_percent >= 0 AND gst_percent <= 28),
  gst_amount_paise BIGINT NOT NULL DEFAULT 0 CHECK (gst_amount_paise >= 0),
  total_paise BIGINT NOT NULL DEFAULT 0 CHECK (total_paise >= 0),
  valid_until DATE NOT NULL,
  quote_terms TEXT,
  public_token TEXT,
  viewed_at TIMESTAMPTZ,
  responded_at TIMESTAMPTZ,
  accepted_name TEXT,
  accepted_ip_hash TEXT,
  rejection_reason TEXT,
  deleted_at TIMESTAMPTZ,
  created_by INTEGER REFERENCES admin_users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS quote_line_items (
  id BIGSERIAL PRIMARY KEY,
  quote_id BIGINT NOT NULL REFERENCES quotes(id) ON DELETE CASCADE,
  ad_location_id BIGINT REFERENCES ad_locations(id) ON DELETE SET NULL,
  description VARCHAR(240) NOT NULL,
  quantity_days INTEGER NOT NULL DEFAULT 1 CHECK (quantity_days > 0),
  rate_paise BIGINT NOT NULL DEFAULT 0 CHECK (rate_paise >= 0),
  amount_paise BIGINT NOT NULL DEFAULT 0 CHECK (amount_paise >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS bookings (
  id BIGSERIAL PRIMARY KEY,
  quote_id BIGINT REFERENCES quotes(id) ON DELETE SET NULL,
  campaign_lead_id INTEGER REFERENCES campaign_leads(id) ON DELETE SET NULL,
  ad_location_id BIGINT NOT NULL REFERENCES ad_locations(id) ON DELETE RESTRICT,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'cancelled')),
  cancel_reason TEXT,
  cancelled_at TIMESTAMPTZ,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (end_date >= start_date)
);

CREATE TABLE IF NOT EXISTS lead_status_log (
  id BIGSERIAL PRIMARY KEY,
  inquiry_id INTEGER REFERENCES inquiries(id) ON DELETE CASCADE,
  from_status VARCHAR(30),
  to_status VARCHAR(30) NOT NULL,
  actor_id INTEGER REFERENCES admin_users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS lead_notes (
  id BIGSERIAL PRIMARY KEY,
  inquiry_id INTEGER NOT NULL REFERENCES inquiries(id) ON DELETE CASCADE,
  note TEXT NOT NULL,
  created_by INTEGER REFERENCES admin_users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE inquiries ADD COLUMN IF NOT EXISTS phone_normalized TEXT;
ALTER TABLE inquiries ADD COLUMN IF NOT EXISTS submission_id UUID;
ALTER TABLE admin_users ADD COLUMN IF NOT EXISTS google_subject TEXT;
ALTER TABLE admin_users ADD COLUMN IF NOT EXISTS internal_password_salt TEXT;
ALTER TABLE admin_users ADD COLUMN IF NOT EXISTS internal_password_hash TEXT;
ALTER TABLE campaign_leads ADD COLUMN IF NOT EXISTS phone_normalized TEXT;
ALTER TABLE campaign_leads ADD COLUMN IF NOT EXISTS submission_id UUID;
ALTER TABLE campaign_leads ADD COLUMN IF NOT EXISTS spam_check TEXT;
ALTER TABLE campaign_leads ADD COLUMN IF NOT EXISTS speed_alert_sent_at TIMESTAMPTZ;
ALTER TABLE campaign_leads ADD COLUMN IF NOT EXISTS public_token TEXT;
ALTER TABLE campaign_leads ADD COLUMN IF NOT EXISTS proof_sent_at TIMESTAMPTZ;
ALTER TABLE campaign_leads ADD COLUMN IF NOT EXISTS review_flagged_at TIMESTAMPTZ;
ALTER TABLE campaign_leads ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;

CREATE OR REPLACE FUNCTION normalize_od_phone(value TEXT)
RETURNS TEXT LANGUAGE SQL IMMUTABLE AS $$
  SELECT CASE
    WHEN regexp_replace(COALESCE(value, ''), '\\D', '', 'g') = '' THEN NULL
    WHEN regexp_replace(COALESCE(value, ''), '\\D', '', 'g') LIKE '91%' THEN right(regexp_replace(value, '\\D', '', 'g'), 10)
    ELSE right(regexp_replace(value, '\\D', '', 'g'), 10)
  END
$$;

UPDATE inquiries SET phone_normalized = normalize_od_phone(phone) WHERE phone_normalized IS NULL;
UPDATE campaign_leads c
SET phone_normalized = normalize_od_phone(i.phone)
FROM inquiries i
WHERE c.inquiry_id = i.id AND c.phone_normalized IS NULL;

CREATE OR REPLACE FUNCTION sync_inquiry_phone_normalized()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  NEW.phone_normalized = normalize_od_phone(NEW.phone);
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS inquiries_phone_normalized ON inquiries;
CREATE TRIGGER inquiries_phone_normalized BEFORE INSERT OR UPDATE OF phone ON inquiries
FOR EACH ROW EXECUTE FUNCTION sync_inquiry_phone_normalized();

ALTER TABLE admin_notifications ADD COLUMN IF NOT EXISTS priority TEXT NOT NULL DEFAULT 'urgent';
ALTER TABLE admin_notifications ADD COLUMN IF NOT EXISTS digest_sent_at TIMESTAMPTZ;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'admin_notifications_priority_check') THEN
    ALTER TABLE admin_notifications ADD CONSTRAINT admin_notifications_priority_check CHECK (priority IN ('urgent', 'normal'));
  END IF;
END $$;

ALTER TABLE message_templates ADD COLUMN IF NOT EXISTS key TEXT;
ALTER TABLE message_templates ADD COLUMN IF NOT EXISTS title TEXT;
UPDATE message_templates SET key = lower(regexp_replace(name, '[^a-zA-Z0-9]+', '_', 'g')) WHERE key IS NULL;
UPDATE message_templates SET title = name WHERE title IS NULL;
ALTER TABLE message_templates ALTER COLUMN key SET NOT NULL;
ALTER TABLE message_templates ALTER COLUMN title SET NOT NULL;

CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by TEXT
);

CREATE TABLE IF NOT EXISTS customer_messages (
  id BIGSERIAL PRIMARY KEY,
  phone_normalized TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('review_request')),
  ref TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (phone_normalized, kind)
);

CREATE TABLE IF NOT EXISTS audit_log (
  id BIGSERIAL PRIMARY KEY,
  entity TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  action TEXT NOT NULL,
  actor TEXT NOT NULL,
  before_json JSONB,
  after_json JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ad_spend (
  id BIGSERIAL PRIMARY KEY,
  month DATE NOT NULL CHECK (EXTRACT(DAY FROM month) = 1),
  source_label TEXT NOT NULL,
  amount_paise BIGINT NOT NULL CHECK (amount_paise >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (month, source_label)
);

CREATE UNIQUE INDEX IF NOT EXISTS quotes_public_token_idx ON quotes (public_token) WHERE public_token IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS admin_users_google_subject_idx ON admin_users (google_subject) WHERE google_subject IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS campaign_leads_public_token_idx ON campaign_leads (public_token) WHERE public_token IS NOT NULL;
CREATE INDEX IF NOT EXISTS quotes_status_created_idx ON quotes (status, created_at DESC);
CREATE INDEX IF NOT EXISTS quote_line_items_quote_idx ON quote_line_items (quote_id);
CREATE INDEX IF NOT EXISTS bookings_location_dates_idx ON bookings (ad_location_id, start_date, end_date);
CREATE INDEX IF NOT EXISTS bookings_status_created_idx ON bookings (status, created_at);
CREATE INDEX IF NOT EXISTS inquiries_phone_normalized_idx ON inquiries (phone_normalized);
CREATE UNIQUE INDEX IF NOT EXISTS inquiries_submission_id_idx ON inquiries (submission_id) WHERE submission_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS campaign_leads_phone_normalized_idx ON campaign_leads (phone_normalized);
CREATE INDEX IF NOT EXISTS lead_status_log_inquiry_idx ON lead_status_log (inquiry_id, created_at DESC);
CREATE INDEX IF NOT EXISTS lead_notes_inquiry_idx ON lead_notes (inquiry_id, created_at DESC);
CREATE INDEX IF NOT EXISTS admin_notifications_normal_idx ON admin_notifications (created_at) WHERE priority = 'normal' AND digest_sent_at IS NULL;
CREATE INDEX IF NOT EXISTS audit_log_entity_idx ON audit_log (entity, entity_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS message_templates_key_idx ON message_templates (key);

INSERT INTO app_settings (key, value) VALUES
  ('gst_percent', '0'), ('quote_validity_days', '7'), ('quote_terms', 'Rates are valid until the date shown.'),
  ('whatsapp_number', '918247447276')
ON CONFLICT (key) DO NOTHING;

INSERT INTO message_templates (key, name, title, body)
VALUES
  ('first_reply', 'First reply', 'First reply', 'Hi {{name}}, thanks for contacting OD ADS. {{reply_promise}} Which area and type of advertising space are you looking for?'),
  ('quote_sent', 'Quote sent', 'Quote sent', 'Hi {{name}}, your OD ADS quote {{quote_no}} is ready. View and accept it here: {{quote_link}} Valid until {{valid_until}}.'),
  ('follow_up_day2', 'Follow-up day 2', 'Follow-up day 2', 'Hi {{name}}, following up on your advertising enquiry with OD ADS. Are you still interested? I can share options that fit your budget.'),
  ('booking_confirmed', 'Booking confirmed', 'Booking confirmed', 'Hi {{name}}, your booking at {{location}} for {{dates}} is confirmed. Thank you for choosing OD ADS.'),
  ('review_request', 'Review request', 'Review request', 'Hi {{name}}, thank you for working with OD ADS. If you were happy with our service, a short Google review would help us a lot: {{review_url}}')
ON CONFLICT (key) DO NOTHING;

COMMIT;
