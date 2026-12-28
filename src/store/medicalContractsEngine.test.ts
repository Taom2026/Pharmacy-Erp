import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  calculateContractInvoice,
  computeClaimAfterPayment,
  detectRuleConflicts,
  formatBpsPercent,
  mulBpsHalfUp,
  parseDecimalToMinor,
  parsePercentToBps,
  resolveApplicableRule,
  validateBeneficiaryInput,
  validateClaimSubmissionSelection,
  validateContractRule,
} from './medicalContractsEngine';
import { createDefaultMedicalContractsForOrg } from './medicalContractsSeed';
import { MedicalClaim, MedicalContractRule, MedicalInstitution } from '../types/erp';

const ORG = 'org-test';
const TODAY = '2026-12-28';
const sdg = (amount: number) => Math.round(amount * 100);

function getSeed() {
  const { institutions, rules } = createDefaultMedicalContractsForOrg(ORG, 'test', '2026-01-01T00:00:00.000Z');
  const customs = institutions.find((i) => i.code === 'SCF')!;
  const ssmo = institutions.find((i) => i.code === 'SSMO')!;
  const tax = institutions.find((i) => i.code === 'TAX')!;
  return { institutions, rules, customs, ssmo, tax };
}

function assertInvariant(b: { eligibleInvoiceMinor: number; patientContributionMinor: number; institutionContributionMinor: number }) {
  assert.equal(
    b.patientContributionMinor + b.institutionContributionMinor,
    b.eligibleInvoiceMinor,
    'patientContribution + institutionContribution MUST equal final eligible invoice amount',
  );
  assert.ok(b.patientContributionMinor >= 0);
  assert.ok(b.institutionContributionMinor >= 0);
}

describe('Standards and Metrology Organization (SSMO) — Tests A–E', () => {
  it('Test A: Invoice = 80,000 SDG → Patient 16,000 / Institution 64,000', () => {
    const { rules, ssmo } = getSeed();
    const rule = resolveApplicableRule(rules, ssmo.id, TODAY, 'employee');
    const res = calculateContractInvoice({
      institution: ssmo,
      rule,
      invoiceDate: TODAY,
      subtotalMinor: sdg(80_000),
      beneficiaryType: 'employee',
    });
    assert.equal(res.ok, true);
    if (!res.ok) return;
    assert.equal(res.breakdown.coveredAmountMinor, sdg(80_000));
    assert.equal(res.breakdown.excessAmountMinor, 0);
    assert.equal(res.breakdown.patientContributionMinor, sdg(16_000));
    assert.equal(res.breakdown.institutionContributionMinor, sdg(64_000));
    assertInvariant(res.breakdown);
  });

  it('Test B: Invoice = 100,000 SDG (exact ceiling) → Patient 20,000 / Institution 80,000', () => {
    const { rules, ssmo } = getSeed();
    const rule = resolveApplicableRule(rules, ssmo.id, TODAY, 'employee');
    const res = calculateContractInvoice({
      institution: ssmo,
      rule,
      invoiceDate: TODAY,
      subtotalMinor: sdg(100_000),
      beneficiaryType: 'employee',
    });
    assert.equal(res.ok, true);
    if (!res.ok) return;
    assert.equal(res.breakdown.coveredAmountMinor, sdg(100_000));
    assert.equal(res.breakdown.excessAmountMinor, 0);
    assert.equal(res.breakdown.patientContributionMinor, sdg(20_000));
    assert.equal(res.breakdown.institutionContributionMinor, sdg(80_000));
    assertInvariant(res.breakdown);
  });

  it('Test C: Invoice = 150,000 SDG → Covered 100,000 / Excess 50,000 / Patient 70,000 / Institution 80,000', () => {
    const { rules, ssmo } = getSeed();
    const rule = resolveApplicableRule(rules, ssmo.id, TODAY, 'employee');
    const res = calculateContractInvoice({
      institution: ssmo,
      rule,
      invoiceDate: TODAY,
      subtotalMinor: sdg(150_000),
      beneficiaryType: 'employee',
    });
    assert.equal(res.ok, true);
    if (!res.ok) return;
    assert.equal(res.breakdown.coveredAmountMinor, sdg(100_000));
    assert.equal(res.breakdown.excessAmountMinor, sdg(50_000));
    assert.equal(res.breakdown.contractualPatientMinor, sdg(20_000));
    assert.equal(res.breakdown.excessPatientMinor, sdg(50_000));
    assert.equal(res.breakdown.patientContributionMinor, sdg(70_000));
    assert.equal(res.breakdown.institutionContributionMinor, sdg(80_000));
    assertInvariant(res.breakdown);
  });

  it('Test D: Ceiling updated to 120,000 SDG → Invoice 150,000 gives Patient 54,000 / Institution 96,000', () => {
    const { rules, ssmo } = getSeed();
    const baseRule = resolveApplicableRule(rules, ssmo.id, TODAY, 'employee')!;
    const v2Rule: MedicalContractRule = {
      ...baseRule,
      id: `${baseRule.id}-v2`,
      version: 2,
      coverageLimitMinor: sdg(120_000),
      supersedesRuleId: baseRule.id,
    };
    const res = calculateContractInvoice({
      institution: ssmo,
      rule: v2Rule,
      invoiceDate: TODAY,
      subtotalMinor: sdg(150_000),
      beneficiaryType: 'employee',
    });
    assert.equal(res.ok, true);
    if (!res.ok) return;
    assert.equal(res.breakdown.coveredAmountMinor, sdg(120_000));
    assert.equal(res.breakdown.excessAmountMinor, sdg(30_000));
    assert.equal(res.breakdown.contractualPatientMinor, sdg(24_000));
    assert.equal(res.breakdown.patientContributionMinor, sdg(54_000));
    assert.equal(res.breakdown.institutionContributionMinor, sdg(96_000));
    assertInvariant(res.breakdown);
  });

  it('Test E: Patient rate updated to 25% with 100,000 SDG ceiling → Invoice 150,000 gives Patient 75,000 / Institution 75,000', () => {
    const { rules, ssmo } = getSeed();
    const baseRule = resolveApplicableRule(rules, ssmo.id, TODAY, 'employee')!;
    const v3Rule: MedicalContractRule = {
      ...baseRule,
      id: `${baseRule.id}-v3`,
      version: 3,
      patientRateBps: 2500,
      institutionRateBps: 7500,
      coverageLimitMinor: sdg(100_000),
    };
    const res = calculateContractInvoice({
      institution: ssmo,
      rule: v3Rule,
      invoiceDate: TODAY,
      subtotalMinor: sdg(150_000),
      beneficiaryType: 'employee',
    });
    assert.equal(res.ok, true);
    if (!res.ok) return;
    assert.equal(res.breakdown.contractualPatientMinor, sdg(25_000));
    assert.equal(res.breakdown.excessPatientMinor, sdg(50_000));
    assert.equal(res.breakdown.patientContributionMinor, sdg(75_000));
    assert.equal(res.breakdown.institutionContributionMinor, sdg(75_000));
    assertInvariant(res.breakdown);
  });
});

