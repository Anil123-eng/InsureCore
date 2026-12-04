-- ============================================================================
-- 003_claims.sql — claims, evidence, assessment, appeals, settlement, payments
-- ============================================================================

CREATE TABLE claims (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  claim_number        text NOT NULL,
  policy_id           uuid NOT NULL REFERENCES policies(id) ON DELETE RESTRICT,
  customer_id         uuid NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  status              text NOT NULL DEFAULT 'submitted' CHECK (status IN
                        ('submitted','completeness_check','under_review','info_requested',
                         'approved','partially_approved','rejected','appealing','settled',
                         'closed','withdrawn')),
  claim_type          text NOT NULL CHECK (claim_type IN
                        ('accident','theft','fire','flood','medical','travel_delay',
                         'baggage_loss','water_damage','other')),
  incident_date       date NOT NULL,
  reported_date       date NOT NULL DEFAULT CURRENT_DATE,
  description         text NOT NULL CHECK (length(description) BETWEEN 20 AND 5000),
  claim_amount        numeric(14,2) NOT NULL CHECK (claim_amount > 0),
  reserve_amount      numeric(14,2) NOT NULL DEFAULT 0 CHECK (reserve_amount >= 0),
  approved_amount     numeric(14,2) NOT NULL DEFAULT 0 CHECK (approved_amount >= 0),
  deductible_applied  numeric(14,2) NOT NULL DEFAULT 0 CHECK (deductible_applied >= 0),
  assigned_to         uuid REFERENCES users(id) ON DELETE SET NULL,
  decision_summary    text,
  decided_by          uuid REFERENCES users(id) ON DELETE SET NULL,
  decided_at          timestamptz,
  settled_at          timestamptz,
  decision_round      integer NOT NULL DEFAULT 0 CHECK (decision_round >= 0),
  version             integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  idempotency_key     text,
  created_by          uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT claims_number_unique UNIQUE (claim_number),
  CONSTRAINT claims_idempotency_unique UNIQUE (idempotency_key),
  CONSTRAINT claims_dates_valid CHECK (incident_date <= reported_date),
  CONSTRAINT claims_decision_consistency CHECK (
    (status NOT IN ('approved','partially_approved','rejected','settled')) OR
    (decided_at IS NOT NULL AND decided_by IS NOT NULL)
  )
);

CREATE INDEX claims_policy_idx ON claims (policy_id, created_at DESC);
CREATE INDEX claims_customer_idx ON claims (customer_id, created_at DESC);
CREATE INDEX claims_status_idx ON claims (status, created_at DESC);
CREATE INDEX claims_assignee_idx ON claims (assigned_to, status);
CREATE INDEX claims_incident_idx ON claims (policy_id, incident_date);

CREATE TRIGGER claims_set_updated_at
BEFORE UPDATE ON claims FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE claim_coverages (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  claim_id            uuid NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
  policy_coverage_id  uuid NOT NULL REFERENCES policy_coverages(id) ON DELETE RESTRICT,
  claimed_amount      numeric(14,2) NOT NULL CHECK (claimed_amount > 0),
  approved_amount     numeric(14,2) NOT NULL DEFAULT 0 CHECK (approved_amount >= 0),
  created_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT claim_coverages_unique UNIQUE (claim_id, policy_coverage_id)
);

CREATE INDEX claim_coverages_claim_idx ON claim_coverages (claim_id);

CREATE TABLE documents (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  claim_id            uuid REFERENCES claims(id) ON DELETE CASCADE,
  policy_id           uuid REFERENCES policies(id) ON DELETE CASCADE,
  uploaded_by         uuid REFERENCES users(id) ON DELETE SET NULL,
  document_type       text NOT NULL CHECK (document_type IN
                        ('proof_of_loss','identity','police_report','medical_report',
                         'invoice','photo','policy_document','other')),
  file_name           text NOT NULL CHECK (length(file_name) BETWEEN 1 AND 255),
  mime_type           text NOT NULL,
  size_bytes          bigint NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 10485760),
  storage_key         text NOT NULL,
  sha256              text NOT NULL CHECK (length(sha256) = 64),
  status              text NOT NULL DEFAULT 'scanning'
                        CHECK (status IN ('scanning','clean','quarantined','rejected')),
  scan_result         jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT documents_storage_unique UNIQUE (storage_key),
  CONSTRAINT documents_parent_present CHECK (claim_id IS NOT NULL OR policy_id IS NOT NULL)
);

CREATE INDEX documents_claim_idx ON documents (claim_id, created_at DESC);
CREATE INDEX documents_policy_idx ON documents (policy_id, created_at DESC);
CREATE INDEX documents_hash_idx ON documents (sha256);

CREATE TABLE claim_assessments (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  claim_id            uuid NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
  assessor_id         uuid REFERENCES users(id) ON DELETE SET NULL,
  findings            text NOT NULL CHECK (length(findings) BETWEEN 10 AND 5000),
  coverage_applicable boolean NOT NULL,
  exclusions_applied  jsonb NOT NULL DEFAULT '[]'::jsonb,
  recommended_amount  numeric(14,2) NOT NULL DEFAULT 0 CHECK (recommended_amount >= 0),
  eligibility         jsonb NOT NULL DEFAULT '{}'::jsonb,
  notes               text,
  status              text NOT NULL DEFAULT 'final' CHECK (status IN ('draft','final')),
  created_at          timestamptz NOT NULL DEFAULT now(),
  finalized_at        timestamptz
);

