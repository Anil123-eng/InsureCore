-- ============================================================================
-- 002_policies.sql — quotes, policies, coverages, endorsements, renewals
-- ============================================================================

CREATE TABLE quotes (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  quote_number        text NOT NULL,
  customer_id         uuid NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  product_id          uuid NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  status              text NOT NULL DEFAULT 'draft'
                        CHECK (status IN ('draft','quoted','accepted','declined','expired')),
  region              text NOT NULL DEFAULT 'regional' CHECK (region IN ('metro','regional','remote')),
  billing_frequency   text NOT NULL DEFAULT 'annual'
                        CHECK (billing_frequency IN ('monthly','quarterly','annual')),
  term_months         integer NOT NULL DEFAULT 12 CHECK (term_months IN (6, 12)),
  risk_details        jsonb NOT NULL DEFAULT '{}'::jsonb,
  requested_coverages jsonb NOT NULL DEFAULT '[]'::jsonb,
  premium_breakdown   jsonb NOT NULL DEFAULT '{}'::jsonb,
  rating_version_id   uuid REFERENCES rating_rule_versions(id) ON DELETE RESTRICT,
  rating_version      text NOT NULL,
  base_premium        numeric(14,2) NOT NULL DEFAULT 0 CHECK (base_premium >= 0),
  taxes               numeric(14,2) NOT NULL DEFAULT 0 CHECK (taxes >= 0),
  fees                numeric(14,2) NOT NULL DEFAULT 0 CHECK (fees >= 0),
  total_premium       numeric(14,2) NOT NULL DEFAULT 0 CHECK (total_premium >= 0),
  valid_until         timestamptz NOT NULL,
  created_by          uuid REFERENCES users(id) ON DELETE SET NULL,
  accepted_at         timestamptz,
  policy_id           uuid,
  declined_reason     text,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  version             integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  CONSTRAINT quotes_number_unique UNIQUE (quote_number),
  CONSTRAINT quotes_coverages_array CHECK (jsonb_typeof(requested_coverages) = 'array'),
  CONSTRAINT quotes_premium_consistency CHECK (total_premium >= base_premium)
);

CREATE INDEX quotes_customer_idx ON quotes (customer_id, created_at DESC);
CREATE INDEX quotes_status_idx ON quotes (status, created_at DESC);
CREATE INDEX quotes_product_idx ON quotes (product_id);

CREATE TRIGGER quotes_set_updated_at
BEFORE UPDATE ON quotes FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE policies (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  policy_number       text NOT NULL,
  customer_id         uuid NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  product_id          uuid NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  quote_id            uuid REFERENCES quotes(id) ON DELETE RESTRICT,
  status              text NOT NULL DEFAULT 'pending'
                        CHECK (status IN ('pending','active','expired','cancelled','lapsed')),
  effective_date      date NOT NULL,
  expiry_date         date NOT NULL,
  premium_amount      numeric(14,2) NOT NULL CHECK (premium_amount >= 0),
  billing_frequency   text NOT NULL CHECK (billing_frequency IN ('monthly','quarterly','annual')),
  rating_version_id   uuid REFERENCES rating_rule_versions(id) ON DELETE RESTRICT,
  rating_version      text NOT NULL,
  issued_by           uuid REFERENCES users(id) ON DELETE SET NULL,
  cancelled_at        timestamptz,
  cancel_reason       text,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  version             integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  CONSTRAINT policies_number_unique UNIQUE (policy_number),
  CONSTRAINT policies_quote_unique UNIQUE (quote_id),
  CONSTRAINT policies_dates_valid CHECK (expiry_date > effective_date),
  CONSTRAINT policies_cancel_consistency
    CHECK ((status <> 'cancelled') OR (cancelled_at IS NOT NULL AND cancel_reason IS NOT NULL))
);

CREATE INDEX policies_customer_idx ON policies (customer_id, created_at DESC);
CREATE INDEX policies_status_expiry_idx ON policies (status, expiry_date);
CREATE INDEX policies_product_idx ON policies (product_id);

