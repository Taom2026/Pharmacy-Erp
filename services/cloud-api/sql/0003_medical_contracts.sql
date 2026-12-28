-- Cloud PostgreSQL Migration 0003: Medical Contracts, Institutions & Claims (Strictly Additive + RLS)

CREATE TABLE IF NOT EXISTS medical_institutions (
    id TEXT PRIMARY KEY,
    org_id TEXT NOT NULL,
    code TEXT NOT NULL,
    name_ar TEXT NOT NULL,
    name_en TEXT NOT NULL,
    contract_number TEXT NOT NULL,
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('active', 'inactive', 'expired', 'suspended')) DEFAULT 'active',
    eligible_categories JSONB NOT NULL DEFAULT '[]'::jsonb,
    allow_customer_discounts BOOLEAN NOT NULL DEFAULT FALSE,
    requires_beneficiary_code BOOLEAN NOT NULL DEFAULT TRUE,
    requires_beneficiary_name BOOLEAN NOT NULL DEFAULT TRUE,
    requires_beneficiary_type BOOLEAN NOT NULL DEFAULT FALSE,
    requires_relationship BOOLEAN NOT NULL DEFAULT FALSE,
    requires_prescription_no BOOLEAN NOT NULL DEFAULT FALSE,
    claims_cycle_days INTEGER NOT NULL DEFAULT 30 CHECK (claims_cycle_days > 0),
    claims_contact TEXT,
    notes TEXT,
    attachment_note TEXT,
    receivable_gl_code TEXT NOT NULL DEFAULT '1120',
    created_by TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (org_id, code)
);

CREATE TABLE IF NOT EXISTS medical_contract_rules (
    id TEXT PRIMARY KEY,
    org_id TEXT NOT NULL,
    institution_id TEXT NOT NULL REFERENCES medical_institutions(id) ON DELETE RESTRICT,
    version INTEGER NOT NULL CHECK (version >= 1),
    name_ar TEXT NOT NULL,
    name_en TEXT NOT NULL,
    beneficiary_scope TEXT NOT NULL CHECK (beneficiary_scope IN ('any', 'employee', 'relative_first_degree')) DEFAULT 'any',
    patient_rate_bps INTEGER NOT NULL CHECK (patient_rate_bps BETWEEN 0 AND 10000),
    institution_rate_bps INTEGER NOT NULL CHECK (institution_rate_bps BETWEEN 0 AND 10000),
    coverage_limit_minor BIGINT CHECK (coverage_limit_minor IS NULL OR coverage_limit_minor >= 0),
    max_patient_contribution_minor BIGINT CHECK (max_patient_contribution_minor IS NULL OR max_patient_contribution_minor >= 0),
    excess_paid_by_patient BOOLEAN NOT NULL DEFAULT TRUE,
    allow_customer_discounts BOOLEAN NOT NULL DEFAULT FALSE,
    eligible_categories JSONB NOT NULL DEFAULT '[]'::jsonb,
    effective_from DATE NOT NULL,
    effective_to DATE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    supersedes_rule_id TEXT,
    created_by TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (patient_rate_bps + institution_rate_bps = 10000)
);

CREATE TABLE IF NOT EXISTS contract_invoice_snapshots (
    invoice_id TEXT PRIMARY KEY,
    org_id TEXT NOT NULL,
    branch_id TEXT NOT NULL,
    institution_id TEXT NOT NULL,
    institution_code TEXT NOT NULL,
    institution_name_ar TEXT NOT NULL,
    institution_name_en TEXT NOT NULL,
    contract_number TEXT NOT NULL,
    rule_id TEXT NOT NULL,
    rule_version INTEGER NOT NULL,
    beneficiary_code TEXT NOT NULL,
    beneficiary_name TEXT NOT NULL,
    beneficiary_type TEXT NOT NULL CHECK (beneficiary_type IN ('employee', 'relative_first_degree')),
    relationship TEXT CHECK (relationship IS NULL OR relationship IN ('same_person', 'first_degree_relative')),
    prescription_no TEXT NOT NULL DEFAULT '',
    original_subtotal_minor BIGINT NOT NULL CHECK (original_subtotal_minor >= 0),
    applied_discount_minor BIGINT NOT NULL DEFAULT 0 CHECK (applied_discount_minor >= 0),
    eligible_invoice_minor BIGINT NOT NULL CHECK (eligible_invoice_minor >= 0),
    coverage_limit_minor BIGINT,
    covered_amount_minor BIGINT NOT NULL CHECK (covered_amount_minor >= 0),
    excess_amount_minor BIGINT NOT NULL CHECK (excess_amount_minor >= 0),
    applied_patient_rate_bps INTEGER NOT NULL,
    applied_institution_rate_bps INTEGER NOT NULL,
    contractual_patient_minor BIGINT NOT NULL CHECK (contractual_patient_minor >= 0),
    excess_patient_minor BIGINT NOT NULL CHECK (excess_patient_minor >= 0),
    patient_contribution_minor BIGINT NOT NULL CHECK (patient_contribution_minor >= 0),
    institution_contribution_minor BIGINT NOT NULL CHECK (institution_contribution_minor >= 0),
    actual_patient_payment_minor BIGINT NOT NULL CHECK (actual_patient_payment_minor >= 0),
    patient_payment_method TEXT NOT NULL CHECK (patient_payment_method IN ('cash', 'bank', 'credit')),
    remaining_patient_balance_minor BIGINT NOT NULL CHECK (remaining_patient_balance_minor >= 0),
    overridden BOOLEAN NOT NULL DEFAULT FALSE,
    override_reason TEXT,
    override_by TEXT,
    status TEXT NOT NULL CHECK (status IN ('finalized', 'returned', 'cancelled')) DEFAULT 'finalized',
    finalized_at TIMESTAMPTZ NOT NULL,
    finalized_by TEXT NOT NULL,
    CHECK (patient_contribution_minor + institution_contribution_minor = eligible_invoice_minor)
);