describe('Sudanese Customs Forces (SCF) — Tests A–C', () => {
  it('Test A: Same Person / Employee, Invoice = 100,000 → Patient 25,000 / Institution 75,000', () => {
    const { rules, customs } = getSeed();
    const rule = resolveApplicableRule(rules, customs.id, TODAY, 'employee');
    const res = calculateContractInvoice({
      institution: customs,
      rule,
      invoiceDate: TODAY,
      subtotalMinor: sdg(100_000),
      beneficiaryType: 'employee',
    });
    assert.equal(res.ok, true);
    if (!res.ok) return;
    assert.equal(res.breakdown.patientContributionMinor, sdg(25_000));
    assert.equal(res.breakdown.institutionContributionMinor, sdg(75_000));
    assertInvariant(res.breakdown);
  });

  it('Test B: First-Degree Relative, Invoice = 100,000 → Patient 40,000 / Institution 60,000', () => {
    const { rules, customs } = getSeed();
    const rule = resolveApplicableRule(rules, customs.id, TODAY, 'relative_first_degree');
    const res = calculateContractInvoice({
      institution: customs,
      rule,
      invoiceDate: TODAY,
      subtotalMinor: sdg(100_000),
      beneficiaryType: 'relative_first_degree',
    });
    assert.equal(res.ok, true);
    if (!res.ok) return;
    assert.equal(res.breakdown.patientContributionMinor, sdg(40_000));
    assert.equal(res.breakdown.institutionContributionMinor, sdg(60_000));
    assertInvariant(res.breakdown);
  });

  it('Test C: Historical snapshot stays immutable when Customs rules are updated later', () => {
    const { rules, customs } = getSeed();
    const v1 = resolveApplicableRule(rules, customs.id, TODAY, 'employee')!;
    const historical = calculateContractInvoice({
      institution: customs,
      rule: v1,
      invoiceDate: TODAY,
      subtotalMinor: sdg(100_000),
      beneficiaryType: 'employee',
    });
    assert.equal(historical.ok, true);
    if (!historical.ok) return;
    const savedSnapshot = Object.freeze({ ...historical.breakdown });

    const v2: MedicalContractRule = {
      ...v1,
      id: `${v1.id}-v2`,
      version: 2,
      patientRateBps: 3000,
      institutionRateBps: 7000,
      effectiveFrom: TODAY,
      supersedesRuleId: v1.id,
    };
    const nextInvoice = calculateContractInvoice({
      institution: customs,
      rule: v2,
      invoiceDate: TODAY,
      subtotalMinor: sdg(100_000),
      beneficiaryType: 'employee',
    });
    assert.equal(nextInvoice.ok, true);
    if (!nextInvoice.ok) return;

    assert.equal(savedSnapshot.ruleVersion, 1);
    assert.equal(savedSnapshot.patientContributionMinor, sdg(25_000));
    assert.equal(savedSnapshot.institutionContributionMinor, sdg(75_000));
    assert.equal(nextInvoice.breakdown.ruleVersion, 2);
    assert.equal(nextInvoice.breakdown.patientContributionMinor, sdg(30_000));
    assert.equal(nextInvoice.breakdown.institutionContributionMinor, sdg(70_000));
  });
});

