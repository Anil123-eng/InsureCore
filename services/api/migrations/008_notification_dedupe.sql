-- ============================================================================
-- 008_notification_dedupe.sql — idempotent outbox delivery
-- ============================================================================

ALTER TABLE notifications ADD COLUMN dedupe_key text;

CREATE UNIQUE INDEX notifications_dedupe_unique
  ON notifications (dedupe_key) WHERE dedupe_key IS NOT NULL;
