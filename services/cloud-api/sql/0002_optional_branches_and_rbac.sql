-- TOM Pharmacy ERP — Cloud PostgreSQL Migration 0002: Optional Multi-Branch Mode, System Admins & Granular RBAC
-- Strictly additive & backward-compatible with 0001_cloud_schema.sql.

CREATE TABLE IF NOT EXISTS organization_feature_flags (
    organization_id UUID PRIMARY KEY REFERENCES organizations(id),
    multi_branch_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    default_location_id UUID REFERENCES branches(id),
    updated_by TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS system_admins (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    username TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    salt_hex TEXT NOT NULL,
    iterations INTEGER NOT NULL DEFAULT 120000 CHECK (iterations >= 50000),
    is_primary BOOLEAN NOT NULL DEFAULT FALSE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    must_change_password BOOLEAN NOT NULL DEFAULT TRUE,
    default_org_id UUID REFERENCES organizations(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_login_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS user_permissions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id),
    user_id UUID NOT NULL,
    permission_key TEXT NOT NULL,
    effect TEXT NOT NULL CHECK (effect IN ('allow', 'deny')),
    granted_by TEXT NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (organization_id, user_id, permission_key)
);

ALTER TABLE organization_feature_flags ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_permissions ENABLE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation_org_features ON organization_feature_flags
    USING (organization_id = current_setting('app.current_org_id', true)::uuid);

CREATE POLICY tenant_isolation_user_permissions ON user_permissions
    USING (organization_id = current_setting('app.current_org_id', true)::uuid);

CREATE INDEX IF NOT EXISTS idx_user_permissions_org_user ON user_permissions (organization_id, user_id);
