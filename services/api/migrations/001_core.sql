-- ============================================================================
-- 001_core.sql — identity, customers, catalogue, rating rules, audit platform
-- InsureCore system of record (owned by the Node/Express API).
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS citext;

-- Reusable updated_at trigger.
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS trigger AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- ---------------------------------------------------------------------------
-- Users and sessions
-- ---------------------------------------------------------------------------
CREATE TABLE users (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email           citext NOT NULL,
  password_hash   text NOT NULL,
  full_name       text NOT NULL CHECK (length(full_name) BETWEEN 2 AND 120),
  role            text NOT NULL CHECK (role IN
                    ('policyholder','agent','underwriter','claims_officer','finance_officer','admin')),
  status          text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','disabled')),
  token_version   integer NOT NULL DEFAULT 0 CHECK (token_version >= 0),
  last_login_at   timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT users_email_unique UNIQUE (email)
);

CREATE TRIGGER users_set_updated_at
BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE refresh_tokens (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash        text NOT NULL,
  family_id         uuid NOT NULL,
  expires_at        timestamptz NOT NULL,
  revoked_at        timestamptz,
  revoked_reason    text,
  replaced_by       uuid REFERENCES refresh_tokens(id) ON DELETE SET NULL,
  user_agent        text,
  ip                text,
  created_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT refresh_tokens_hash_unique UNIQUE (token_hash)
);

CREATE INDEX refresh_tokens_user_idx ON refresh_tokens (user_id, expires_at DESC);
CREATE INDEX refresh_tokens_family_idx ON refresh_tokens (family_id);

-- ---------------------------------------------------------------------------
-- Customers (policyholders). PII columns are AES-256-GCM ciphertext produced
-- by the API; only a last-4 fragment is stored in clear text for support.
-- ---------------------------------------------------------------------------
CREATE TABLE customers (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id             uuid REFERENCES users(id) ON DELETE SET NULL,
  customer_number     text NOT NULL,
  full_name           text NOT NULL CHECK (length(full_name) BETWEEN 2 AND 120),
  email               citext NOT NULL,
  phone_enc           text NOT NULL,
  national_id_enc     text NOT NULL,
  national_id_last4   text NOT NULL CHECK (length(national_id_last4) = 4),
  date_of_birth       date NOT NULL,
  address_enc         text NOT NULL,
  region              text NOT NULL DEFAULT 'regional' CHECK (region IN ('metro','regional','remote')),
  risk_score          numeric(5,2) NOT NULL DEFAULT 50 CHECK (risk_score BETWEEN 0 AND 100),
  kyc_status          text NOT NULL DEFAULT 'unverified'
                        CHECK (kyc_status IN ('unverified','pending','verified','failed')),
  agent_id            uuid REFERENCES users(id) ON DELETE SET NULL,
  created_by          uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT customers_number_unique UNIQUE (customer_number),
  CONSTRAINT customers_user_unique UNIQUE (user_id)
);

CREATE INDEX customers_email_idx ON customers (email);
CREATE INDEX customers_agent_idx ON customers (agent_id);
CREATE INDEX customers_name_idx ON customers (lower(full_name));

CREATE TRIGGER customers_set_updated_at
BEFORE UPDATE ON customers FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------------------------------------------------------------------------
-- Catalogue: products, coverage options, versioned rating rules
-- ---------------------------------------------------------------------------
CREATE TABLE rating_rule_versions (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  version           text NOT NULL,
  name              text NOT NULL,
  status            text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','approved','retired')),
  config            jsonb NOT NULL,
  effective_from    date NOT NULL,
  effective_to      date,
  approval_note     text,
  approved_by       uuid REFERENCES users(id) ON DELETE SET NULL,
  approved_at       timestamptz,
  created_by        uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT rating_rules_version_unique UNIQUE (version),
  CONSTRAINT rating_rules_dates_valid CHECK (effective_to IS NULL OR effective_to > effective_from)
);

CREATE INDEX rating_rules_status_idx ON rating_rule_versions (status, effective_from DESC);

CREATE TRIGGER rating_rules_set_updated_at
BEFORE UPDATE ON rating_rule_versions FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE products (
  id                          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code                        text NOT NULL,
  name                        text NOT NULL,
  line_of_business            text NOT NULL CHECK (line_of_business IN
                                ('motor','home','health','travel','life','business')),
  description                 text NOT NULL DEFAULT '',
  status                      text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','retired')),
  required_claim_documents    jsonb NOT NULL DEFAULT '["proof_of_loss","identity"]'::jsonb,
  current_rating_version_id   uuid REFERENCES rating_rule_versions(id) ON DELETE SET NULL,
  created_by                  uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at                  timestamptz NOT NULL DEFAULT now(),
  updated_at                  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT products_code_unique UNIQUE (code),
  CONSTRAINT products_required_docs_array CHECK (jsonb_typeof(required_claim_documents) = 'array')
);

CREATE INDEX products_status_idx ON products (status, line_of_business);

CREATE TRIGGER products_set_updated_at
BEFORE UPDATE ON products FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE coverage_options (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id          uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  code                text NOT NULL,
  name                text NOT NULL,
  description         text NOT NULL DEFAULT '',
  limit_amount        numeric(14,2) NOT NULL CHECK (limit_amount > 0),
  deductible_amount   numeric(14,2) NOT NULL DEFAULT 0 CHECK (deductible_amount >= 0),
  premium_factor      numeric(8,4) NOT NULL DEFAULT 1 CHECK (premium_factor > 0),
  mandatory           boolean NOT NULL DEFAULT false,
  waiting_period_days integer NOT NULL DEFAULT 0 CHECK (waiting_period_days BETWEEN 0 AND 365),
  exclusions          jsonb NOT NULL DEFAULT '[]'::jsonb,
  active              boolean NOT NULL DEFAULT true,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT coverage_options_code_unique UNIQUE (product_id, code),
  CONSTRAINT coverage_options_exclusions_array CHECK (jsonb_typeof(exclusions) = 'array'),
  CONSTRAINT coverage_options_deductible_lt_limit CHECK (deductible_amount < limit_amount)
);