CREATE INDEX claim_assessments_claim_idx ON claim_assessments (claim_id, created_at DESC);
CREATE INDEX claim_assessments_assessor_idx ON claim_assessments (assessor_id, created_at DESC);

-- Immutable decision history. (claim_id, round) uniqueness is the database
-- backstop that makes a second approval of the same round impossible even if
-- two API instances race.
CREATE TABLE claim_decisions (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  claim_id            uuid NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
  round               integer NOT NULL CHECK (round >= 1),
  decision            text NOT NULL CHECK (decision IN ('approve','partial_approve','reject','request_info')),
  approved_amount     numeric(14,2) NOT NULL DEFAULT 0 CHECK (approved_amount >= 0),
  reason              text NOT NULL CHECK (length(reason) BETWEEN 5 AND 2000),
  assessment_id       uuid REFERENCES claim_assessments(id) ON DELETE SET NULL,
  decided_by          uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT claim_decisions_round_unique UNIQUE (claim_id, round),
  CONSTRAINT claim_decisions_amount_valid CHECK (
    (decision IN ('approve','partial_approve') AND approved_amount > 0) OR
    (decision IN ('reject','request_info') AND approved_amount = 0)
  )
);

CREATE INDEX claim_decisions_claim_idx ON claim_decisions (claim_id, created_at DESC);
CREATE INDEX claim_decisions_officer_idx ON claim_decisions (decided_by, created_at DESC);

CREATE TABLE appeals (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  appeal_number       text NOT NULL,
  claim_id            uuid NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
  reason              text NOT NULL CHECK (length(reason) BETWEEN 20 AND 2000),
  status              text NOT NULL DEFAULT 'open'
                        CHECK (status IN ('open','under_review','upheld','overturned','rejected')),
  submitted_by        uuid REFERENCES users(id) ON DELETE SET NULL,
  reviewed_by         uuid REFERENCES users(id) ON DELETE SET NULL,
  decision_notes      text,
  decided_at          timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT appeals_number_unique UNIQUE (appeal_number)
);

CREATE UNIQUE INDEX appeals_one_open_idx ON appeals (claim_id) WHERE status IN ('open','under_review');
CREATE INDEX appeals_claim_idx ON appeals (claim_id, created_at DESC);

CREATE TRIGGER appeals_set_updated_at
BEFORE UPDATE ON appeals FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE settlements (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  settlement_number   text NOT NULL,
  claim_id            uuid NOT NULL REFERENCES claims(id) ON DELETE RESTRICT,
  amount              numeric(14,2) NOT NULL CHECK (amount > 0),
  status              text NOT NULL DEFAULT 'pending'
                        CHECK (status IN ('pending','processing','paid','failed','reversed')),
  approved_by         uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  executed_by         uuid REFERENCES users(id) ON DELETE RESTRICT,
  payment_reference   text,
  idempotency_key     text NOT NULL,
  notes               text,
  failure_reason      text,
  version             integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT settlements_number_unique UNIQUE (settlement_number),
  CONSTRAINT settlements_idempotency_unique UNIQUE (idempotency_key)
);

-- One live settlement per claim. A reversed settlement releases the slot, but
-- a second `paid` settlement for the same claim is physically impossible.
CREATE UNIQUE INDEX settlements_one_active_per_claim
  ON settlements (claim_id) WHERE status IN ('pending','processing','paid');

CREATE INDEX settlements_status_idx ON settlements (status, created_at DESC);
CREATE INDEX settlements_claim_idx ON settlements (claim_id);

CREATE TRIGGER settlements_set_updated_at
BEFORE UPDATE ON settlements FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE payments (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  settlement_id       uuid NOT NULL REFERENCES settlements(id) ON DELETE RESTRICT,
  provider            text NOT NULL,
  provider_reference  text NOT NULL,
  amount              numeric(14,2) NOT NULL CHECK (amount > 0),
  status              text NOT NULL DEFAULT 'initiated'
                        CHECK (status IN ('initiated','success','failed','reversed')),
  idempotency_key     text NOT NULL,
  request_hash        text NOT NULL,
  response             jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT payments_provider_ref_unique UNIQUE (provider, provider_reference),
  CONSTRAINT payments_idempotency_unique UNIQUE (idempotency_key)
);

CREATE INDEX payments_settlement_idx ON payments (settlement_id, created_at DESC);

CREATE TRIGGER payments_set_updated_at
BEFORE UPDATE ON payments FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Provider webhook events are stored before being applied; the unique event id
-- makes webhook replays harmless.
CREATE TABLE payment_events (
  id                  bigserial PRIMARY KEY,
  provider            text NOT NULL,
  provider_event_id   text NOT NULL,
  event_type          text NOT NULL,
  payload             jsonb NOT NULL,
  processed_at        timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT payment_events_unique UNIQUE (provider, provider_event_id)
);
