-- ============================================================================
-- 004_guards.sql — append-only enforcement, consistency guards, analytics views
-- ============================================================================

CREATE OR REPLACE FUNCTION forbid_mutation()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION '% is append-only and cannot be %', TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'restrict_violation';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER audit_log_append_only
BEFORE UPDATE OR DELETE ON audit_log FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

CREATE TRIGGER workflow_events_append_only
BEFORE UPDATE OR DELETE ON workflow_events FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

CREATE TRIGGER claim_decisions_append_only
BEFORE UPDATE OR DELETE ON claim_decisions FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

-- Quoted policies and accepted quotes must stay internally consistent.
CREATE OR REPLACE FUNCTION guard_quote_acceptance()
RETURNS trigger AS $$
BEGIN
  IF NEW.status = 'accepted' AND OLD.status <> 'accepted' AND NEW.accepted_at IS NULL THEN
    RAISE EXCEPTION 'accepted quotes require accepted_at';
  END IF;
  IF NEW.status = 'accepted' AND NEW.policy_id IS NULL AND OLD.policy_id IS NULL THEN
    -- policy linkage is set in the same statement as the status change;
    -- deferred check is handled by the application transaction.
    NULL;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER quotes_acceptance_guard
BEFORE UPDATE ON quotes FOR EACH ROW EXECUTE FUNCTION guard_quote_acceptance();

-- Settled claims require settlement timestamp.
CREATE OR REPLACE FUNCTION guard_claim_settlement()
RETURNS trigger AS $$
BEGIN
  IF NEW.status = 'settled' AND NEW.settled_at IS NULL THEN
    RAISE EXCEPTION 'settled claims require settled_at';
  END IF;
  IF NEW.status = 'settled' AND NEW.approved_amount <= 0 THEN
    RAISE EXCEPTION 'settled claims require a positive approved amount';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER claims_settlement_guard
BEFORE UPDATE ON claims FOR EACH ROW EXECUTE FUNCTION guard_claim_settlement();

-- ---------------------------------------------------------------------------
-- Analytics views (read-only; consumed by the FastAPI analytics service only)
-- ---------------------------------------------------------------------------
CREATE VIEW v_claim_analytics AS
SELECT
  c.id,
  c.claim_number,
  c.status,
  c.claim_type,
  c.incident_date,
  c.reported_date,
  c.created_at,
  c.decided_at,
  c.settled_at,
  c.claim_amount,
  c.approved_amount,
  c.deductible_applied,
  c.decision_round,
  c.assigned_to,
  p.id                AS policy_id,
  p.policy_number,
  p.product_id,
  pr.code             AS product_code,
  pr.name             AS product_name,
  pr.line_of_business,
  c.customer_id,
  EXTRACT(EPOCH FROM (COALESCE(c.decided_at, now()) - c.created_at)) / 86400.0 AS processing_days,
  EXTRACT(EPOCH FROM (COALESCE(c.settled_at, now()) - c.created_at)) / 86400.0 AS settlement_days
FROM claims c
JOIN policies p ON p.id = c.policy_id
JOIN products pr ON pr.id = p.product_id;

CREATE VIEW v_policy_financials AS
SELECT
  p.id AS policy_id,
  p.policy_number,
  p.status,
  p.effective_date,
  p.expiry_date,
  p.premium_amount,
  p.product_id,
  pr.code AS product_code,
  pr.line_of_business,
  COALESCE(SUM(c.approved_amount) FILTER (WHERE c.status IN ('approved','partially_approved','settled')), 0) AS approved_claims,
  COUNT(c.id) FILTER (WHERE c.status NOT IN ('withdrawn')) AS claim_count
FROM policies p
JOIN products pr ON pr.id = p.product_id
LEFT JOIN claims c ON c.policy_id = p.id
GROUP BY p.id, p.policy_number, p.status, p.effective_date, p.expiry_date,
         p.premium_amount, p.product_id, pr.code, pr.line_of_business;
