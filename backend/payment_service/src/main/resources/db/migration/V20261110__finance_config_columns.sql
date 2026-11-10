-- Columns the finance screens already collected but had nowhere to store (values were silently
-- dropped). Idempotent: ddl-auto=update may have created them first.
ALTER TABLE refunds    ADD COLUMN IF NOT EXISTS rejection_reason TEXT;

ALTER TABLE discounts  ADD COLUMN IF NOT EXISTS max_amount    NUMERIC(12,2);
ALTER TABLE discounts  ADD COLUMN IF NOT EXISTS applicable_to VARCHAR(50);
ALTER TABLE discounts  ADD COLUMN IF NOT EXISTS auto_apply    BOOLEAN DEFAULT FALSE;
ALTER TABLE discounts  ADD COLUMN IF NOT EXISTS stackable     BOOLEAN DEFAULT FALSE;

ALTER TABLE fee_rules  ADD COLUMN IF NOT EXISTS priority      INTEGER DEFAULT 1;
ALTER TABLE fee_rules  ADD COLUMN IF NOT EXISTS applicable_to VARCHAR(50);
