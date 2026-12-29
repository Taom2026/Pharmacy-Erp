-- Safe additive migration: track mandatory initial System Administrator account setup
-- Preserves all existing organizations, branches, users, system_admins, invoices, and accounting records.

ALTER TABLE system_admins
    ADD COLUMN initial_setup_completed INTEGER NOT NULL DEFAULT 0 CHECK (initial_setup_completed IN (0, 1));

ALTER TABLE system_admins
    ADD COLUMN setup_completed_at TEXT;

-- Existing installations whose administrator already rotated credentials must stay completed.
UPDATE system_admins
SET initial_setup_completed = 1,
    setup_completed_at = COALESCE(setup_completed_at, updated_at)
WHERE must_change_password = 0;

-- Prevent accidental downgrade of the primary System Administrator flag.
CREATE TRIGGER IF NOT EXISTS trg_protect_primary_admin_flag
BEFORE UPDATE OF is_primary ON system_admins
WHEN OLD.is_primary = 1 AND NEW.is_primary = 0
BEGIN
    SELECT RAISE(ABORT, 'Cannot remove primary flag from the primary system administrator');
END;
