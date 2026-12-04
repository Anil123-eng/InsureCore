-- ============================================================================
-- 005_indexes.sql — operational indexes for the query patterns used by the API
-- ============================================================================

-- Customer search (staff) and policyholder dashboards.
CREATE INDEX users_role_status_idx ON users (role, status);
CREATE INDEX customers_created_idx ON customers (created_at DESC);

-- Quote pipelines by assigned creator.
CREATE INDEX quotes_creator_idx ON quotes (created_by, created_at DESC);
CREATE INDEX quotes_validity_idx ON quotes (status, valid_until);

-- Policy renewal / expiry scans.
CREATE INDEX policies_expiry_active_idx ON policies (expiry_date) WHERE status = 'active';

-- Claim queues: officer worklist and finance settlement queue.
CREATE INDEX claims_open_queue_idx
  ON claims (status, created_at)
  WHERE status IN ('submitted','completeness_check','under_review','info_requested','appealing');
CREATE INDEX claims_decided_idx ON claims (decided_at DESC) WHERE decided_at IS NOT NULL;
CREATE INDEX settlements_finance_queue_idx
  ON settlements (status, created_at)
  WHERE status IN ('pending','processing','failed');

-- Audit dashboards filter by action/date.
CREATE INDEX audit_log_action_idx ON audit_log (action, created_at DESC);

-- Outbox worker recovery scans.
CREATE INDEX outbox_recovery_idx ON outbox_events (status, available_at) WHERE status = 'failed';

-- Document verify: find duplicate evidence quickly.
CREATE INDEX documents_status_idx ON documents (status, created_at DESC);

-- External integrations: recent KYC attempts.
CREATE INDEX kyc_status_idx ON kyc_verifications (status, created_at DESC);
