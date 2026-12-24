-- Pharmacy Chain ERP — Migration 0001: Initial Core Schema (SQLite WAL)
-- All monetary amounts stored as signed INTEGER minor units (piasters) paired with currency_code.
-- Never modify this file after release; add numbered migrations (0002_*.sql, ...).

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    checksum_sha256 TEXT NOT NULL,
    applied_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS organizations (
    id TEXT PRIMARY KEY,
    name_ar TEXT NOT NULL,
    name_en TEXT NOT NULL,
    default_currency TEXT NOT NULL DEFAULT 'SDG',
    license_tier TEXT NOT NULL CHECK (license_tier IN ('monthly', 'annual', 'lifetime')),
    max_branches INTEGER NOT NULL CHECK (max_branches > 0),
    max_users INTEGER NOT NULL CHECK (max_users > 0),
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS branches (
    id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL REFERENCES organizations(id),
    code TEXT NOT NULL,
    name_ar TEXT NOT NULL,
    name_en TEXT NOT NULL,
    city TEXT NOT NULL,
    branch_db_id TEXT NOT NULL UNIQUE,
    timezone TEXT NOT NULL DEFAULT 'Africa/Khartoum',
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    UNIQUE (organization_id, code)
);

CREATE TABLE IF NOT EXISTS roles (
    id TEXT PRIMARY KEY,
    label_ar TEXT NOT NULL,
    label_en TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL REFERENCES organizations(id),
    branch_id TEXT NOT NULL REFERENCES branches(id),
    username TEXT NOT NULL,
    full_name TEXT NOT NULL,
    role_id TEXT NOT NULL REFERENCES roles(id),
    password_hash TEXT NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    UNIQUE (organization_id, username)
);

CREATE TABLE IF NOT EXISTS devices (
    id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL REFERENCES organizations(id),
    branch_id TEXT NOT NULL REFERENCES branches(id),
    device_name TEXT NOT NULL,
    fingerprint_hash TEXT NOT NULL UNIQUE,
    revoked_at TEXT,
    last_seen_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS categories (
    id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL REFERENCES organizations(id),
    parent_id TEXT REFERENCES categories(id),
    name_ar TEXT NOT NULL,
    name_en TEXT NOT NULL,
    deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS units (
    id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL REFERENCES organizations(id),
    name_ar TEXT NOT NULL,
    name_en TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS products (
    id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL REFERENCES organizations(id),
    category_id TEXT REFERENCES categories(id),
    base_unit_id TEXT REFERENCES units(id),
    sku TEXT NOT NULL,
    trade_name_ar TEXT NOT NULL,
    trade_name_en TEXT NOT NULL,
    generic_name TEXT NOT NULL,
    barcode TEXT NOT NULL,
    sale_price_minor INTEGER NOT NULL CHECK (sale_price_minor >= 0),
    cost_price_minor INTEGER NOT NULL CHECK (cost_price_minor >= 0),
    reorder_level INTEGER NOT NULL DEFAULT 10,
    requires_rx INTEGER NOT NULL DEFAULT 0,
    version INTEGER NOT NULL DEFAULT 1,
    deleted_at TEXT,
    UNIQUE (organization_id, barcode)
);

CREATE TABLE IF NOT EXISTS warehouses (
    id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL REFERENCES organizations(id),
    branch_id TEXT NOT NULL REFERENCES branches(id),
    name_ar TEXT NOT NULL,
    name_en TEXT NOT NULL,
    is_cold_chain INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS inventory_batches (
    id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL REFERENCES organizations(id),
    branch_id TEXT NOT NULL REFERENCES branches(id),
    warehouse_id TEXT NOT NULL REFERENCES warehouses(id),
    product_id TEXT NOT NULL REFERENCES products(id),
    lot_number TEXT NOT NULL,
    expiry_date TEXT NOT NULL,
    qty_base INTEGER NOT NULL CHECK (qty_base >= 0),
    unit_cost_minor INTEGER NOT NULL CHECK (unit_cost_minor >= 0),
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS stock_movements (
    id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL REFERENCES organizations(id),
    branch_id TEXT NOT NULL REFERENCES branches(id),
    batch_id TEXT NOT NULL REFERENCES inventory_batches(id),
    product_id TEXT NOT NULL REFERENCES products(id),
    movement_type TEXT NOT NULL CHECK (movement_type IN ('opening', 'purchase', 'sale', 'return_in', 'return_out', 'transfer_in', 'transfer_out', 'adjustment')),
    qty_delta_base INTEGER NOT NULL,
    ref_doc_id TEXT NOT NULL,
    note TEXT,
    created_by TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS suppliers (
    id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL REFERENCES organizations(id),
    name TEXT NOT NULL,
    phone TEXT,
    credit_days INTEGER NOT NULL DEFAULT 0,
    balance_minor INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS customers (
    id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL REFERENCES organizations(id),
    full_name TEXT NOT NULL,
    phone TEXT,
    insurance_provider TEXT,
    credit_limit_minor INTEGER NOT NULL DEFAULT 0,
    balance_minor INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS accounts (
    id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL REFERENCES organizations(id),
    code TEXT NOT NULL,
    name_ar TEXT NOT NULL,
    name_en TEXT NOT NULL,
    account_type TEXT NOT NULL CHECK (account_type IN ('asset', 'liability', 'equity', 'revenue', 'expense')),
    UNIQUE (organization_id, code)
);

CREATE TABLE IF NOT EXISTS journal_entries (
    id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL REFERENCES organizations(id),
    branch_id TEXT NOT NULL REFERENCES branches(id),
    entry_no TEXT NOT NULL UNIQUE,
    entry_date TEXT NOT NULL,
    description TEXT NOT NULL,
    source_type TEXT NOT NULL,
    source_id TEXT,
    status TEXT NOT NULL DEFAULT 'posted' CHECK (status IN ('posted', 'reversed')),
    reversed_by_id TEXT REFERENCES journal_entries(id),
    created_by TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS journal_lines (
    id TEXT PRIMARY KEY,
    entry_id TEXT NOT NULL REFERENCES journal_entries(id),
    account_id TEXT NOT NULL REFERENCES accounts(id),
    currency_code TEXT NOT NULL DEFAULT 'SDG',
    debit_minor INTEGER NOT NULL DEFAULT 0 CHECK (debit_minor >= 0),
    credit_minor INTEGER NOT NULL DEFAULT 0 CHECK (credit_minor >= 0),
    CHECK ((debit_minor > 0 AND credit_minor = 0) OR (credit_minor > 0 AND debit_minor = 0))
);

CREATE TABLE IF NOT EXISTS cashboxes (
    id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL REFERENCES organizations(id),
    branch_id TEXT NOT NULL REFERENCES branches(id),
    name_ar TEXT NOT NULL,
    name_en TEXT NOT NULL,
    currency_code TEXT NOT NULL DEFAULT 'SDG',
    gl_account_id TEXT NOT NULL REFERENCES accounts(id)
);

CREATE TABLE IF NOT EXISTS bank_accounts (
    id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL REFERENCES organizations(id),
    bank_name TEXT NOT NULL,
    account_number TEXT NOT NULL,
    currency_code TEXT NOT NULL DEFAULT 'SDG',
    gl_account_id TEXT NOT NULL REFERENCES accounts(id)
);

CREATE TABLE IF NOT EXISTS sales_invoices (
    id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL REFERENCES organizations(id),
    branch_id TEXT NOT NULL REFERENCES branches(id),
    receipt_no TEXT NOT NULL UNIQUE,
    customer_id TEXT REFERENCES customers(id),
    payment_method TEXT NOT NULL CHECK (payment_method IN ('cash', 'bank', 'credit')),
    currency_code TEXT NOT NULL DEFAULT 'SDG',
    total_minor INTEGER NOT NULL CHECK (total_minor >= 0),
    journal_entry_id TEXT REFERENCES journal_entries(id),
    created_by TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sales_lines (
    id TEXT PRIMARY KEY,
    invoice_id TEXT NOT NULL REFERENCES sales_invoices(id),
    product_id TEXT NOT NULL REFERENCES products(id),
    batch_id TEXT NOT NULL REFERENCES inventory_batches(id),
    qty_base INTEGER NOT NULL CHECK (qty_base > 0),
    unit_price_minor INTEGER NOT NULL CHECK (unit_price_minor >= 0),
    line_total_minor INTEGER NOT NULL CHECK (line_total_minor >= 0)
);

CREATE TABLE IF NOT EXISTS audit_logs (
    id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL,
    branch_id TEXT NOT NULL,
    actor_user_id TEXT NOT NULL,
    action TEXT NOT NULL,
    resource_type TEXT NOT NULL,
    resource_id TEXT NOT NULL,
    summary TEXT NOT NULL,
    prev_entry_hash TEXT NOT NULL,
    entry_hash TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TRIGGER IF NOT EXISTS trg_audit_no_update
BEFORE UPDATE ON audit_logs
BEGIN
    SELECT RAISE(ABORT, 'audit_logs is immutable');
END;

CREATE TRIGGER IF NOT EXISTS trg_audit_no_delete
BEFORE DELETE ON audit_logs
BEGIN
    SELECT RAISE(ABORT, 'audit_logs is immutable');
END;

CREATE TABLE IF NOT EXISTS sync_outbox (
    event_id TEXT PRIMARY KEY,
    idempotency_key TEXT NOT NULL UNIQUE,
    organization_id TEXT NOT NULL,
    branch_id TEXT NOT NULL,
    event_type TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'inflight', 'synced', 'retry_wait', 'conflict')),
    attempts INTEGER NOT NULL DEFAULT 0,
    last_error TEXT,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_products_org_name ON products (organization_id, trade_name_ar);
CREATE INDEX IF NOT EXISTS idx_batches_expiry_fefo ON inventory_batches (branch_id, product_id, expiry_date);
CREATE INDEX IF NOT EXISTS idx_movements_batch_date ON stock_movements (batch_id, created_at);
CREATE INDEX IF NOT EXISTS idx_journal_lines_entry ON journal_lines (entry_id);
CREATE INDEX IF NOT EXISTS idx_journal_lines_account ON journal_lines (account_id);
CREATE INDEX IF NOT EXISTS idx_audit_created_at ON audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_outbox_status ON sync_outbox (status, created_at);
