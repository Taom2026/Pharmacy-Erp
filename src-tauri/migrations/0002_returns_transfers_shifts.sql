-- Pharmacy Chain ERP — Migration 0002: Returns, Branch Transfers, Cash Shifts, Units & FX Rates
-- Safe additive migration preserving all existing v0.1.0 tables and user data.

CREATE TABLE IF NOT EXISTS sales_returns (
    id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL REFERENCES organizations(id),
    branch_id TEXT NOT NULL REFERENCES branches(id),
    return_no TEXT NOT NULL UNIQUE,
    original_invoice_id TEXT NOT NULL REFERENCES sales_invoices(id),
    refund_total_minor INTEGER NOT NULL CHECK (refund_total_minor >= 0),
    journal_entry_id TEXT REFERENCES journal_entries(id),
    reason TEXT,
    created_by TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS purchase_returns (
    id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL REFERENCES organizations(id),
    branch_id TEXT NOT NULL REFERENCES branches(id),
    return_no TEXT NOT NULL UNIQUE,
    supplier_id TEXT NOT NULL REFERENCES suppliers(id),
    total_minor INTEGER NOT NULL CHECK (total_minor >= 0),
    journal_entry_id TEXT REFERENCES journal_entries(id),
    reason TEXT,
    created_by TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS branch_transfers (
    id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL REFERENCES organizations(id),
    transfer_no TEXT NOT NULL UNIQUE,
    from_branch_id TEXT NOT NULL REFERENCES branches(id),
    to_branch_id TEXT NOT NULL REFERENCES branches(id),
    product_id TEXT NOT NULL REFERENCES products(id),
    lot_number TEXT NOT NULL,
    qty_base INTEGER NOT NULL CHECK (qty_base > 0),
    status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('pending', 'in_transit', 'completed', 'cancelled')),
    created_by TEXT NOT NULL,
    created_at TEXT NOT NULL,
    CHECK (from_branch_id <> to_branch_id)
);

CREATE TABLE IF NOT EXISTS cash_shifts (
    id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL REFERENCES organizations(id),
    branch_id TEXT NOT NULL REFERENCES branches(id),
    cashbox_id TEXT NOT NULL REFERENCES cashboxes(id),
    opened_by TEXT NOT NULL,
    opened_at TEXT NOT NULL,
    closed_by TEXT,
    closed_at TEXT,
    expected_minor INTEGER NOT NULL DEFAULT 0,
    counted_minor INTEGER,
    variance_minor INTEGER,
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed'))
);

CREATE TABLE IF NOT EXISTS product_units (
    id TEXT PRIMARY KEY,
    product_id TEXT NOT NULL REFERENCES products(id),
    unit_id TEXT NOT NULL REFERENCES units(id),
    factor_to_base INTEGER NOT NULL CHECK (factor_to_base > 0),
    UNIQUE (product_id, unit_id)
);

CREATE TABLE IF NOT EXISTS exchange_rates (
    id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL REFERENCES organizations(id),
    currency_code TEXT NOT NULL,
    rate_to_sdg_scaled INTEGER NOT NULL CHECK (rate_to_sdg_scaled > 0),
    effective_at TEXT NOT NULL,
    UNIQUE (organization_id, currency_code, effective_at)
);

CREATE TABLE IF NOT EXISTS sync_conflicts (
    id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL,
    branch_id TEXT NOT NULL,
    event_id TEXT NOT NULL,
    resource_type TEXT NOT NULL,
    resource_id TEXT NOT NULL,
    reason TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_transfers_org_date ON branch_transfers (organization_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_shifts_branch_status ON cash_shifts (branch_id, status);
CREATE INDEX IF NOT EXISTS idx_fx_org_currency ON exchange_rates (organization_id, currency_code);
