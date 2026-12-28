-- Migration 0005: Bank payment references, mixed/multi-bank invoice_payments ledger,
-- bank active flag, and removal of mandatory prescription_no requirement.
-- Strictly additive & non-destructive: all historical invoices and prescription values are preserved.

ALTER TABLE bank_accounts ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1));

CREATE TABLE IF NOT EXISTS invoice_payments (
    id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL,
    branch_id TEXT NOT NULL,
    invoice_id TEXT NOT NULL,
    payment_method TEXT NOT NULL CHECK (payment_method IN ('cash', 'bank', 'credit')),
    bank_id TEXT NULL,
    bank_name_snapshot TEXT NULL,
    amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
    currency TEXT NOT NULL DEFAULT 'SDG',
    reference_no TEXT NULL,
    payment_date TEXT NOT NULL,
    created_by TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'posted' CHECK (status IN ('posted', 'reversed', 'cancelled')),
    created_at TEXT NOT NULL,
    FOREIGN KEY (bank_id) REFERENCES bank_accounts(id) ON DELETE RESTRICT,
    CHECK (payment_method != 'bank' OR bank_id IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_invoice_payments_invoice
    ON invoice_payments (organization_id, invoice_id);
CREATE INDEX IF NOT EXISTS idx_invoice_payments_bank
    ON invoice_payments (organization_id, bank_id, payment_date);

-- Add nullable bank FK to institutional medical claim payments for bank-level traceability.
ALTER TABLE medical_claim_payments ADD COLUMN bank_id TEXT NULL REFERENCES bank_accounts(id) ON DELETE RESTRICT;

-- Disable mandatory prescription number requirement for all existing medical institutions
-- while preserving historical prescription_no values on finalized invoices and claims.
UPDATE medical_institutions SET requires_prescription_no = 0 WHERE requires_prescription_no != 0;
