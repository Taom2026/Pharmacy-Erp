-- Migration 0007: Enhanced bank/payment app metadata and audit/reporting indexes.
-- Strictly additive & backward-compatible: preserves all existing bank accounts,
-- invoices, payments, purchases, and accounting journal records.

ALTER TABLE bank_accounts ADD COLUMN account_holder_name TEXT;
ALTER TABLE bank_accounts ADD COLUMN payment_app_type TEXT NOT NULL DEFAULT 'bank'
    CHECK (payment_app_type IN ('bank', 'bankak', 'ocash', 'custom'));
ALTER TABLE bank_accounts ADD COLUMN description TEXT;
ALTER TABLE bank_accounts ADD COLUMN updated_at TEXT;
ALTER TABLE bank_accounts ADD COLUMN updated_by TEXT;

-- Reporting & period audit query indexes (safe IF NOT EXISTS)
CREATE INDEX IF NOT EXISTS idx_audit_logs_resource
    ON audit_logs (organization_id, resource_type, resource_id, created_at DESC);
