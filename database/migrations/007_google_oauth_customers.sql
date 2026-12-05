BEGIN;

SET LOCAL lock_timeout = '5s';

ALTER TABLE admin_users ADD COLUMN IF NOT EXISTS google_subject TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS admin_users_google_subject_idx
  ON admin_users (google_subject) WHERE google_subject IS NOT NULL;

CREATE TABLE IF NOT EXISTS customer_users (
  id BIGSERIAL PRIMARY KEY,
  email VARCHAR(150) NOT NULL UNIQUE,
  password_hash TEXT,
  name VARCHAR(100) NOT NULL,
  google_subject TEXT,
  avatar_url TEXT,
  auth_provider VARCHAR(20) NOT NULL DEFAULT 'password'
    CHECK (auth_provider IN ('password', 'google', 'password_google')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS customer_users_google_subject_idx
  ON customer_users (google_subject) WHERE google_subject IS NOT NULL;

ALTER TABLE inquiries ADD COLUMN IF NOT EXISTS customer_user_id BIGINT
  REFERENCES customer_users(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS inquiries_customer_user_id_idx
  ON inquiries (customer_user_id);

COMMIT;
