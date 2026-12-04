-- ============================================================================
-- 007_rating_product.sql — bind rating-rule versions to a product
-- ============================================================================

ALTER TABLE rating_rule_versions
  ADD COLUMN product_id uuid REFERENCES products(id) ON DELETE CASCADE;

ALTER TABLE rating_rule_versions
  DROP CONSTRAINT rating_rules_version_unique;

ALTER TABLE rating_rule_versions
  ADD CONSTRAINT rating_rules_product_version_unique UNIQUE (product_id, version);

CREATE INDEX rating_rules_product_idx
  ON rating_rule_versions (product_id, status, effective_from DESC);
