-- Cloud PostgreSQL Migration 0004: Invoice Payments, Active Banks & Optional Prescription No.
-- Strictly additive & preserves all historical invoices, financial entries, and audit history.

ALTER TABLE bank_accounts
    ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;

CREATE TABLE IF NOT EXISTS invoice_payments (
    id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL,
    branch_id TEXT NOT NULL,
    invoice_id TEXT NOT NULL,
    payment_method TEXT NOT NULL CHECK (payment_method IN ('cash', 'bank', 'credit')),
    bank_id TEXT NULL REFERENCES bank_accounts(id) ON DELETE RESTRICT,
    bank_name_snapshot TEXT NULL,
    amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
    currency TEXT NOT NULL DEFAULT 'SDG',
    reference_no TEXT NULL,
    payment_date TEXT NOT NULL,
    created_by TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'posted' CHECK (status IN ('posted', 'reversed', 'cancelled')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (payment_method <> 'bank' OR bank_id IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_invoice_payments_invoice
    ON invoice_payments (organization_id, invoice_id);
CREATE INDEX IF NOT EXISTS idx_invoice_payments_bank
    ON invoice_payments (organization_id, bank_id, payment_date);

ALTER TABLE medical_claim_payments
    ADD COLUMN IF NOT EXISTS bank_id TEXT NULL REFERENCES bank_accounts(id) ON DELETE RESTRICT;

-- Disable mandatory prescription number requirement while retaining historical values.
UPDATE medical_institutions
    SET requires_prescription_no = FALSE
    WHERE requires_prescription_no = TRUE;