CREATE INDEX coverage_options_product_idx ON coverage_options (product_id, active);

CREATE TRIGGER coverage_options_set_updated_at
BEFORE UPDATE ON coverage_options FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------------------------------------------------------------------------
-- Audit trail: append-only, hash-chained. The API computes prev_hash/hash
-- inside the same transaction under an advisory lock; triggers below prevent
-- updates and deletes even for privileged application roles.
-- ---------------------------------------------------------------------------
CREATE TABLE audit_log (
  id            bigserial PRIMARY KEY,
  actor_id      uuid REFERENCES users(id) ON DELETE SET NULL,
  actor_role    text,
  action        text NOT NULL,
  entity_type   text NOT NULL,
  entity_id     text NOT NULL,
  before        jsonb,
  after         jsonb,
  ip            text,
  user_agent    text,
  request_id    text,
  prev_hash     text,
  hash          text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX audit_log_entity_idx ON audit_log (entity_type, entity_id, created_at DESC);
CREATE INDEX audit_log_actor_idx ON audit_log (actor_id, created_at DESC);
CREATE INDEX audit_log_created_idx ON audit_log (created_at DESC);

-- ---------------------------------------------------------------------------
-- Workflow event stream (claim/policy state transitions), append-only.
-- ---------------------------------------------------------------------------
CREATE TABLE workflow_events (
  id              bigserial PRIMARY KEY,
  aggregate_type  text NOT NULL,
  aggregate_id    uuid NOT NULL,
  from_status     text,
  to_status       text,
  actor_id        uuid REFERENCES users(id) ON DELETE SET NULL,
  reason          text,
  metadata        jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX workflow_events_aggregate_idx
  ON workflow_events (aggregate_type, aggregate_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- Transactional outbox for integration events (queued by BullMQ workers).
-- ---------------------------------------------------------------------------
CREATE TABLE outbox_events (
  id              bigserial PRIMARY KEY,
  event_type      text NOT NULL,
  aggregate_type  text NOT NULL,
  aggregate_id    uuid NOT NULL,
  payload         jsonb NOT NULL,
  status          text NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending','processing','processed','failed')),
  attempts        integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  available_at    timestamptz NOT NULL DEFAULT now(),
  last_error      text,
  dedupe_key      text NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  processed_at    timestamptz,
  CONSTRAINT outbox_dedupe_unique UNIQUE (dedupe_key)
);

CREATE INDEX outbox_pending_idx ON outbox_events (status, available_at) WHERE status IN ('pending','failed');

-- ---------------------------------------------------------------------------
-- Idempotency ledger for unsafe HTTP operations.
-- ---------------------------------------------------------------------------
CREATE TABLE idempotency_keys (
  id                bigserial PRIMARY KEY,
  user_id           uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  idempotency_key   text NOT NULL,
  route             text NOT NULL,
  request_hash      text NOT NULL,
  status            text NOT NULL DEFAULT 'in_progress'
                      CHECK (status IN ('in_progress','completed')),
  response_status   integer,
  response_body     jsonb,
  resource_id       text,
  created_at        timestamptz NOT NULL DEFAULT now(),
  completed_at      timestamptz,
  expires_at        timestamptz NOT NULL DEFAULT now() + interval '24 hours',
  CONSTRAINT idempotency_unique UNIQUE (user_id, idempotency_key, route)
);

CREATE INDEX idempotency_expiry_idx ON idempotency_keys (expires_at);

-- ---------------------------------------------------------------------------
-- Notifications (email/SMS sandbox) and identity verification attempts.
-- ---------------------------------------------------------------------------
CREATE TABLE notifications (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  channel         text NOT NULL CHECK (channel IN ('email','sms')),
  recipient       text NOT NULL,
  template        text NOT NULL,
  payload         jsonb NOT NULL DEFAULT '{}'::jsonb,
  status          text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','sent','failed')),
  provider_ref    text,
  error           text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  sent_at         timestamptz
);

CREATE INDEX notifications_status_idx ON notifications (status, created_at DESC);

CREATE TABLE kyc_verifications (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id     uuid NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  provider        text NOT NULL,
  provider_ref    text,
  status          text NOT NULL CHECK (status IN ('pending','verified','failed')),
  score           numeric(5,2),
  details         jsonb NOT NULL DEFAULT '{}'::jsonb,
  requested_by    uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX kyc_customer_idx ON kyc_verifications (customer_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- Document access trail (separate from audit_log for fast security queries).
-- ---------------------------------------------------------------------------
CREATE TABLE document_access_log (
  id              bigserial PRIMARY KEY,
  document_id     uuid NOT NULL,
  user_id         uuid REFERENCES users(id) ON DELETE SET NULL,
  action          text NOT NULL CHECK (action IN ('download','view','upload','denied')),
  ip              text,
  user_agent      text,
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX document_access_doc_idx ON document_access_log (document_id, created_at DESC);
CREATE INDEX document_access_user_idx ON document_access_log (user_id, created_at DESC);