describe('Taxation Chamber & General Edge Cases', () => {
  it('Taxation Chamber: 20%/80% with no coverage ceiling on large invoice (500,000 SDG)', () => {
    const { rules, tax } = getSeed();
    const rule = resolveApplicableRule(rules, tax.id, TODAY, 'employee');
    const res = calculateContractInvoice({
      institution: tax,
      rule,
      invoiceDate: TODAY,
      subtotalMinor: sdg(500_000),
      beneficiaryType: 'employee',
    });
    assert.equal(res.ok, true);
    if (!res.ok) return;
    assert.equal(res.breakdown.excessAmountMinor, 0);
    assert.equal(res.breakdown.patientContributionMinor, sdg(100_000));
    assert.equal(res.breakdown.institutionContributionMinor, sdg(400_000));
    assertInvariant(res.breakdown);
  });

  it('Handles very small amounts (1 minor unit = 0.01 SDG) and half-up rounding without float drift', () => {
    const { rules, tax } = getSeed();
    const rule = resolveApplicableRule(rules, tax.id, TODAY, 'employee')!;
    const tiny = calculateContractInvoice({
      institution: tax,
      rule,
      invoiceDate: TODAY,
      subtotalMinor: 1,
      beneficiaryType: 'employee',
    });
    assert.equal(tiny.ok, true);
    if (tiny.ok) {
      assert.equal(tiny.breakdown.patientContributionMinor, 0);
      assert.equal(tiny.breakdown.institutionContributionMinor, 1);
      assertInvariant(tiny.breakdown);
    }
    // 33.33% of 0.03 SDG (3 minor) = 0.9999 -> 1 minor
    assert.equal(mulBpsHalfUp(3, 3333), 1);
    // 0.05 * 20% = 0.01 -> exact
    assert.equal(parseDecimalToMinor('150000.75'), 15000075);
    assert.equal(parsePercentToBps('25.5'), 2550);
    assert.equal(formatBpsPercent(2550), '25.5%');
  });

  it('Handles very large amounts (10,000,000.00 SDG) cleanly', () => {
    const { rules, tax } = getSeed();
    const rule = resolveApplicableRule(rules, tax.id, TODAY, 'employee')!;
    const big = calculateContractInvoice({
      institution: tax,
      rule,
      invoiceDate: TODAY,
      subtotalMinor: 1_000_000_000, // 10,000,000.00 SDG
      beneficiaryType: 'employee',
    });
    assert.equal(big.ok, true);
    if (!big.ok) return;
    assert.equal(big.breakdown.patientContributionMinor, 200_000_000);
    assert.equal(big.breakdown.institutionContributionMinor, 800_000_000);
    assertInvariant(big.breakdown);
  });

  it('Supports 0% and 100% patient coverage boundaries', () => {
    const { rules, tax } = getSeed();
    const base = resolveApplicableRule(rules, tax.id, TODAY, 'employee')!;
    const zeroPatient = calculateContractInvoice({
      institution: tax,
      rule: { ...base, patientRateBps: 0, institutionRateBps: 10000 },
      invoiceDate: TODAY,
      subtotalMinor: sdg(50_000),
      beneficiaryType: 'employee',
    });
    assert.equal(zeroPatient.ok, true);
    if (zeroPatient.ok) {
      assert.equal(zeroPatient.breakdown.patientContributionMinor, 0);
      assert.equal(zeroPatient.breakdown.institutionContributionMinor, sdg(50_000));
      assertInvariant(zeroPatient.breakdown);
    }
    const fullPatient = calculateContractInvoice({
      institution: tax,
      rule: { ...base, patientRateBps: 10000, institutionRateBps: 0 },
      invoiceDate: TODAY,
      subtotalMinor: sdg(50_000),
      beneficiaryType: 'employee',
    });
    assert.equal(fullPatient.ok, true);
    if (fullPatient.ok) {
      assert.equal(fullPatient.breakdown.patientContributionMinor, sdg(50_000));
      assert.equal(fullPatient.breakdown.institutionContributionMinor, 0);
      assertInvariant(fullPatient.breakdown);
    }
  });

  it('Rejects zero/negative totals, expired contracts, inactive institutions, and unauthorized overrides', () => {
    const { rules, tax, customs } = getSeed();
    const taxRule = resolveApplicableRule(rules, tax.id, TODAY, 'employee')!;

    assert.equal(
      calculateContractInvoice({ institution: tax, rule: taxRule, invoiceDate: TODAY, subtotalMinor: 0, beneficiaryType: 'employee' }).ok,
      false,
    );
    assert.equal(
      calculateContractInvoice({ institution: tax, rule: taxRule, invoiceDate: TODAY, subtotalMinor: -100, beneficiaryType: 'employee' }).ok,
      false,
    );

    const inactiveInst: MedicalInstitution = { ...tax, status: 'inactive' };
    assert.equal(
      calculateContractInvoice({ institution: inactiveInst, rule: taxRule, invoiceDate: TODAY, subtotalMinor: sdg(1000), beneficiaryType: 'employee' }).ok,
      false,
    );

    const expiredInst: MedicalInstitution = { ...tax, endDate: '2025-12-31' };
    assert.equal(
      calculateContractInvoice({ institution: expiredInst, rule: taxRule, invoiceDate: TODAY, subtotalMinor: sdg(1000), beneficiaryType: 'employee' }).ok,
      false,
    );

    // Override without permission blocked
    const unauthOverride = calculateContractInvoice({
      institution: tax,
      rule: taxRule,
      invoiceDate: TODAY,
      subtotalMinor: sdg(1000),
      beneficiaryType: 'employee',
      overridePatientRateBps: 1000,
      overrideReason: 'VIP',
      canOverride: false,
    });
    assert.equal(unauthOverride.ok, false);

    // Override with permission & reason succeeds
    const authOverride = calculateContractInvoice({
      institution: tax,
      rule: taxRule,
      invoiceDate: TODAY,
      subtotalMinor: sdg(1000),
      beneficiaryType: 'employee',
      overridePatientRateBps: 1000,
      overrideReason: 'Director approval #44',
      canOverride: true,
    });
    assert.equal(authOverride.ok, true);
    if (authOverride.ok) {
      assert.equal(authOverride.breakdown.overridden, true);
      assert.equal(authOverride.breakdown.patientContributionMinor, sdg(100));
      assert.equal(authOverride.breakdown.institutionContributionMinor, sdg(900));
    }

    // Missing required beneficiary relationship for Customs Forces
    assert.equal(
      validateBeneficiaryInput(customs, {
        beneficiaryCode: 'SCF-101',
        beneficiaryName: 'Ahmed Ali',
        beneficiaryType: 'employee',
        relationship: '',
        prescriptionNo: 'RX-99',
      }).ok,
      false,
    );
  });

  it('Enforces explicit discount policy (no double discounting, ignored when disabled)', () => {
    const { rules, tax } = getSeed();
    const baseRule = resolveApplicableRule(rules, tax.id, TODAY, 'employee')!;
    const disallowed = calculateContractInvoice({
      institution: { ...tax, allowCustomerDiscounts: false },
      rule: { ...baseRule, allowCustomerDiscounts: false },
      invoiceDate: TODAY,
      subtotalMinor: sdg(100_000),
      requestedDiscountMinor: sdg(10_000),
      beneficiaryType: 'employee',
    });
    assert.equal(disallowed.ok, true);
    if (disallowed.ok) {
      assert.equal(disallowed.breakdown.appliedDiscountMinor, 0);
      assert.equal(disallowed.breakdown.eligibleInvoiceMinor, sdg(100_000));
    }

    const allowed = calculateContractInvoice({
      institution: { ...tax, allowCustomerDiscounts: true },
      rule: { ...baseRule, allowCustomerDiscounts: true },
      invoiceDate: TODAY,
      subtotalMinor: sdg(100_000),
      requestedDiscountMinor: sdg(10_000),
      beneficiaryType: 'employee',
    });
    assert.equal(allowed.ok, true);
    if (allowed.ok) {
      assert.equal(allowed.breakdown.appliedDiscountMinor, sdg(10_000));
      assert.equal(allowed.breakdown.eligibleInvoiceMinor, sdg(90_000));
      assert.equal(allowed.breakdown.patientContributionMinor, sdg(18_000));
      assert.equal(allowed.breakdown.institutionContributionMinor, sdg(72_000));
      assertInvariant(allowed.breakdown);
    }
  });

  it('Validates rule constraints, conflict detection, partial payments, and duplicate claim submission prevention', () => {
    const { rules, tax } = getSeed();
    const base = resolveApplicableRule(rules, tax.id, TODAY, 'employee')!;

    assert.equal(validateContractRule({ ...base, patientRateBps: 3000, institutionRateBps: 8000 }).valid, false);
    assert.equal(validateContractRule({ ...base, effectiveFrom: '2026-12-31', effectiveTo: '2026-01-01' }).valid, false);
    assert.equal(
      detectRuleConflicts(rules, {
        id: 'new-rule',
        institutionId: tax.id,
        beneficiaryScope: 'any',
        effectiveFrom: '2026-06-01',
        effectiveTo: null,
        isActive: true,
        supersedesRuleId: null,
      }).length,
      1,
    );

    const claim: MedicalClaim = {
      id: 'clm-1',
      orgId: ORG,
      branchId: 'br-1',
      claimNumber: 'CLM-0001',
      invoiceId: 'inv-1',
      receiptNo: 'RCP-0001',
      invoiceDate: TODAY,
      institutionId: tax.id,
      institutionNameSnapshotAr: tax.nameAr,
      institutionNameSnapshotEn: tax.nameEn,
      contractNumberSnapshot: tax.contractNumber,
      ruleId: base.id,
      ruleVersion: 1,
      beneficiaryCode: 'T-01',
      beneficiaryName: 'Tariq Hassan',
      beneficiaryType: 'employee',
      prescriptionNo: '',
      invoiceTotalMinor: sdg(100_000),
      patientShareMinor: sdg(20_000),
      institutionShareMinor: sdg(80_000),
      paidAmountMinor: 0,
      rejectedAmountMinor: 0,
      remainingBalanceMinor: sdg(80_000),
      status: 'not_submitted',
      submissionId: null,
      submissionRefNo: null,
      submittedAt: null,
      rejectionReason: null,
      journalEntryId: 'je-1',
      createdBy: 'cashier1',
      createdAt: '2026-12-28T08:00:00.000Z',
      updatedAt: '2026-12-28T08:00:00.000Z',
    };

    // Valid first submission
    assert.equal(validateClaimSubmissionSelection([claim], tax.id, ['clm-1']).ok, true);
    // Duplicate submission blocked
    const submittedClaim: MedicalClaim = { ...claim, status: 'submitted', submissionId: 'sub-1' };
    assert.equal(validateClaimSubmissionSelection([submittedClaim], tax.id, ['clm-1']).ok, false);
    // Cancelled claim cannot be paid
    assert.equal(computeClaimAfterPayment({ ...claim, status: 'cancelled' }, sdg(10_000)).ok, false);
    // Partial payment then full payment
    const partial = computeClaimAfterPayment(submittedClaim, sdg(30_000));
    assert.equal(partial.ok, true);
    if (partial.ok) {
      assert.equal(partial.status, 'partially_paid');
      assert.equal(partial.remainingBalanceMinor, sdg(50_000));
      const full = computeClaimAfterPayment(
        { ...submittedClaim, paidAmountMinor: partial.paidAmountMinor, remainingBalanceMinor: partial.remainingBalanceMinor, status: partial.status },
        sdg(50_000),
      );
      assert.equal(full.ok, true);
      if (full.ok) {
        assert.equal(full.status, 'fully_paid');
        assert.equal(full.remainingBalanceMinor, 0);
      }
    }
    // Overpayment rejected
    assert.equal(computeClaimAfterPayment(submittedClaim, sdg(90_000)).ok, false);
  });
});
