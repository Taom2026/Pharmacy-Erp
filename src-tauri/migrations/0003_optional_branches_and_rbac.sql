-- TOM Pharmacy ERP — Migration 0003: Optional Multi-Branch Mode, Separate System Admin & Granular RBAC
-- Strictly additive & backward-compatible. Never drops tables or deletes existing business records.
-- Existing branch_id foreign keys on sales, inventory, journals, and cashboxes remain intact.
--
-- Rollback / Recovery notes:
-- Before applying in production, snapshot branch_erp.db via db_backup_snapshot.
-- Because this migration is additive, older code can still read all v0.2 tables safely.

PRAGMA foreign_keys = ON;

-- 1. System feature toggles (Single Pharmacy Mode by default)
CREATE TABLE IF NOT EXISTS system_settings_flags (
    org_id TEXT PRIMARY KEY REFERENCES organizations(id),
    multi_branch_enabled INTEGER NOT NULL DEFAULT 0 CHECK (multi_branch_enabled IN (0, 1)),
    default_location_id TEXT REFERENCES branches(id),
    updated_by TEXT,
    updated_at TEXT NOT NULL
);

-- Initialize existing organizations in Single Pharmacy Mode pointing to their first active branch
INSERT OR IGNORE INTO system_settings_flags (org_id, multi_branch_enabled, default_location_id, updated_by, updated_at)
SELECT
    o.id,
    0,
    (SELECT b.id FROM branches b WHERE b.organization_id = o.id ORDER BY b.is_active DESC, b.created_at ASC LIMIT 1),
    'migration-0003',
    datetime('now')
FROM organizations o;

-- 2. Separate System Administrator accounts (decoupled from ordinary employee records)
CREATE TABLE IF NOT EXISTS system_admins (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    salt_hex TEXT NOT NULL,
    iterations INTEGER NOT NULL DEFAULT 120000 CHECK (iterations >= 50000),
    is_primary INTEGER NOT NULL DEFAULT 0 CHECK (is_primary IN (0, 1)),
    is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    must_change_password INTEGER NOT NULL DEFAULT 1 CHECK (must_change_password IN (0, 1)),
    default_org_id TEXT REFERENCES organizations(id),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    last_login_at TEXT
);

-- Prevent deletion of the primary system administrator account
CREATE TRIGGER IF NOT EXISTS trg_protect_primary_admin_delete
BEFORE DELETE ON system_admins
WHEN OLD.is_primary = 1
BEGIN
    SELECT RAISE(ABORT, 'Cannot delete primary system administrator account');
END;

-- Prevent deactivating the last active system administrator
CREATE TRIGGER IF NOT EXISTS trg_protect_last_active_admin_update
BEFORE UPDATE OF is_active ON system_admins
WHEN OLD.is_active = 1 AND NEW.is_active = 0
     AND (SELECT COUNT(*) FROM system_admins WHERE is_active = 1 AND id <> OLD.id) = 0
BEGIN
    SELECT RAISE(ABORT, 'Cannot deactivate the last active system administrator');
END;

-- 3. Granular RBAC catalog & per-user overrides
CREATE TABLE IF NOT EXISTS permission_definitions (
    id TEXT PRIMARY KEY,
    module_id TEXT NOT NULL,
    label_ar TEXT NOT NULL,
    label_en TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS user_permissions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id),
    permission_id TEXT NOT NULL REFERENCES permission_definitions(id),
    effect TEXT NOT NULL CHECK (effect IN ('allow', 'deny')),
    granted_by TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE (user_id, permission_id)
);

CREATE TABLE IF NOT EXISTS user_profiles_ext (
    user_id TEXT PRIMARY KEY REFERENCES users(id),
    job_title TEXT NOT NULL DEFAULT '',
    assigned_location_id TEXT REFERENCES branches(id),
    must_change_password INTEGER NOT NULL DEFAULT 0 CHECK (must_change_password IN (0, 1)),
    salt_hex TEXT,
    iterations INTEGER,
    last_login_at TEXT,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_user_permissions_user ON user_permissions (user_id);
CREATE INDEX IF NOT EXISTS idx_system_admins_active ON system_admins (is_active);
CREATE INDEX IF NOT EXISTS idx_audit_action_date ON audit_logs (action, created_at DESC);