CREATE TRIGGER policies_set_updated_at
BEFORE UPDATE ON policies FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Add the reciprocal quote -> policy link now that policies exists.
ALTER TABLE quotes
  ADD CONSTRAINT quotes_policy_fk FOREIGN KEY (policy_id) REFERENCES policies(id) ON DELETE SET NULL;

CREATE TABLE policy_coverages (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  policy_id           uuid NOT NULL REFERENCES policies(id) ON DELETE CASCADE,
  coverage_option_id  uuid NOT NULL REFERENCES coverage_options(id) ON DELETE RESTRICT,
  limit_amount        numeric(14,2) NOT NULL CHECK (limit_amount > 0),
  deductible_amount   numeric(14,2) NOT NULL DEFAULT 0 CHECK (deductible_amount >= 0),
  premium_amount      numeric(14,2) NOT NULL DEFAULT 0 CHECK (premium_amount >= 0),
  created_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT policy_coverages_unique UNIQUE (policy_id, coverage_option_id),
  CONSTRAINT policy_coverages_deductible_lt_limit CHECK (deductible_amount < limit_amount)
);

CREATE INDEX policy_coverages_policy_idx ON policy_coverages (policy_id);
CREATE INDEX policy_coverages_option_idx ON policy_coverages (coverage_option_id);

CREATE TABLE insured_parties (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  policy_id           uuid NOT NULL REFERENCES policies(id) ON DELETE CASCADE,
  full_name           text NOT NULL CHECK (length(full_name) BETWEEN 2 AND 120),
  date_of_birth       date NOT NULL,
  relationship        text NOT NULL DEFAULT 'self',
  national_id_last4   text,
  created_at          timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX insured_parties_policy_idx ON insured_parties (policy_id);

CREATE TABLE endorsements (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  endorsement_number  text NOT NULL,
  policy_id           uuid NOT NULL REFERENCES policies(id) ON DELETE CASCADE,
  type                text NOT NULL CHECK (type IN
                        ('add_coverage','remove_coverage','change_limit','change_deductible','change_address','other')),
  status              text NOT NULL DEFAULT 'submitted'
                        CHECK (status IN ('draft','submitted','approved','rejected')),
  effective_date      date NOT NULL,
  changes             jsonb NOT NULL DEFAULT '{}'::jsonb,
  premium_delta       numeric(14,2) NOT NULL DEFAULT 0,
  reason              text NOT NULL,
  requested_by        uuid REFERENCES users(id) ON DELETE SET NULL,
  reviewed_by         uuid REFERENCES users(id) ON DELETE SET NULL,
  review_notes        text,
  reviewed_at         timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT endorsements_number_unique UNIQUE (endorsement_number)
);

CREATE INDEX endorsements_policy_idx ON endorsements (policy_id, created_at DESC);
CREATE INDEX endorsements_status_idx ON endorsements (status, created_at DESC);

CREATE TRIGGER endorsements_set_updated_at
BEFORE UPDATE ON endorsements FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE renewals (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  renewal_number      text NOT NULL,
  policy_id           uuid NOT NULL REFERENCES policies(id) ON DELETE CASCADE,
  current_expiry      date NOT NULL,
  new_effective       date NOT NULL,
  new_expiry          date NOT NULL,
  premium_amount      numeric(14,2) NOT NULL CHECK (premium_amount >= 0),
  status              text NOT NULL DEFAULT 'quoted'
                        CHECK (status IN ('pending','quoted','accepted','declined','completed')),
  quote_snapshot      jsonb NOT NULL DEFAULT '{}'::jsonb,
  notes               text,
  created_by          uuid REFERENCES users(id) ON DELETE SET NULL,
  accepted_at         timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT renewals_number_unique UNIQUE (renewal_number),
  CONSTRAINT renewals_dates_valid CHECK (new_expiry > new_effective)
);

CREATE INDEX renewals_policy_idx ON renewals (policy_id, created_at DESC);

CREATE TRIGGER renewals_set_updated_at
BEFORE UPDATE ON renewals FOR EACH ROW EXECUTE FUNCTION set_updated_at();
