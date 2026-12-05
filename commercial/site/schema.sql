-- Centaur Deploy licensing database (Cloudflare D1).
-- Apply with: wrangler d1 execute centaur-deploy --file schema.sql --remote

CREATE TABLE IF NOT EXISTS licenses (
  key                    TEXT PRIMARY KEY,
  plan                   TEXT NOT NULL CHECK (plan IN ('free', 'supported', 'managed', 'enterprise')),
  status                 TEXT NOT NULL CHECK (status IN ('trialing', 'active', 'past_due', 'canceled')),
  email                  TEXT NOT NULL,
  company                TEXT,
  stripe_customer_id     TEXT,
  stripe_subscription_id TEXT,
  checkout_session_id    TEXT UNIQUE,
  domains                TEXT NOT NULL DEFAULT '[]',
  created_at             TEXT NOT NULL,
  last_heartbeat_at      TEXT,
  last_ready             INTEGER
);

CREATE INDEX IF NOT EXISTS licenses_subscription ON licenses (stripe_subscription_id);

CREATE TABLE IF NOT EXISTS managed_requests (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  license_key     TEXT NOT NULL REFERENCES licenses (key),
  region          TEXT NOT NULL,
  slack_workspace TEXT NOT NULL,
  contact         TEXT NOT NULL,
  notes           TEXT NOT NULL DEFAULT '',
  created_at      TEXT NOT NULL
);
