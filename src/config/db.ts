import { Pool } from 'pg';
import { env } from './env';
import { logger } from '../common/logger/logger';

const requiresSsl =
  env.DATABASE_URL.includes('sslmode=require') ||
  env.DATABASE_URL.includes('neon.tech') ||
  env.NODE_ENV === 'production';

export const pool = new Pool({
  connectionString: env.DATABASE_URL,
  max: 20,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 30000,
  ...(requiresSsl ? { ssl: { rejectUnauthorized: false } } : {}),
});

const INIT_SCHEMA_SQL = `
DO $$ BEGIN
  CREATE TYPE registration_status AS ENUM (
    'PENDING',
    'LINK_VERIFIED',
    'OTP_SENT',
    'OTP_VERIFIED',
    'COMPLETED'
  );
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE user_role AS ENUM ('USER', 'ADMIN');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

CREATE TABLE IF NOT EXISTS registrations (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  username        VARCHAR(30) NOT NULL,
  email           VARCHAR(255) NOT NULL,
  mobile          VARCHAR(15) NOT NULL,
  first_name      VARCHAR(50),
  middle_name     VARCHAR(50),
  last_name       VARCHAR(50),
  status          registration_status NOT NULL DEFAULT 'PENDING',
  link_token_hash VARCHAR(64) NOT NULL UNIQUE,
  link_expires_at TIMESTAMPTZ NOT NULL,
  otp_hash        VARCHAR(64),
  otp_expires_at  TIMESTAMPTZ,
  otp_attempts    INTEGER NOT NULL DEFAULT 0,
  otp_sent_at     TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_registrations_email ON registrations (email);
CREATE INDEX IF NOT EXISTS idx_registrations_created_at ON registrations (created_at);

CREATE TABLE IF NOT EXISTS users (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  username              VARCHAR(30) NOT NULL UNIQUE,
  email                 VARCHAR(255) NOT NULL UNIQUE,
  mobile                VARCHAR(15) NOT NULL UNIQUE,
  first_name            VARCHAR(50) NOT NULL,
  middle_name           VARCHAR(50),
  last_name             VARCHAR(50) NOT NULL,
  password_hash         TEXT NOT NULL,
  roles                 user_role[] NOT NULL DEFAULT ARRAY['USER']::user_role[],
  is_verified           BOOLEAN NOT NULL DEFAULT TRUE,
  require_otp           BOOLEAN NOT NULL DEFAULT FALSE,
  login_otp_hash        VARCHAR(64),
  login_otp_expires_at  TIMESTAMPTZ,
  login_otp_attempts    INTEGER NOT NULL DEFAULT 0,
  failed_login_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until          TIMESTAMPTZ,
  expires_at            TIMESTAMPTZ,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_users_email ON users (email);
CREATE INDEX IF NOT EXISTS idx_users_username ON users (username);

CREATE TABLE IF NOT EXISTS refresh_tokens (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id              UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash           VARCHAR(64) NOT NULL UNIQUE,
  family_id            UUID NOT NULL,
  expires_at           TIMESTAMPTZ NOT NULL,
  revoked_at           TIMESTAMPTZ,
  replaced_by_token_id UUID,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user_id ON refresh_tokens (user_id);
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_family_id ON refresh_tokens (family_id);

CREATE TABLE IF NOT EXISTS user_devices (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  ip_address   VARCHAR(64) NOT NULL,
  user_agent   TEXT,
  is_approved  BOOLEAN NOT NULL DEFAULT FALSE,
  last_used_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, ip_address)
);

CREATE INDEX IF NOT EXISTS idx_user_devices_user_id ON user_devices (user_id);

DO $$ BEGIN
  CREATE TYPE provider_auth_type AS ENUM ('APP_PASSWORD', 'OAUTH2');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE email_protocol AS ENUM ('IMAP', 'POP3');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE security_protocol AS ENUM ('SSL', 'TLS', 'STARTTLS', 'NONE');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

CREATE TABLE IF NOT EXISTS providers (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug                VARCHAR(64) NOT NULL UNIQUE,
  name                VARCHAR(100) NOT NULL,
  is_active           BOOLEAN NOT NULL DEFAULT TRUE,
  logo_url            TEXT,
  help_url            TEXT,
  auth_type           provider_auth_type NOT NULL DEFAULT 'APP_PASSWORD',
  supported_protocols email_protocol[] NOT NULL DEFAULT ARRAY['IMAP']::email_protocol[],
  imap_host           VARCHAR(255),
  imap_port           INTEGER,
  imap_security       security_protocol,
  smtp_host           VARCHAR(255) NOT NULL,
  smtp_port           INTEGER NOT NULL,
  smtp_security       security_protocol NOT NULL,
  pop3_host           VARCHAR(255),
  pop3_port           INTEGER,
  pop3_security       security_protocol,
  domains             TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_providers_slug ON providers (slug);
CREATE INDEX IF NOT EXISTS idx_providers_is_active ON providers (is_active);
CREATE INDEX IF NOT EXISTS idx_providers_domains ON providers USING GIN (domains);

DO $$ BEGIN
  CREATE TYPE mailbox_status AS ENUM ('PENDING', 'VERIFIED', 'FAILED', 'DISABLED');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

CREATE TABLE IF NOT EXISTS mailboxes (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider_slug     VARCHAR(64) NOT NULL,
  email_address     VARCHAR(255) NOT NULL,
  display_name      VARCHAR(100),
  label             VARCHAR(64),
  incoming_protocol email_protocol NOT NULL DEFAULT 'IMAP',
  auth_type         provider_auth_type NOT NULL DEFAULT 'APP_PASSWORD',
  credential_cipher TEXT NOT NULL,
  credential_iv     VARCHAR(64) NOT NULL,
  credential_tag    VARCHAR(64) NOT NULL,
  key_version       VARCHAR(32) NOT NULL,
  status            mailbox_status NOT NULL DEFAULT 'PENDING',
  last_sync_at      TIMESTAMPTZ,
  last_error        TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, email_address)
);

CREATE INDEX IF NOT EXISTS idx_mailboxes_user_id ON mailboxes (user_id);

CREATE TABLE IF NOT EXISTS emails (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  mailbox_id      UUID NOT NULL REFERENCES mailboxes(id) ON DELETE CASCADE,
  folder          VARCHAR(128) NOT NULL DEFAULT 'INBOX',
  uid             INTEGER NOT NULL,
  message_id      VARCHAR(512) NOT NULL,
  from_name       VARCHAR(255) NOT NULL DEFAULT '',
  from_address    VARCHAR(255) NOT NULL,
  to_addresses    JSONB NOT NULL DEFAULT '[]'::jsonb,
  cc_addresses    JSONB NOT NULL DEFAULT '[]'::jsonb,
  subject         TEXT NOT NULL DEFAULT '',
  snippet         TEXT NOT NULL DEFAULT '',
  body_text       TEXT NOT NULL DEFAULT '',
  body_html       TEXT NOT NULL DEFAULT '',
  date            TIMESTAMPTZ NOT NULL,
  is_read         BOOLEAN NOT NULL DEFAULT FALSE,
  is_starred      BOOLEAN NOT NULL DEFAULT FALSE,
  has_attachments BOOLEAN NOT NULL DEFAULT FALSE,
  is_deleted      BOOLEAN NOT NULL DEFAULT FALSE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (mailbox_id, folder, uid)
);

CREATE INDEX IF NOT EXISTS idx_emails_mailbox_folder_date
  ON emails (mailbox_id, folder, date DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_emails_message_id ON emails (message_id);

CREATE TABLE IF NOT EXISTS attachments (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email_id   UUID NOT NULL REFERENCES emails(id) ON DELETE CASCADE,
  filename   VARCHAR(255) NOT NULL,
  mime_type  VARCHAR(127) NOT NULL,
  size       INTEGER NOT NULL,
  part_id    VARCHAR(64) NOT NULL,
  content_id VARCHAR(255)
);

CREATE INDEX IF NOT EXISTS idx_attachments_email_id ON attachments (email_id);
`;

/**
 * Automatically creates required enums, tables, and indexes if they do not exist.
 */
export async function initializeDatabase(): Promise<void> {
  await pool.query(INIT_SCHEMA_SQL);
  logger.info('Database tables verified/created');
}