CREATE TABLE IF NOT EXISTS medical_claim_submissions (
    id TEXT PRIMARY KEY,
    org_id TEXT NOT NULL,
    branch_id TEXT NOT NULL,
    institution_id TEXT NOT NULL REFERENCES medical_institutions(id) ON DELETE RESTRICT,
    institution_name_snapshot TEXT NOT NULL,
    reference_no TEXT NOT NULL,
    period_start DATE NOT NULL,
    period_end DATE NOT NULL,
    claim_ids JSONB NOT NULL,
    invoice_count INTEGER NOT NULL CHECK (invoice_count >= 1),
    total_claimed_minor BIGINT NOT NULL CHECK (total_claimed_minor >= 0),
    notes TEXT,
    submitted_by TEXT NOT NULL,
    submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (org_id, institution_id, reference_no)
);

CREATE TABLE IF NOT EXISTS medical_claims (
    id TEXT PRIMARY KEY,
    org_id TEXT NOT NULL,
    branch_id TEXT NOT NULL,
    claim_number TEXT NOT NULL,
    invoice_id TEXT NOT NULL UNIQUE,
    receipt_no TEXT NOT NULL,
    invoice_date DATE NOT NULL,
    institution_id TEXT NOT NULL REFERENCES medical_institutions(id) ON DELETE RESTRICT,
    institution_name_snapshot_ar TEXT NOT NULL,
    institution_name_snapshot_en TEXT NOT NULL,
    contract_number_snapshot TEXT NOT NULL,
    rule_id TEXT NOT NULL,
    rule_version INTEGER NOT NULL,
    beneficiary_code TEXT NOT NULL,
    beneficiary_name TEXT NOT NULL,
    beneficiary_type TEXT NOT NULL,
    prescription_no TEXT NOT NULL DEFAULT '',
    invoice_total_minor BIGINT NOT NULL CHECK (invoice_total_minor >= 0),
    patient_share_minor BIGINT NOT NULL CHECK (patient_share_minor >= 0),
    institution_share_minor BIGINT NOT NULL CHECK (institution_share_minor >= 0),
    paid_amount_minor BIGINT NOT NULL DEFAULT 0 CHECK (paid_amount_minor >= 0),
    rejected_amount_minor BIGINT NOT NULL DEFAULT 0 CHECK (rejected_amount_minor >= 0),
    remaining_balance_minor BIGINT NOT NULL CHECK (remaining_balance_minor >= 0),
    status TEXT NOT NULL CHECK (status IN ('not_submitted', 'submitted', 'partially_paid', 'fully_paid', 'rejected', 'cancelled')) DEFAULT 'not_submitted',
    submission_id TEXT REFERENCES medical_claim_submissions(id) ON DELETE SET NULL,
    submission_ref_no TEXT,
    submitted_at TIMESTAMPTZ,
    rejection_reason TEXT,
    reclassified_to_account_code TEXT,
    journal_entry_id TEXT NOT NULL,
    created_by TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS medical_claim_payments (
    id TEXT PRIMARY KEY,
    org_id TEXT NOT NULL,
    branch_id TEXT NOT NULL,
    receipt_no TEXT NOT NULL,
    institution_id TEXT NOT NULL REFERENCES medical_institutions(id) ON DELETE RESTRICT,
    claim_id TEXT NOT NULL REFERENCES medical_claims(id) ON DELETE RESTRICT,
    amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
    payment_method TEXT NOT NULL CHECK (payment_method IN ('cash', 'bank')),
    reference_no TEXT,
    notes TEXT,
    journal_entry_id TEXT NOT NULL,
    recorded_by TEXT NOT NULL,
    recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (org_id, receipt_no)
);

-- Tenant Row-Level Security
ALTER TABLE medical_institutions ENABLE ROW LEVEL SECURITY;
ALTER TABLE medical_contract_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE contract_invoice_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE medical_claim_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE medical_claims ENABLE ROW LEVEL SECURITY;
ALTER TABLE medical_claim_payments ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'medical_institutions',
    'medical_contract_rules',
    'contract_invoice_snapshots',
    'medical_claim_submissions',
    'medical_claims',
    'medical_claim_payments'
  ] LOOP
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_%I ON %I;', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY tenant_isolation_%I ON %I USING (org_id = current_setting(''app.current_org_id'', true));',
      tbl, tbl
    );
  END LOOP;
END $$;

CREATE INDEX IF NOT EXISTS idx_pg_medical_institutions_org ON medical_institutions(org_id, status);
CREATE INDEX IF NOT EXISTS idx_pg_medical_contract_rules_lookup ON medical_contract_rules(org_id, institution_id, beneficiary_scope, is_active);
CREATE INDEX IF NOT EXISTS idx_pg_contract_snapshots_inst ON contract_invoice_snapshots(org_id, institution_id, finalized_at);
CREATE INDEX IF NOT EXISTS idx_pg_medical_claims_inst_status ON medical_claims(org_id, institution_id, status, invoice_date);
CREATE INDEX IF NOT EXISTS idx_pg_medical_claim_payments_claim ON medical_claim_payments(org_id, claim_id, recorded_at);
