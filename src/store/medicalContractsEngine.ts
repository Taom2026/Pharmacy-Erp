import {
  BeneficiaryType,
  MedicalClaim,
  MedicalClaimStatus,
  MedicalContractRule,
  MedicalInstitution,
} from '../types/erp';

/**
 * Exact monetary helper using BigInt half-up rounding in integer minor units (100 minor = 1.00 SDG)
 * and basis points (10000 bps = 100.00%). Eliminates all IEEE-754 floating-point errors.
 */
export function mulBpsHalfUp(amountMinor: number, rateBps: number): number {
  if (!Number.isSafeInteger(amountMinor) || amountMinor < 0) {
    throw new Error(`Invalid minor unit amount: ${amountMinor}`);
  }
  if (!Number.isSafeInteger(rateBps) || rateBps < 0 || rateBps > 10000) {
    throw new Error(`Invalid basis points rate: ${rateBps}`);
  }
  const result = (BigInt(amountMinor) * BigInt(rateBps) + 5000n) / 10000n;
  return Number(result);
}

/** Parses a decimal currency string (e.g. "150000.50") to exact integer minor units without float drift. */
export function parseDecimalToMinor(raw: string): number | null {
  const cleaned = raw.trim().replace(/,/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const [whole, frac = ''] = cleaned.split('.');
  const minor = BigInt(whole) * 100n + BigInt(frac.padEnd(2, '0'));
  if (minor > BigInt(Number.MAX_SAFE_INTEGER)) return null;
  return Number(minor);
}

/** Parses a percentage string (e.g. "25" or "12.5") to exact basis points (0..10000). */
export function parsePercentToBps(raw: string): number | null {
  const cleaned = raw.trim().replace(/%/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const [whole, frac = ''] = cleaned.split('.');
  const bps = Number(BigInt(whole) * 100n + BigInt(frac.padEnd(2, '0')));
  if (bps < 0 || bps > 10000) return null;
  return bps;
}

export function formatBpsPercent(bps: number): string {
  const whole = Math.floor(bps / 100);
  const frac = bps % 100;
  if (frac === 0) return `${whole}%`;
  const fracStr = String(frac).padStart(2, '0').replace(/0+$/, '');
  return `${whole}.${fracStr}%`;
}

export function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export interface RuleValidationResult {
  valid: boolean;
  errors: string[];
}

export function validateContractRule(
  rule: Pick<
    MedicalContractRule,
    | 'patientRateBps'
    | 'institutionRateBps'
    | 'coverageLimitMinor'
    | 'maxPatientContributionMinor'
    | 'effectiveFrom'
    | 'effectiveTo'
  >,
): RuleValidationResult {
  const errors: string[] = [];

  if (!Number.isSafeInteger(rule.patientRateBps) || rule.patientRateBps < 0 || rule.patientRateBps > 10000) {
    errors.push('Patient contribution percentage must be between 0% and 100%.');
  }
  if (!Number.isSafeInteger(rule.institutionRateBps) || rule.institutionRateBps < 0 || rule.institutionRateBps > 10000) {
    errors.push('Institution contribution percentage must be between 0% and 100%.');
  }
  if (rule.patientRateBps + rule.institutionRateBps !== 10000) {
    errors.push('Patient and institution contribution percentages must sum to exactly 100%.');
  }
  if (rule.coverageLimitMinor !== null) {
    if (!Number.isSafeInteger(rule.coverageLimitMinor) || rule.coverageLimitMinor < 0) {
      errors.push('Coverage limit must be a non-negative amount or empty (unlimited).');
    }
  }
  if (rule.maxPatientContributionMinor !== null) {
    if (!Number.isSafeInteger(rule.maxPatientContributionMinor) || rule.maxPatientContributionMinor < 0) {
      errors.push('Maximum patient contribution must be non-negative or empty.');
    }
  }
  if (!isValidIsoDate(rule.effectiveFrom)) {
    errors.push('Effective start date must be a valid YYYY-MM-DD date.');
  }
  if (rule.effectiveTo !== null) {
    if (!isValidIsoDate(rule.effectiveTo)) {
      errors.push('Effective end date must be a valid YYYY-MM-DD date or empty.');
    } else if (isValidIsoDate(rule.effectiveFrom) && rule.effectiveTo < rule.effectiveFrom) {
      errors.push('Effective end date cannot be earlier than start date.');
    }
  }

  return { valid: errors.length === 0, errors };
}

function dateRangesOverlap(
  aFrom: string,
  aTo: string | null,
  bFrom: string,
  bTo: string | null,
): boolean {
  const effectiveATo = aTo ?? '9999-12-31';
  const effectiveBTo = bTo ?? '9999-12-31';
  return aFrom <= effectiveBTo && bFrom <= effectiveATo;
}

export function detectRuleConflicts(
  existingRules: MedicalContractRule[],
  candidate: Pick<
    MedicalContractRule,
    'id' | 'institutionId' | 'beneficiaryScope' | 'effectiveFrom' | 'effectiveTo' | 'isActive' | 'supersedesRuleId'
  >,
): MedicalContractRule[] {
  if (!candidate.isActive) return [];
  return existingRules.filter((r) => {
    if (!r.isActive) return false;
    if (r.id === candidate.id) return false;
    if (candidate.supersedesRuleId && r.id === candidate.supersedesRuleId) return false;
    if (r.institutionId !== candidate.institutionId) return false;
    if (r.beneficiaryScope !== candidate.beneficiaryScope) return false;
    return dateRangesOverlap(r.effectiveFrom, r.effectiveTo, candidate.effectiveFrom, candidate.effectiveTo);
  });
}

export function resolveApplicableRule(
  rules: MedicalContractRule[],
  institutionId: string,
  invoiceDate: string,
  beneficiaryType: BeneficiaryType,
): MedicalContractRule | null {
  const activeInWindow = rules.filter((r) => {
    if (!r.isActive || r.institutionId !== institutionId) return false;
    if (invoiceDate < r.effectiveFrom) return false;
    if (r.effectiveTo !== null && invoiceDate > r.effectiveTo) return false;
    return true;
  });
  if (activeInWindow.length === 0) return null;

  const exact = activeInWindow.filter((r) => r.beneficiaryScope === beneficiaryType);
  const candidates = exact.length > 0 ? exact : activeInWindow.filter((r) => r.beneficiaryScope === 'any');
  if (candidates.length === 0) return null;

  return [...candidates].sort((a, b) => {
    if (b.version !== a.version) return b.version - a.version;
    return b.createdAt.localeCompare(a.createdAt);
  })[0];
}

export interface BeneficiaryInput {
  beneficiaryCode: string;
  beneficiaryName: string;
  beneficiaryType: BeneficiaryType | '';
  relationship: 'same_person' | 'first_degree_relative' | '' | null;
  prescriptionNo: string;
}

export function validateBeneficiaryInput(
  institution: MedicalInstitution,
  input: BeneficiaryInput,
): { ok: true; beneficiaryType: BeneficiaryType; relationship: 'same_person' | 'first_degree_relative' | null } | { ok: false; error: string } {
  if (institution.requiresBeneficiaryCode && !input.beneficiaryCode.trim()) {
    return { ok: false, error: 'Beneficiary / Employee code is required for this institution.' };
  }
  if (institution.requiresBeneficiaryName && !input.beneficiaryName.trim()) {
    return { ok: false, error: 'Beneficiary name is required for this institution.' };
  }

  let relationship: 'same_person' | 'first_degree_relative' | null = null;
  let beneficiaryType: BeneficiaryType = 'employee';

  if (institution.requiresRelationship) {
    if (input.relationship !== 'same_person' && input.relationship !== 'first_degree_relative') {
      return { ok: false, error: 'Beneficiary relationship (Same Person or First-Degree Relative) is required.' };
    }
    relationship = input.relationship;
    beneficiaryType = input.relationship === 'same_person' ? 'employee' : 'relative_first_degree';
  } else if (institution.requiresBeneficiaryType) {
    if (input.beneficiaryType !== 'employee' && input.beneficiaryType !== 'relative_first_degree') {
      return { ok: false, error: 'Beneficiary type is required for this institution.' };
    }
    beneficiaryType = input.beneficiaryType;
    relationship = input.beneficiaryType === 'employee' ? 'same_person' : 'first_degree_relative';
  } else if (input.beneficiaryType === 'relative_first_degree') {
    beneficiaryType = 'relative_first_degree';
  }

  if (institution.requiresPrescriptionNo && !input.prescriptionNo.trim()) {
    return { ok: false, error: 'Prescription number is required for this institution.' };
  }

  return { ok: true, beneficiaryType, relationship };
}

export interface LineCategoryAmount {
  category?: string;
  lineTotalMinor: number;
}

export interface ContractCalculationInput {
  institution: MedicalInstitution;
  rule: MedicalContractRule | null;
  invoiceDate: string; // YYYY-MM-DD
  subtotalMinor: number;
  requestedDiscountMinor?: number;
  beneficiaryType: BeneficiaryType;
  items?: LineCategoryAmount[];
  /** Optional authorized manual override (basis points). */
  overridePatientRateBps?: number;
  overrideReason?: string;
  canOverride?: boolean;
}

export interface ContractCalculationBreakdown {
  originalSubtotalMinor: number;
  appliedDiscountMinor: number;
  eligibleInvoiceMinor: number;
  ineligibleCategoryMinor: number;
  coverageLimitMinor: number | null;
  coveredAmountMinor: number;
  excessAmountMinor: number;
  appliedPatientRateBps: number;
  appliedInstitutionRateBps: number;
  contractualPatientMinor: number;
  excessPatientMinor: number;
  patientContributionMinor: number;
  institutionContributionMinor: number;
  overridden: boolean;
  ruleId: string;
  ruleVersion: number;
  allowCustomerDiscounts: boolean;
}

export type ContractCalculationResult =
  | { ok: true; breakdown: ContractCalculationBreakdown }
  | { ok: false; error: string };

/**
 * Pure, deterministic medical contract co-payment calculation engine.
 * Calculation sequence:
 * 1. Original subtotal
 * 2. Eligible discounts (ONLY if allowed by institution & rule; never double-applied)
 * 3. Net eligible invoice amount
 * 4. Optional product/category eligibility filtering
 * 5. Coverage ceiling & excess cash calculation
 * 6. Patient contribution (contractual + cash-only excess + ineligible items)
 * 7. Institution contribution = eligibleInvoiceMinor - patientContributionMinor
 *
 * Invariant guaranteed on every result:
 *   patientContributionMinor + institutionContributionMinor === eligibleInvoiceMinor
 */
export function calculateContractInvoice(input: ContractCalculationInput): ContractCalculationResult {
  const { institution, rule, invoiceDate } = input;

  if (!isValidIsoDate(invoiceDate)) {
    return { ok: false, error: 'Invalid invoice date.' };
  }
  if (institution.status !== 'active') {
    return { ok: false, error: `Contract with ${institution.nameEn} is not active (status: ${institution.status}).` };
  }
  if (invoiceDate < institution.startDate) {
    return { ok: false, error: `Contract with ${institution.nameEn} has not started yet (starts ${institution.startDate}).` };
  }
  if (invoiceDate > institution.endDate) {
    return { ok: false, error: `Contract with ${institution.nameEn} expired on ${institution.endDate}.` };
  }
  if (!rule) {
    return { ok: false, error: `No active rule found for ${institution.nameEn} on ${invoiceDate}.` };
  }
  if (!rule.isActive) {
    return { ok: false, error: 'Selected contract rule is inactive.' };
  }
  if (rule.institutionId !== institution.id) {
    return { ok: false, error: 'Contract rule does not belong to the selected institution.' };
  }
  const ruleCheck = validateContractRule(rule);
  if (!ruleCheck.valid) {
    return { ok: false, error: ruleCheck.errors[0] };
  }
  if (invoiceDate < rule.effectiveFrom || (rule.effectiveTo !== null && invoiceDate > rule.effectiveTo)) {
    return { ok: false, error: 'Contract rule is outside its effective date range.' };
  }

  if (!Number.isSafeInteger(input.subtotalMinor) || input.subtotalMinor <= 0) {
    return { ok: false, error: 'Invoice subtotal must be a positive integer in minor units.' };
  }

  const requestedDiscountMinor = input.requestedDiscountMinor ?? 0;
  if (!Number.isSafeInteger(requestedDiscountMinor) || requestedDiscountMinor < 0) {
    return { ok: false, error: 'Discount must be a non-negative integer in minor units.' };
  }
  if (requestedDiscountMinor > input.subtotalMinor) {
    return { ok: false, error: 'Discount cannot exceed invoice subtotal.' };
  }

  // Discount policy: only applied if explicitly allowed by BOTH institution and rule
  const discountsAllowed = Boolean(institution.allowCustomerDiscounts && rule.allowCustomerDiscounts);
  const appliedDiscountMinor = discountsAllowed ? requestedDiscountMinor : 0;
  const eligibleInvoiceMinor = input.subtotalMinor - appliedDiscountMinor;

  if (eligibleInvoiceMinor <= 0) {
    return { ok: false, error: 'Net invoice amount after discount must be greater than zero.' };
  }

  // Check manual override authorization
  let appliedPatientRateBps = rule.patientRateBps;
  let appliedInstitutionRateBps = rule.institutionRateBps;
  let overridden = false;
  if (input.overridePatientRateBps !== undefined) {
    if (!input.canOverride) {
      return { ok: false, error: 'You do not have permission to override contract co-payment percentages.' };
    }
    if (!input.overrideReason || !input.overrideReason.trim()) {
      return { ok: false, error: 'An override reason is required when manually changing percentages.' };
    }
    if (
      !Number.isSafeInteger(input.overridePatientRateBps) ||
      input.overridePatientRateBps < 0 ||
      input.overridePatientRateBps > 10000
    ) {
      return { ok: false, error: 'Override patient percentage must be between 0% and 100%.' };
    }
    appliedPatientRateBps = input.overridePatientRateBps;
    appliedInstitutionRateBps = 10000 - appliedPatientRateBps;
    overridden = true;
  }

  // Optional category eligibility restriction
  let ineligibleCategoryMinor = 0;
  if (
    Array.isArray(rule.eligibleProductCategories) &&
    rule.eligibleProductCategories.length > 0 &&
    Array.isArray(input.items) &&
    input.items.length > 0
  ) {
    const allowedCats = new Set(rule.eligibleProductCategories.map((c) => c.trim().toLowerCase()));
    const rawIneligible = input.items
      .filter((it) => !it.category || !allowedCats.has(it.category.trim().toLowerCase()))
      .reduce((s, it) => s + Math.max(0, it.lineTotalMinor), 0);
    // Scale proportionally when discount is applied so ineligible items never cause negative covered amount
    ineligibleCategoryMinor =
      appliedDiscountMinor > 0 && input.subtotalMinor > 0
        ? Math.min(
            eligibleInvoiceMinor,
            Number((BigInt(rawIneligible) * BigInt(eligibleInvoiceMinor) + BigInt(Math.floor(input.subtotalMinor / 2))) / BigInt(input.subtotalMinor)),
          )
        : Math.min(eligibleInvoiceMinor, rawIneligible);
  }

  const eligibleAfterCategoryMinor = eligibleInvoiceMinor - ineligibleCategoryMinor;

  // Coverage limit / ceiling formula
  const coverageLimitMinor = rule.coverageLimitMinor;
  const coveredAmountMinor =
    coverageLimitMinor !== null
      ? Math.min(eligibleAfterCategoryMinor, coverageLimitMinor)
      : eligibleAfterCategoryMinor;
  const excessAmountMinor =
    coverageLimitMinor !== null
      ? Math.max(0, eligibleAfterCategoryMinor - coverageLimitMinor)
      : 0;

  let contractualPatientMinor = mulBpsHalfUp(coveredAmountMinor, appliedPatientRateBps);
  if (rule.maxPatientContributionMinor !== null) {
    contractualPatientMinor = Math.min(contractualPatientMinor, rule.maxPatientContributionMinor);
  }

  const excessPatientMinor = rule.excessPaidByPatient ? excessAmountMinor : 0;

  const patientContributionMinor = Math.min(
    eligibleInvoiceMinor,
    contractualPatientMinor + excessPatientMinor + ineligibleCategoryMinor,
  );
  // Guarantee invariant: patientContribution + institutionContribution === eligibleInvoiceMinor
  const institutionContributionMinor = eligibleInvoiceMinor - patientContributionMinor;

  return {
    ok: true,
    breakdown: {
      originalSubtotalMinor: input.subtotalMinor,
      appliedDiscountMinor,
      eligibleInvoiceMinor,
      ineligibleCategoryMinor,
      coverageLimitMinor,
      coveredAmountMinor,
      excessAmountMinor,
      appliedPatientRateBps,
      appliedInstitutionRateBps,
      contractualPatientMinor,
      excessPatientMinor,
      patientContributionMinor,
      institutionContributionMinor,
      overridden,
      ruleId: rule.id,
      ruleVersion: rule.version,
      allowCustomerDiscounts: discountsAllowed,
    },
  };
}

/** Pure helper validating batch claim submission eligibility (blocks duplicates & cancelled/rejected/paid claims). */
export function validateClaimSubmissionSelection(
  claims: MedicalClaim[],
  institutionId: string,
  selectedClaimIds: string[],
): { ok: true; selectedClaims: MedicalClaim[]; totalMinor: number } | { ok: false; error: string } {
  const uniqueIds = Array.from(new Set(selectedClaimIds));
  if (uniqueIds.length === 0) {
    return { ok: false, error: 'Select at least one unsubmitted claim.' };
  }
  const selectedClaims: MedicalClaim[] = [];
  for (const id of uniqueIds) {
    const claim = claims.find((c) => c.id === id);
    if (!claim) return { ok: false, error: `Claim ${id} not found.` };
    if (claim.institutionId !== institutionId) {
      return { ok: false, error: `Claim ${claim.claimNumber} belongs to a different institution.` };
    }
    if (claim.status !== 'not_submitted' || claim.submissionId !== null) {
      return {
        ok: false,
        error: `Claim ${claim.claimNumber} cannot be submitted again (status: ${claim.status}).`,
      };
    }
    if (claim.remainingBalanceMinor <= 0) {
      return { ok: false, error: `Claim ${claim.claimNumber} has zero remaining balance.` };
    }
    selectedClaims.push(claim);
  }
  const totalMinor = selectedClaims.reduce((s, c) => s + c.remainingBalanceMinor, 0);
  return { ok: true, selectedClaims, totalMinor };
}

/** Pure helper computing updated claim balance & status after a receipt payment. */
export function computeClaimAfterPayment(
  claim: Pick<MedicalClaim, 'status' | 'institutionShareMinor' | 'paidAmountMinor' | 'rejectedAmountMinor' | 'remainingBalanceMinor'>,
  paymentAmountMinor: number,
):
  | { ok: true; paidAmountMinor: number; remainingBalanceMinor: number; status: MedicalClaimStatus }
  | { ok: false; error: string } {
  if (claim.status === 'cancelled' || claim.status === 'rejected' || claim.status === 'fully_paid') {
    return { ok: false, error: `Cannot record payment for a ${claim.status} claim.` };
  }
  if (!Number.isSafeInteger(paymentAmountMinor) || paymentAmountMinor <= 0) {
    return { ok: false, error: 'Payment amount must be greater than zero.' };
  }
  if (paymentAmountMinor > claim.remainingBalanceMinor) {
    return { ok: false, error: 'Payment amount cannot exceed remaining receivable balance.' };
  }
  const nextPaid = claim.paidAmountMinor + paymentAmountMinor;
  const nextRemaining = Math.max(0, claim.institutionShareMinor - nextPaid - claim.rejectedAmountMinor);
  const nextStatus: MedicalClaimStatus = nextRemaining === 0 ? 'fully_paid' : 'partially_paid';
  return {
    ok: true,
    paidAmountMinor: nextPaid,
    remainingBalanceMinor: nextRemaining,
    status: nextStatus,
  };
}
