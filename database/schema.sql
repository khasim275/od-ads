CREATE TABLE IF NOT EXISTS admin_users (
  id SERIAL PRIMARY KEY,
  email VARCHAR(150) UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  name VARCHAR(100) NOT NULL,
  role VARCHAR(20) NOT NULL DEFAULT 'admin'
    CHECK (role IN ('admin', 'staff')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS admin_invites (
  id SERIAL PRIMARY KEY,
  email VARCHAR(150) NOT NULL,
  role VARCHAR(20) NOT NULL CHECK (role IN ('admin', 'staff')),
  token_hash TEXT NOT NULL,
  invited_by INTEGER REFERENCES admin_users(id) ON DELETE SET NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS login_audit (
  id SERIAL PRIMARY KEY,
  event_type VARCHAR(40) NOT NULL,
  actor_id INTEGER REFERENCES admin_users(id) ON DELETE SET NULL,
  email VARCHAR(150),
  ip_address VARCHAR(60),
  details TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS inquiries (
  id SERIAL PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  business VARCHAR(120) NOT NULL,
  email VARCHAR(150) NOT NULL,
  phone VARCHAR(30),
  service VARCHAR(100) NOT NULL
    CHECK (service IN (
      'Mobile vehicle advertising',
      'Roadside / outdoor advertising',
      'Campaign consultation',
      'Not sure yet'
    )),
  message TEXT,
  status VARCHAR(20) NOT NULL DEFAULT 'new'
    CHECK (status IN ('new', 'contacted', 'quoted', 'won', 'closed')),
  source VARCHAR(50) NOT NULL DEFAULT 'website_form'
    CHECK (source IN (
      'website_form',
      'showcase_booking',
      'google',
      'whatsapp',
      'direct_call',
      'referral',
      'other'
    )),
  first_source VARCHAR(50)
    CHECK (first_source IS NULL OR first_source IN (
      'website_form',
      'showcase_booking',
      'google',
      'whatsapp',
      'direct_call',
      'referral',
      'other'
    )),
  referrer TEXT,
  utm_source VARCHAR(100),
  utm_medium VARCHAR(100),
  utm_campaign VARCHAR(150),
  heard_about TEXT,
  assigned_to INTEGER REFERENCES admin_users(id) ON DELETE SET NULL,
  first_contacted_at TIMESTAMPTZ,
  closed_reason VARCHAR(50)
    CHECK (closed_reason IS NULL OR closed_reason IN (
      'price_too_high',
      'no_response',
      'chose_competitor',
      'not_interested',
      'timing',
      'other'
    )),
  closed_note TEXT,
  ip_address VARCHAR(60),
  user_agent TEXT,
  last_activity_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS campaign_leads (
  id SERIAL PRIMARY KEY,
  inquiry_id INTEGER UNIQUE REFERENCES inquiries(id) ON DELETE SET NULL,
  business_name VARCHAR(120) NOT NULL,
  campaign_type VARCHAR(100),
  location VARCHAR(150),
  budget VARCHAR(50),
  final_amount NUMERIC(12, 2)
    CHECK (final_amount IS NULL OR final_amount >= 0),
  cost_amount NUMERIC(12, 2)
    CHECK (cost_amount IS NULL OR cost_amount >= 0),
  paid_amount NUMERIC(12, 2) NOT NULL DEFAULT 0
    CHECK (paid_amount >= 0),
  start_date DATE,
  end_date DATE,
  end_at TIMESTAMPTZ,
  auto_stop BOOLEAN NOT NULL DEFAULT TRUE,
  ended_reason VARCHAR(30)
    CHECK (ended_reason IS NULL OR ended_reason IN ('manual', 'time_expired', 'cancelled')),
  auto_stopped_at TIMESTAMPTZ,
  expiry_alert_sent_at TIMESTAMPTZ,
  expiry_alert_stage VARCHAR(20)
    CHECK (expiry_alert_stage IS NULL OR expiry_alert_stage IN ('3d', '24h', 'expired')),
  renewed_from_id INTEGER REFERENCES campaign_leads(id) ON DELETE SET NULL,
  status VARCHAR(30) NOT NULL DEFAULT 'new'
    CHECK (status IN ('new', 'planned', 'active', 'completed', 'cancelled', 'lost')),
  notes TEXT,
  assigned_to INTEGER REFERENCES admin_users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (start_date IS NULL OR end_date IS NULL OR end_date >= start_date)
);

ALTER TABLE campaign_leads ADD COLUMN IF NOT EXISTS cost_amount NUMERIC(12, 2);
ALTER TABLE campaign_leads ADD COLUMN IF NOT EXISTS paid_amount NUMERIC(12, 2) NOT NULL DEFAULT 0;
ALTER TABLE campaign_leads ADD COLUMN IF NOT EXISTS end_at TIMESTAMPTZ;
ALTER TABLE campaign_leads ADD COLUMN IF NOT EXISTS auto_stop BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE campaign_leads ADD COLUMN IF NOT EXISTS ended_reason VARCHAR(30);
ALTER TABLE campaign_leads ADD COLUMN IF NOT EXISTS auto_stopped_at TIMESTAMPTZ;
ALTER TABLE campaign_leads ADD COLUMN IF NOT EXISTS expiry_alert_stage VARCHAR(20);
ALTER TABLE campaign_leads ADD COLUMN IF NOT EXISTS renewed_from_id INTEGER REFERENCES campaign_leads(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS campaign_events (
  id SERIAL PRIMARY KEY,
  campaign_lead_id INTEGER NOT NULL REFERENCES campaign_leads(id) ON DELETE CASCADE,
  event_type VARCHAR(50) NOT NULL
    CHECK (event_type IN (
      'call_made',
      'whatsapp_sent',
      'meeting_scheduled',
      'quotation_sent',
      'customer_interested',
      'campaign_started',
      'campaign_completed',
      'campaign_auto_stopped',
      'campaign_renewed',
      'payment_recorded',
      'customer_not_interested',
      'note'
    )),
  event_note TEXT,
  created_by INTEGER REFERENCES admin_users(id) ON DELETE SET NULL,
  event_date TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE campaign_events DROP CONSTRAINT IF EXISTS campaign_events_event_type_check;
ALTER TABLE campaign_events ADD CONSTRAINT campaign_events_event_type_check
  CHECK (event_type IN (
    'call_made',
    'whatsapp_sent',
    'meeting_scheduled',
    'quotation_sent',
    'customer_interested',
    'campaign_started',
    'campaign_completed',
    'campaign_auto_stopped',
    'campaign_renewed',
    'payment_recorded',
    'customer_not_interested',
    'note'
  ));

CREATE TABLE IF NOT EXISTS admin_notifications (
  id SERIAL PRIMARY KEY,
  type VARCHAR(40) NOT NULL
    CHECK (type IN (
      'campaign_expiring_3d',
      'campaign_expiring_24h',
      'campaign_auto_stopped',
      'campaign_started',
      'payment_overdue',
      'system'
    )),
  title VARCHAR(160) NOT NULL,
  message TEXT NOT NULL,
  link VARCHAR(255),
  campaign_lead_id INTEGER REFERENCES campaign_leads(id) ON DELETE CASCADE,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS inquiry_events (
  id SERIAL PRIMARY KEY,
  inquiry_id INTEGER NOT NULL REFERENCES inquiries(id) ON DELETE CASCADE,
  event_type VARCHAR(50) NOT NULL
    CHECK (event_type IN (
      'created',
      'status_change',
      'call_made',
      'whatsapp_sent',
      'assigned',
      'note',
      'meeting_scheduled',
      'quotation_sent',
      'customer_interested',
      'customer_not_interested'
    )),
  event_note TEXT,
  created_by INTEGER REFERENCES admin_users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS campaign_photos (
  id SERIAL PRIMARY KEY,
  campaign_lead_id INTEGER NOT NULL REFERENCES campaign_leads(id) ON DELETE CASCADE,
  file_path TEXT NOT NULL,
  caption TEXT,
  uploaded_by INTEGER REFERENCES admin_users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS message_templates (
  id SERIAL PRIMARY KEY,
  name VARCHAR(80) NOT NULL UNIQUE,
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS site_analytics (
  id SERIAL PRIMARY KEY,
  page_path VARCHAR(255) NOT NULL,
  event_type VARCHAR(50) NOT NULL
    CHECK (event_type IN (
      'page_view',
      'cta_click',
      'showcase_booking_click',
      'form_submit_success',
      'phone_click',
      'whatsapp_click',
      'email_click'
    )),
  referrer TEXT,
  device_type VARCHAR(30),
  ip_address VARCHAR(60),
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS showcase_submissions (
  id SERIAL PRIMARY KEY,
  business_name VARCHAR(120),
  headline VARCHAR(150),
  offer_text VARCHAR(200),
  phone_number VARCHAR(30),
  brand_color VARCHAR(10),
  ad_format VARCHAR(50)
    CHECK (ad_format IS NULL OR ad_format IN ('auto', 'cycle', 'roadside')),
  source VARCHAR(50) NOT NULL DEFAULT 'showcase_booking'
    CHECK (source = 'showcase_booking'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS inquiries_status_idx ON inquiries (status);
CREATE INDEX IF NOT EXISTS admin_invites_token_hash_idx ON admin_invites (token_hash);
CREATE INDEX IF NOT EXISTS admin_invites_pending_idx ON admin_invites (email, expires_at) WHERE used_at IS NULL;
CREATE INDEX IF NOT EXISTS login_audit_created_at_idx ON login_audit (created_at DESC);
CREATE INDEX IF NOT EXISTS inquiries_created_at_idx ON inquiries (created_at DESC);
CREATE INDEX IF NOT EXISTS inquiries_source_idx ON inquiries (source);
CREATE INDEX IF NOT EXISTS inquiries_email_created_idx ON inquiries (email, created_at DESC);
CREATE INDEX IF NOT EXISTS inquiries_assigned_to_idx ON inquiries (assigned_to);
CREATE INDEX IF NOT EXISTS inquiries_last_activity_idx ON inquiries (last_activity_at);
CREATE INDEX IF NOT EXISTS campaign_leads_status_idx ON campaign_leads (status);
CREATE INDEX IF NOT EXISTS campaign_leads_end_date_idx ON campaign_leads (end_date);
CREATE INDEX IF NOT EXISTS campaign_leads_active_end_idx ON campaign_leads (end_date, end_at) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS admin_notifications_unread_idx ON admin_notifications (is_read, created_at DESC);
CREATE INDEX IF NOT EXISTS inquiry_events_inquiry_idx ON inquiry_events (inquiry_id, created_at DESC);
CREATE INDEX IF NOT EXISTS campaign_events_campaign_idx ON campaign_events (campaign_lead_id, event_date DESC);
CREATE INDEX IF NOT EXISTS campaign_photos_campaign_idx ON campaign_photos (campaign_lead_id, created_at DESC);
CREATE INDEX IF NOT EXISTS site_analytics_created_event_idx ON site_analytics (created_at DESC, event_type);

CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION track_inquiry_update()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    NEW.last_activity_at = NOW();
    IF NEW.status = 'contacted' AND NEW.first_contacted_at IS NULL THEN
      NEW.first_contacted_at = NOW();
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION track_inquiry_event()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  UPDATE inquiries
  SET last_activity_at = NEW.created_at,
      updated_at = GREATEST(updated_at, NEW.created_at),
      first_contacted_at = CASE
        WHEN NEW.event_type IN ('call_made', 'whatsapp_sent') AND first_contacted_at IS NULL
          THEN NEW.created_at
        ELSE first_contacted_at
      END
  WHERE id = NEW.inquiry_id;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS inquiries_track_update ON inquiries;
CREATE TRIGGER inquiries_track_update
BEFORE UPDATE ON inquiries
FOR EACH ROW EXECUTE FUNCTION track_inquiry_update();

DROP TRIGGER IF EXISTS inquiry_events_track_activity ON inquiry_events;
CREATE TRIGGER inquiry_events_track_activity
AFTER INSERT ON inquiry_events
FOR EACH ROW EXECUTE FUNCTION track_inquiry_event();

DROP TRIGGER IF EXISTS campaign_leads_set_updated_at ON campaign_leads;
CREATE TRIGGER campaign_leads_set_updated_at
BEFORE UPDATE ON campaign_leads
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND table_name = 'message_templates'
      AND column_name = 'key'
  ) THEN
    INSERT INTO message_templates (name, body, key, title)
    VALUES
      ('First greeting', 'Hi {name}, thanks for contacting OD ADS about {service}. We would be happy to discuss a campaign for {business}.', 'first_greeting', 'First greeting'),
      ('Quotation follow-up', 'Hi {name}, I am following up on the OD ADS quotation for {business}. Let me know if you have any questions.', 'quotation_follow_up', 'Quotation follow-up'),
      ('Reminder', 'Hi {name}, just checking in about your {service} campaign for {business}. Please let us know a convenient time to talk.', 'reminder', 'Reminder')
    ON CONFLICT (name) DO NOTHING;
  ELSE
    INSERT INTO message_templates (name, body)
    VALUES
      ('First greeting', 'Hi {name}, thanks for contacting OD ADS about {service}. We would be happy to discuss a campaign for {business}.'),
      ('Quotation follow-up', 'Hi {name}, I am following up on the OD ADS quotation for {business}. Let me know if you have any questions.'),
      ('Reminder', 'Hi {name}, just checking in about your {service} campaign for {business}. Please let us know a convenient time to talk.')
    ON CONFLICT (name) DO NOTHING;
  END IF;
END $$;
