import { computeAuditHash, hashEmployeePin, nativeAuditAppend } from '../bridge/desktopBridge';
import {
  hashPasswordWithRandomSalt,
  USERNAME_REGEX,
  validateAdminPassword,
  verifyPasswordPbkdf2,
} from './adminAuthStore';
import { ALL_PERMISSIONS } from './permissions';
import {
  AuditLogEntry,
  BankAccount,
  BankPaymentAppType,
  Branch,
  Cashbox,
  Customer,
  Employee,
  ErpState,
  ExpiryDateChangeRecord,
  InventoryBatch,
  JournalEntry,
  JournalLine,
  Language,
  Organization,
  PackagingUnitConfig,
  PaymentVoucher,
  PermissionId,
  Prescription,
  Product,
  PurchaseInvoice,
  PurchaseReturn,
  RoleId,
  SaleInvoice,
  SaleInvoiceLine,
  StockMovement,
  Supplier,
  SyncOutboxEvent,
} from '../types/erp';
import {
  allocateMinorTotalAcrossSlices,
  findProductUnit,
  validatePackagingUnits,
} from './packagingUnitsHelper';
import {
  BeneficiaryType,
  ContractInvoiceSnapshot,
  InvoicePaymentEntry,
  MedicalClaim,
  MedicalClaimPayment,
  MedicalClaimSubmission,
  MedicalContractRule,
  MedicalInstitution,
} from '../types/erp';
import {
  PaymentSplitInput,
  validateAndResolvePayments,
} from './paymentsHelper';
import {
  calculateContractInvoice,
  computeClaimAfterPayment,
  detectRuleConflicts,
  isValidIsoDate,
  resolveApplicableRule,
  validateBeneficiaryInput,
  validateClaimSubmissionSelection,
  validateContractRule,
} from './medicalContractsEngine';
import {
  buildMedicalReceivableAccount,
  createDefaultMedicalContractsForOrg,
  MEDICAL_RECEIVABLE_GL_CODE,
} from './medicalContractsSeed';
import { createCleanProductionErpState, ERP_SCHEMA_VERSION } from './seedData';

const STORE_KEY = 'pharmacy_chain_erp_mvp_store_v1';
const PRE_MIGRATION_BACKUP_KEY = 'pharmacy_chain_erp_backup_v1';

export function localTodayIso(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function resolveDefaultLocationId(state: ErpState, orgId?: string): string {
  const configured = state.features?.defaultLocationId;
  if (configured && state.branches.some((b) => b.id === configured && (!orgId || b.orgId === orgId))) {
    return configured;
  }
  const firstActive = state.branches.find((b) => (!orgId || b.orgId === orgId) && b.isActive);
  return firstActive?.id ?? state.branches.find((b) => !orgId || b.orgId === orgId)?.id ?? state.branches[0]?.id ?? 'br-main-01';
}

export function isMultiBranchEnabled(state: ErpState): boolean {
  return Boolean(state.features?.multiBranchEnabled);
}

/**
 * Safely migrates v1/v2 state snapshots to v3 without deleting any business records,
 * employees, accounting entries, inventory batches, or audit history.
 * Non-destructively adds GL account 1120 and default configurable medical contract institutions
 * ONLY when an organization does not yet have any medical institutions configured.
 */
export function migrateErpStateToLatest(parsed: ErpState): ErpState {
  const firstOrg = parsed.organizations[0];
  const defaultLoc = resolveDefaultLocationId(parsed, firstOrg?.id);
  const existingFeatures = parsed.features;
  const nowIso = new Date().toISOString();

  const accounts = [...parsed.accounts];
  const medicalInstitutions = Array.isArray(parsed.medicalInstitutions)
    ? [...parsed.medicalInstitutions]
    : [];
  const medicalContractRules = Array.isArray(parsed.medicalContractRules)
    ? [...parsed.medicalContractRules]
    : [];

  const isUpgradingFromLegacySchema = typeof parsed.schemaVersion === 'number' && parsed.schemaVersion < ERP_SCHEMA_VERSION;
  for (const org of parsed.organizations) {
    const has1120 = accounts.some((a) => a.orgId === org.id && a.code === MEDICAL_RECEIVABLE_GL_CODE);
    if (!has1120) {
      accounts.push(buildMedicalReceivableAccount(org.id));
    }
    // Only auto-provision legacy contract presets when upgrading an older v1/v2 database.
    // Clean V1.0.0 production installs (schemaVersion 3) remain completely empty until configured.
    if (isUpgradingFromLegacySchema) {
      const orgHasInstitutions = medicalInstitutions.some((i) => i.orgId === org.id);
      if (!orgHasInstitutions) {
        const seeded = createDefaultMedicalContractsForOrg(org.id, 'migration-v3', nowIso);
        medicalInstitutions.push(...seeded.institutions);
        medicalContractRules.push(...seeded.rules);
      }
    }
  }

  return {
    ...parsed,
    schemaVersion: ERP_SCHEMA_VERSION,
    accounts,
    features: {
      multiBranchEnabled:
        typeof existingFeatures?.multiBranchEnabled === 'boolean'
          ? existingFeatures.multiBranchEnabled
          : false,
      defaultLocationId:
        typeof existingFeatures?.defaultLocationId === 'string' && existingFeatures.defaultLocationId
          ? existingFeatures.defaultLocationId
          : defaultLoc,
      updatedAt: existingFeatures?.updatedAt ?? nowIso,
      updatedBy: existingFeatures?.updatedBy ?? 'migration-v3',
    },
    purchaseReturns: Array.isArray(parsed.purchaseReturns) ? parsed.purchaseReturns : [],
    salesReturns: Array.isArray(parsed.salesReturns) ? parsed.salesReturns : [],
    branchTransfers: Array.isArray(parsed.branchTransfers) ? parsed.branchTransfers : [],
    shiftHistory: Array.isArray(parsed.shiftHistory) ? parsed.shiftHistory : [],
    vouchers: Array.isArray(parsed.vouchers) ? parsed.vouchers : [],
    exchangeRates: Array.isArray(parsed.exchangeRates) ? parsed.exchangeRates : [],
    medicalInstitutions,
    medicalContractRules,
    medicalClaims: Array.isArray(parsed.medicalClaims) ? parsed.medicalClaims : [],
    medicalClaimSubmissions: Array.isArray(parsed.medicalClaimSubmissions) ? parsed.medicalClaimSubmissions : [],
    medicalClaimPayments: Array.isArray(parsed.medicalClaimPayments) ? parsed.medicalClaimPayments : [],
    claimSeq: typeof parsed.claimSeq === 'number' && parsed.claimSeq >= 1 ? parsed.claimSeq : 1,
  };
}

const LEGACY_DEMO_ORG_IDS = new Set(['org-nile', 'org-redsea']);
const LEGACY_DEMO_GENESIS_HASH = 'a4f89d2031bc7e5482d09c44fe1b3891';

/**
 * Conservatively identifies an UNMODIFIED pre-V1.0.0 demo snapshot left in localStorage.
 * Returns false if ANY real organization, employee, product, customer, supplier, bank,
 * journal, or operational transaction exists, guaranteeing live pharmacy records are never wiped.
 */
export function isUntouchedLegacyDemoState(parsed: ErpState): boolean {
  if (!parsed || !Array.isArray(parsed.auditLogs) || !Array.isArray(parsed.organizations)) {
    return false;
  }
  const hasGenesisDemoSeed = parsed.auditLogs.some(
    (a) => a.id === 'aud-genesis' && a.action === 'SYSTEM_SEED' && a.entryHash === LEGACY_DEMO_GENESIS_HASH,
  );
  if (!hasGenesisDemoSeed) return false;

  if (parsed.organizations.length === 0 || !parsed.organizations.every((o) => LEGACY_DEMO_ORG_IDS.has(o.id))) {
    return false;
  }
  if ((parsed.sales?.length ?? 0) > 0) return false;
  if ((parsed.purchases?.length ?? 0) > 0) return false;
  if ((parsed.salesReturns?.length ?? 0) > 0) return false;
  if ((parsed.purchaseReturns?.length ?? 0) > 0) return false;
  if ((parsed.vouchers?.length ?? 0) > 0) return false;
  if ((parsed.branchTransfers?.length ?? 0) > 0) return false;
  if ((parsed.shiftHistory?.length ?? 0) > 0) return false;
  if ((parsed.medicalClaims?.length ?? 0) > 0) return false;
  if ((parsed.medicalClaimSubmissions?.length ?? 0) > 0) return false;
  if ((parsed.medicalClaimPayments?.length ?? 0) > 0) return false;

  if (!parsed.employees.every((e) => /^emp-[1-6]$/.test(e.id))) return false;
  if (!parsed.products.every((p) => /^prd-(?:[1-6]|r1)$/.test(p.id))) return false;
  if (!parsed.customers.every((c) => /^cus-[12]$/.test(c.id))) return false;
  if (!parsed.suppliers.every((s) => /^sup-(?:[12]|r1)$/.test(s.id))) return false;
  if (!parsed.banks.every((b) => /^bnk-[12]$/.test(b.id))) return false;
  if (!parsed.journals.every((j) => j.id === 'je-open-1' || j.id === 'je-open-r1')) return false;

  return true;
}

export function loadErpState(): ErpState {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return createCleanProductionErpState();
    const parsed = JSON.parse(raw) as ErpState;
    if (
      !parsed ||
      (parsed.schemaVersion !== 1 && parsed.schemaVersion !== 2 && parsed.schemaVersion !== ERP_SCHEMA_VERSION) ||
      !Array.isArray(parsed.organizations) ||
      parsed.organizations.length === 0 ||
      !Array.isArray(parsed.branches) ||
      parsed.branches.length === 0 ||
      !Array.isArray(parsed.employees) ||
      !Array.isArray(parsed.products) ||
      !Array.isArray(parsed.batches) ||
      !Array.isArray(parsed.accounts) ||
      !Array.isArray(parsed.journals) ||
      !Array.isArray(parsed.cashboxes) ||
      !Array.isArray(parsed.auditLogs)
    ) {
      return createCleanProductionErpState();
    }
    if (isUntouchedLegacyDemoState(parsed)) {
      const clean = createCleanProductionErpState();
      saveErpState(clean);
      try {
        localStorage.removeItem(PRE_MIGRATION_BACKUP_KEY);
      } catch {
        // Ignore storage errors
      }
      return clean;
    }
    if (parsed.schemaVersion < ERP_SCHEMA_VERSION) {
      try {
        // Keep a pre-migration rollback snapshot before upgrading in place
        if (!localStorage.getItem(PRE_MIGRATION_BACKUP_KEY)) {
          localStorage.setItem(PRE_MIGRATION_BACKUP_KEY, raw);
        }
      } catch {
        // Ignore quota errors on optional backup snapshot
      }
      const migrated = migrateErpStateToLatest(parsed);
      saveErpState(migrated);
      return migrated;
    }
    return migrateErpStateToLatest(parsed);
  } catch {
    return createCleanProductionErpState();
  }
}

export function saveErpState(state: ErpState): void {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota restrictions
  }
}

function makeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now().toString(36)}-${rand}`;
}

export function computeAccountBalanceMinor(
  state: ErpState,
  accountId: string
): { debitMinor: number; creditMinor: number; netMinor: number } {
  let debitMinor = 0;
  let creditMinor = 0;
  for (const je of state.journals) {
    for (const line of je.lines) {
      if (line.accountId === accountId) {
        debitMinor += line.debitMinor;
        creditMinor += line.creditMinor;
      }
    }
  }
  const acc = state.accounts.find((a) => a.id === accountId);
  const isDebitNormal = acc?.type === 'asset' || acc?.type === 'expense';
  return {
    debitMinor,
    creditMinor,
    netMinor: isDebitNormal ? debitMinor - creditMinor : creditMinor - debitMinor,
  };
}

export function findAccountByCode(state: ErpState, orgId: string, code: string): string {
  return (
    state.accounts.find((a) => a.orgId === orgId && a.code === code)?.id ??
    state.accounts.find((a) => a.orgId === orgId)?.id ??
    'acc-1010'
  );
}

async function appendAuditAndOutbox(
  state: ErpState,
  params: {
    orgId: string;
    branchId: string;
    actor: string;
    action: string;
    resourceType: string;
    resourceId: string;
    summary: string;
    eventType: string;
  }
): Promise<{ audit: AuditLogEntry; outboxEvent: SyncOutboxEvent }> {
  const createdAt = new Date().toISOString();
  const prevHash = state.auditLogs[0]?.entryHash ?? 'GENESIS';
  const id = makeId('aud');
  const entryHash = await computeAuditHash(
    `${prevHash}|${id}|${params.orgId}|${params.branchId}|${params.actor}|${params.action}|${params.resourceType}|${params.resourceId}|${params.summary}|${createdAt}`
  );

  const audit: AuditLogEntry = {
    id,
    orgId: params.orgId,
    branchId: params.branchId,
    actor: params.actor,
    action: params.action,
    resourceType: params.resourceType,
    resourceId: params.resourceId,
    summary: params.summary,
    prevHash,
    entryHash: entryHash.slice(0, 32),
    createdAt,
  };

  // Forward to native Rust SQLite audit log if running inside Tauri v2
  void nativeAuditAppend({
    organization_id: params.orgId,
    branch_id: params.branchId,
    actor_user_id: params.actor,
    action: params.action,
    resource_type: params.resourceType,
    resource_id: params.resourceId,
    summary: params.summary,
  });

  const eventId = makeId('evt');
  const outboxEvent: SyncOutboxEvent = {
    eventId,
    idempotencyKey: `${params.branchId}-${params.eventType}-${eventId}`,
    orgId: params.orgId,
    branchId: params.branchId,
    eventType: params.eventType,
    summary: params.summary,
    status: 'pending',
    attempts: 0,
    createdAt,
  };

  return { audit, outboxEvent };
}

export interface SaleContractCheckoutInput {
  institutionId: string;
  beneficiaryCode: string;
  beneficiaryName: string;
  beneficiaryType?: BeneficiaryType | '';
  relationship?: 'same_person' | 'first_degree_relative' | '' | null;
  prescriptionNo?: string;
  overridePatientRateBps?: number;
  overrideReason?: string;
  canOverride?: boolean;
  canInvoiceContract?: boolean;
}

export async function postSaleTransaction(
  state: ErpState,
  input: {
    orgId: string;
    branchId: string;
    actor: string;
    customerId: string | null;
    paymentMethod: 'cash' | 'bank' | 'credit';
    bankId?: string | null;
    bankReferenceNo?: string | null;
    payments?: PaymentSplitInput[];
    items: {
      productId: string;
      /** Quantity in selected packaging unit (defaults to base units when no unitId/conversionFactor provided). */
      qty: number;
      unitId?: string;
      unitName?: string;
      conversionFactor?: number;
      unitSalePriceMinor?: number;
    }[];
    prescriptionId?: string | null;
    invoiceType?: 'cash' | 'medical_contract';
    requestedDiscountMinor?: number;
    notes?: string;
    internalNote?: string;
    contract?: SaleContractCheckoutInput;
  }
): Promise<{ ok: true; state: ErpState; invoice: SaleInvoice } | { ok: false; error: string }> {
  if (input.items.length === 0) return { ok: false, error: 'Cart is empty' };

  const updatedBatches = state.batches.map((b) => ({ ...b }));
  const newMovements: StockMovement[] = [];
  const invoiceLines: SaleInvoiceLine[] = [];
  let totalMinor = 0;
  let totalCostMinor = 0;
  const createdAt = new Date().toISOString();
  const receiptNo = `RCP-${state.branches.find((b) => b.id === input.branchId)?.code ?? 'BR'}-${String(
    state.receiptSeq
  ).padStart(5, '0')}`;

  const todayIso = localTodayIso();

  // Tenant-scoped customer & prescription validation
  const customer = input.customerId
    ? state.customers.find((c) => c.id === input.customerId && c.orgId === input.orgId)
    : undefined;
  if (input.customerId && !customer) {
    return { ok: false, error: 'Customer not found in this organization' };
  }
  if (input.paymentMethod === 'credit' && !customer && !(input.payments && input.payments.length > 0)) {
    return { ok: false, error: 'A valid organization customer is required for credit sales' };
  }
  if (input.prescriptionId) {
    const rx = state.prescriptions.find((r) => r.id === input.prescriptionId && r.orgId === input.orgId);
    if (!rx) return { ok: false, error: 'Prescription not found in this organization' };
    if (rx.status === 'dispensed') return { ok: false, error: 'Prescription has already been dispensed' };
  }

  // FEFO batch allocation across non-expired branch stock only (all inventory tracked in smallest base unit)
  for (const item of input.items) {
    const reqUnitQty = Math.trunc(item.qty);
    if (!Number.isFinite(item.qty) || reqUnitQty <= 0 || reqUnitQty !== item.qty) {
      return { ok: false, error: 'Quantity must be a positive whole number' };
    }
    const product = state.products.find((p) => p.id === item.productId && p.orgId === input.orgId);
    if (!product) return { ok: false, error: 'Product not found in organization catalog' };

    // Authoritatively resolve packaging unit from product definition (prevents client price tampering)
    const matchedPkgUnit = item.unitId
      ? findProductUnit(product, item.unitId, item.unitName)
      : item.unitName && item.conversionFactor && item.conversionFactor > 1
        ? findProductUnit(product, undefined, item.unitName)
        : undefined;
    const isPackagedLine = Boolean(matchedPkgUnit || item.unitId || (item.conversionFactor && item.conversionFactor > 1));
    const conversionFactor = matchedPkgUnit
      ? Math.max(1, Math.trunc(matchedPkgUnit.multiplier))
      : Math.max(1, Math.trunc(item.conversionFactor ?? 1));
    const resolvedUnitName = matchedPkgUnit
      ? (matchedPkgUnit.nameAr || matchedPkgUnit.name)
      : item.unitName;
    const resolvedUnitId = matchedPkgUnit?.id ?? item.unitId;
    const unitSalePriceMinor = matchedPkgUnit
      ? Math.max(0, Math.round(matchedPkgUnit.salePriceMinor))
      : isPackagedLine && typeof item.unitSalePriceMinor === 'number' && item.unitSalePriceMinor >= 0
        ? Math.round(item.unitSalePriceMinor)
        : product.salePriceMinor;

    const reqBaseQty = reqUnitQty * conversionFactor;

    const allBranchBatches = updatedBatches.filter(
      (b) => b.orgId === input.orgId && b.branchId === input.branchId && b.productId === product.id && b.qty > 0
    );
    const eligibleBatches = allBranchBatches
      .filter((b) => b.expiryDate >= todayIso)
      .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));
    const expiredQty = allBranchBatches
      .filter((b) => b.expiryDate < todayIso)
      .reduce((sum, b) => sum + b.qty, 0);

    const available = eligibleBatches.reduce((sum, b) => sum + b.qty, 0);
    if (available < reqBaseQty) {
      const availLabel = conversionFactor > 1
        ? `${Math.floor(available / conversionFactor)} ${resolvedUnitName ?? ''} (${available} base)`
        : `${available}`;
      const reqLabel = conversionFactor > 1
        ? `${reqUnitQty} ${resolvedUnitName ?? ''} (${reqBaseQty} base)`
        : `${reqBaseQty}`;
      return {
        ok: false,
        error:
          expiredQty > 0
            ? `Insufficient valid (non-expired) stock for ${product.tradeNameEn}: ${availLabel} sellable, ${expiredQty} expired (blocked for patient safety)`
            : `Insufficient stock for ${product.tradeNameEn} (${availLabel} available, ${reqLabel} requested)`,
      };
    }

    const slices: { batch: InventoryBatch; takeBase: number }[] = [];
    let remainingBase = reqBaseQty;
    for (const batch of eligibleBatches) {
      if (remainingBase <= 0) break;
      const takeBase = Math.min(batch.qty, remainingBase);
      batch.qty -= takeBase;
      remainingBase -= takeBase;
      slices.push({ batch, takeBase });
    }

    // Exact integer minor-unit line total distributed across FEFO slices with zero rounding drift
    const fullLineTotalMinor = reqUnitQty * unitSalePriceMinor;
    const allocatedTotals = allocateMinorTotalAcrossSlices(
      fullLineTotalMinor,
      slices.map((s) => s.takeBase),
    );

    for (let sIdx = 0; sIdx < slices.length; sIdx++) {
      const { batch, takeBase } = slices[sIdx];
      const sliceTotalMinor = allocatedTotals[sIdx];
      const exactSliceUnitQty =
        takeBase % conversionFactor === 0 ? takeBase / conversionFactor : undefined;

      totalMinor += sliceTotalMinor;
      totalCostMinor += takeBase * batch.unitCostMinor;

      invoiceLines.push({
        productId: product.id,
        productName: product.tradeNameAr,
        batchId: batch.id,
        lotNumber: batch.lotNumber,
        qty: takeBase,
        unitPriceMinor: Math.round(sliceTotalMinor / takeBase),
        unitCostMinor: batch.unitCostMinor,
        lineTotalMinor: sliceTotalMinor,
        ...(isPackagedLine
          ? {
              unitId: resolvedUnitId,
              unitName: resolvedUnitName,
              unitQty: slices.length === 1 ? reqUnitQty : exactSliceUnitQty,
              conversionFactor,
              unitSalePriceMinor,
            }
          : {}),
      });

      newMovements.push({
        id: makeId('mov'),
        orgId: input.orgId,
        branchId: input.branchId,
        batchId: batch.id,
        productId: product.id,
        type: 'sale',
        qtyDelta: -takeBase,
        refDoc: receiptNo,
        note: isPackagedLine && resolvedUnitName
          ? `POS sale (${input.paymentMethod}) — ${slices.length === 1 ? reqUnitQty : (exactSliceUnitQty ?? takeBase)} ${resolvedUnitName}${conversionFactor > 1 ? ` (=${takeBase} base)` : ''}`
          : `POS sale (${input.paymentMethod})`,
        createdBy: input.actor,
        createdAt,
        ...(isPackagedLine
          ? {
              unitName: resolvedUnitName,
              unitQty: slices.length === 1 ? reqUnitQty : exactSliceUnitQty,
              conversionFactor,
            }
          : {}),
      });
    }
  }

  const subtotalMinor = totalMinor;
  const requestedDiscountMinor = Math.max(0, Math.round(input.requestedDiscountMinor ?? 0));
  const isContract = input.invoiceType === 'medical_contract';

  let finalTotalMinor = subtotalMinor;
  let appliedDiscountMinor = 0;
  let contractSnapshot: ContractInvoiceSnapshot | undefined;
  let newClaim: MedicalClaim | undefined;
  let patientChargeMinor = subtotalMinor;
  let institutionChargeMinor = 0;
  let nextClaimSeq = state.claimSeq ?? 1;

  const jeId = makeId('je');
  const invoiceId = makeId('inv');

  if (isContract) {
    if (!input.contract) {
      return { ok: false, error: 'Medical contract details are required for contract invoices.' };
    }
    if (input.contract.canInvoiceContract === false) {
      return { ok: false, error: 'You do not have permission to issue medical contract invoices.' };
    }
    const inst = (state.medicalInstitutions ?? []).find(
      (i) => i.id === input.contract!.institutionId && i.orgId === input.orgId,
    );
    if (!inst) {
      return { ok: false, error: 'Selected medical contract institution not found.' };
    }
    const benCheck = validateBeneficiaryInput(inst, {
      beneficiaryCode: input.contract.beneficiaryCode ?? '',
      beneficiaryName: input.contract.beneficiaryName ?? '',
      beneficiaryType: input.contract.beneficiaryType ?? '',
      relationship: input.contract.relationship ?? null,
    });
    if (!benCheck.ok) {
      return { ok: false, error: benCheck.error };
    }
    const orgRules = (state.medicalContractRules ?? []).filter((r) => r.orgId === input.orgId);
    const rule = resolveApplicableRule(orgRules, inst.id, todayIso, benCheck.beneficiaryType);
    const lineCategoryAmounts = invoiceLines.map((ln) => {
      const prd = state.products.find((p) => p.id === ln.productId);
      return { category: prd?.category, lineTotalMinor: ln.lineTotalMinor };
    });
    const calc = calculateContractInvoice({
      institution: inst,
      rule,
      invoiceDate: todayIso,
      subtotalMinor,
      requestedDiscountMinor,
      beneficiaryType: benCheck.beneficiaryType,
      items: lineCategoryAmounts,
      overridePatientRateBps: input.contract.overridePatientRateBps,
      overrideReason: input.contract.overrideReason,
      canOverride: Boolean(input.contract.canOverride),
    });
    if (!calc.ok) {
      return { ok: false, error: calc.error };
    }
    const b = calc.breakdown;
    appliedDiscountMinor = b.appliedDiscountMinor;
    finalTotalMinor = b.eligibleInvoiceMinor;
    patientChargeMinor = b.patientContributionMinor;
    institutionChargeMinor = b.institutionContributionMinor;

    contractSnapshot = {
      institutionId: inst.id,
      institutionCode: inst.code,
      institutionNameAr: inst.nameAr,
      institutionNameEn: inst.nameEn,
      contractNumber: inst.contractNumber,
      ruleId: b.ruleId,
      ruleVersion: b.ruleVersion,
      beneficiaryCode: input.contract.beneficiaryCode.trim(),
      beneficiaryName: input.contract.beneficiaryName.trim(),
      beneficiaryType: benCheck.beneficiaryType,
      relationship: benCheck.relationship,
      originalSubtotalMinor: b.originalSubtotalMinor,
      appliedDiscountMinor: b.appliedDiscountMinor,
      eligibleInvoiceMinor: b.eligibleInvoiceMinor,
      coverageLimitMinor: b.coverageLimitMinor,
      coveredAmountMinor: b.coveredAmountMinor,
      excessAmountMinor: b.excessAmountMinor,
      appliedPatientRateBps: b.appliedPatientRateBps,
      appliedInstitutionRateBps: b.appliedInstitutionRateBps,
      contractualPatientMinor: b.contractualPatientMinor,
      excessPatientMinor: b.excessPatientMinor,
      patientContributionMinor: b.patientContributionMinor,
      institutionContributionMinor: b.institutionContributionMinor,
      actualPatientPaymentMinor: input.paymentMethod === 'credit' ? 0 : b.patientContributionMinor,
      patientPaymentMethod: input.paymentMethod,
      remainingPatientBalanceMinor: input.paymentMethod === 'credit' ? b.patientContributionMinor : 0,
      overridden: b.overridden,
      overrideReason: b.overridden ? input.contract.overrideReason?.trim() : undefined,
      overrideBy: b.overridden ? input.actor : undefined,
      status: 'finalized',
      finalizedAt: createdAt,
      finalizedBy: input.actor,
    };

    if (institutionChargeMinor > 0) {
      const claimNumber = `CLM-${inst.code}-${String(nextClaimSeq).padStart(5, '0')}`;
      nextClaimSeq += 1;
      newClaim = {
        id: makeId('clm'),
        orgId: input.orgId,
        branchId: input.branchId,
        claimNumber,
        invoiceId,
        receiptNo,
        invoiceDate: todayIso,
        institutionId: inst.id,
        institutionNameSnapshotAr: inst.nameAr,
        institutionNameSnapshotEn: inst.nameEn,
        contractNumberSnapshot: inst.contractNumber,
        ruleId: b.ruleId,
        ruleVersion: b.ruleVersion,
        beneficiaryCode: contractSnapshot.beneficiaryCode,
        beneficiaryName: contractSnapshot.beneficiaryName,
        beneficiaryType: contractSnapshot.beneficiaryType,
        invoiceTotalMinor: finalTotalMinor,
        patientShareMinor: patientChargeMinor,
        institutionShareMinor: institutionChargeMinor,
        paidAmountMinor: 0,
        rejectedAmountMinor: 0,
        remainingBalanceMinor: institutionChargeMinor,
        status: 'not_submitted',
        submissionId: null,
        submissionRefNo: null,
        submittedAt: null,
        rejectionReason: null,
        reclassifiedToAccountCode: null,
        journalEntryId: jeId,
        createdBy: input.actor,
        createdAt,
        updatedAt: createdAt,
      };
    }
  } else if (requestedDiscountMinor > 0) {
    if (requestedDiscountMinor >= subtotalMinor) {
      return { ok: false, error: 'Discount cannot equal or exceed invoice subtotal.' };
    }
    appliedDiscountMinor = requestedDiscountMinor;
    finalTotalMinor = subtotalMinor - appliedDiscountMinor;
    patientChargeMinor = finalTotalMinor;
  }

  // Validate and resolve single, mixed (cash + bank), or multi-bank payment lines
  const paymentCheck = validateAndResolvePayments({
    banks: state.banks,
    orgId: input.orgId,
    targetAmountMinor: patientChargeMinor,
    hasCustomer: Boolean(customer),
    defaultMethod: input.paymentMethod,
    defaultBankId: input.bankId,
    defaultReferenceNo: input.bankReferenceNo,
    splits: input.payments,
  });
  if (!paymentCheck.ok) {
    return { ok: false, error: paymentCheck.error };
  }
  const resolvedPayments = paymentCheck.lines;
  const creditPaymentMinor = resolvedPayments
    .filter((p) => p.paymentMethod === 'credit')
    .reduce((sum, p) => sum + p.amountMinor, 0);
  const actualPatientPaidMinor = resolvedPayments
    .filter((p) => p.paymentMethod !== 'credit')
    .reduce((sum, p) => sum + p.amountMinor, 0);

  if (contractSnapshot) {
    contractSnapshot.actualPatientPaymentMinor = actualPatientPaidMinor;
    contractSnapshot.remainingPatientBalanceMinor = creditPaymentMinor;
    if (resolvedPayments.length === 1) {
      contractSnapshot.patientPaymentMethod = resolvedPayments[0].paymentMethod;
    }
  }

  // Enforce customer credit limit on the exact credit portion (works for mixed payments too)
  if (
    creditPaymentMinor > 0 &&
    customer &&
    customer.creditLimitMinor > 0 &&
    customer.balanceMinor + creditPaymentMinor > customer.creditLimitMinor
  ) {
    return {
      ok: false,
      error: `Credit limit exceeded for ${customer.fullName} (limit ${(customer.creditLimitMinor / 100).toFixed(2)} SDG, current ${(customer.balanceMinor / 100).toFixed(2)} SDG)`,
    };
  }

  // Derive top-level summary paymentMethod without duplicating enum values
  const distinctMethods = new Set(resolvedPayments.map((p) => p.paymentMethod));
  const primaryPaymentMethod: 'cash' | 'bank' | 'credit' =
    resolvedPayments.length === 1
      ? resolvedPayments[0].paymentMethod
      : distinctMethods.has('bank')
        ? 'bank'
        : distinctMethods.has('cash')
          ? 'cash'
          : input.paymentMethod;
  const singleBankLine =
    resolvedPayments.length === 1 && resolvedPayments[0].paymentMethod === 'bank'
      ? resolvedPayments[0]
      : null;

  const paymentEntries: InvoicePaymentEntry[] = resolvedPayments.map((p) => ({
    id: makeId('pay'),
    orgId: input.orgId,
    branchId: input.branchId,
    invoiceId,
    paymentMethod: p.paymentMethod,
    bankId: p.bankId,
    bankNameSnapshot: p.bankNameSnapshot,
    amountMinor: p.amountMinor,
    currency: 'SDG',
    referenceNo: p.referenceNo,
    paymentDate: createdAt,
    createdBy: input.actor,
    status: 'posted',
  }));

  // Build balanced double-entry journal (each bank payment debits its own bank.glAccountId, never cashbox 1010)
  const entryNo = `JE-2026-${String(state.journalSeq).padStart(4, '0')}`;
  const jeLines: JournalLine[] = [];

  for (const p of resolvedPayments) {
    if (p.amountMinor <= 0) continue;
    if (p.paymentMethod === 'bank') {
      const bankAccId = p.glAccountId || findAccountByCode(state, input.orgId, '1020');
      jeLines.push({
        accountId: bankAccId,
        debitMinor: p.amountMinor,
        creditMinor: 0,
      });
    } else if (p.paymentMethod === 'cash') {
      jeLines.push({
        accountId: findAccountByCode(state, input.orgId, '1010'),
        debitMinor: p.amountMinor,
        creditMinor: 0,
      });
    } else {
      jeLines.push({
        accountId: findAccountByCode(state, input.orgId, '1100'),
        debitMinor: p.amountMinor,
        creditMinor: 0,
      });
    }
  }
  if (institutionChargeMinor > 0) {
    const instGlCode =
      (state.medicalInstitutions ?? []).find((i) => i.id === input.contract?.institutionId)?.receivableGlCode ??
      MEDICAL_RECEIVABLE_GL_CODE;
    jeLines.push({
      accountId: findAccountByCode(state, input.orgId, instGlCode),
      debitMinor: institutionChargeMinor,
      creditMinor: 0,
    });
  }
  jeLines.push({
    accountId: findAccountByCode(state, input.orgId, '4010'),
    debitMinor: 0,
    creditMinor: finalTotalMinor,
  });
  if (totalCostMinor > 0) {
    jeLines.push(
      { accountId: findAccountByCode(state, input.orgId, '5010'), debitMinor: totalCostMinor, creditMinor: 0 },
      { accountId: findAccountByCode(state, input.orgId, '1200'), debitMinor: 0, creditMinor: totalCostMinor }
    );
  }

  const totalDr = jeLines.reduce((s, l) => s + l.debitMinor, 0);
  const totalCr = jeLines.reduce((s, l) => s + l.creditMinor, 0);
  if (totalDr !== totalCr) {
    return { ok: false, error: `Accounting entry unbalanced (Dr ${totalDr} !== Cr ${totalCr}). Transaction aborted.` };
  }

  const journalEntry: JournalEntry = {
    id: jeId,
    orgId: input.orgId,
    branchId: input.branchId,
    entryNo,
    date: createdAt.slice(0, 10),
    description: isContract && contractSnapshot
      ? `Contract Sale ${receiptNo} — ${contractSnapshot.institutionNameEn} (Pt ${(patientChargeMinor / 100).toFixed(2)} / Inst ${(institutionChargeMinor / 100).toFixed(2)})`
      : `POS Receipt ${receiptNo} (${paymentEntries.length > 1 ? 'mixed' : primaryPaymentMethod})`,
    sourceType: 'sale',
    sourceId: receiptNo,
    status: 'posted',
    lines: jeLines,
    createdBy: input.actor,
    createdAt,
  };

  const invoice: SaleInvoice = {
    id: invoiceId,
    orgId: input.orgId,
    branchId: input.branchId,
    receiptNo,
    customerId: input.customerId,
    customerName: isContract && contractSnapshot
      ? contractSnapshot.beneficiaryName
      : (customer?.fullName ?? 'عميل نقدي'),
    paymentMethod: primaryPaymentMethod,
    bankId: singleBankLine?.bankId ?? null,
    bankReferenceNo: singleBankLine?.referenceNo ?? null,
    payments: paymentEntries,
    invoiceType: isContract ? 'medical_contract' : 'cash',
    subtotalMinor,
    discountMinor: appliedDiscountMinor,
    currency: 'SDG',
    totalMinor: finalTotalMinor,
    lines: invoiceLines,
    journalEntryId: jeId,
    contractSnapshot,
    notes: input.notes?.trim() || undefined,
    internalNote: input.internalNote?.trim() || undefined,
    createdBy: input.actor,
    createdAt,
  };

  const updatedCustomers =
    creditPaymentMinor > 0 && input.customerId
      ? state.customers.map((c) =>
          c.id === input.customerId && c.orgId === input.orgId
            ? { ...c, balanceMinor: c.balanceMinor + creditPaymentMinor }
            : c
        )
      : state.customers;

  const updatedPrescriptions = input.prescriptionId
    ? state.prescriptions.map((rx) =>
        rx.id === input.prescriptionId && rx.orgId === input.orgId
          ? { ...rx, status: 'dispensed' as const }
          : rx
      )
    : state.prescriptions;

  const paymentSummaryLabel =
    paymentEntries.length > 1
      ? `mixed:${paymentEntries.map((p) => `${p.paymentMethod}${p.bankId ? `(${p.bankId})` : ''}=${(p.amountMinor / 100).toFixed(2)}`).join('+')}`
      : primaryPaymentMethod;

  const { audit, outboxEvent } = await appendAuditAndOutbox(state, {
    orgId: input.orgId,
    branchId: input.branchId,
    actor: input.actor,
    action: isContract
      ? (contractSnapshot?.overridden ? 'SALE_CONTRACT_OVERRIDE' : 'SALE_CONTRACT_POSTED')
      : 'SALE_POSTED',
    resourceType: 'sales_invoice',
    resourceId: receiptNo,
    summary: isContract && contractSnapshot
      ? `Contract sale ${receiptNo} (${contractSnapshot.institutionCode}, rule v${contractSnapshot.ruleVersion}, total ${(finalTotalMinor / 100).toFixed(2)}, pt ${(patientChargeMinor / 100).toFixed(2)}, inst ${(institutionChargeMinor / 100).toFixed(2)} SDG, pay=${paymentSummaryLabel}${contractSnapshot.overridden ? `, OVERRIDE: ${contractSnapshot.overrideReason}` : ''})`
      : `Posted sale ${receiptNo} (${(finalTotalMinor / 100).toFixed(2)} SDG, ${paymentSummaryLabel})`,
    eventType: isContract ? 'sale.contract_posted' : 'sale.posted',
  });

  const nextState: ErpState = {
    ...state,
    batches: updatedBatches,
    movements: [...newMovements, ...state.movements],
    sales: [invoice, ...state.sales],
    journals: [journalEntry, ...state.journals],
    customers: updatedCustomers,
    prescriptions: updatedPrescriptions,
    medicalClaims: newClaim ? [newClaim, ...(state.medicalClaims ?? [])] : (state.medicalClaims ?? []),
    auditLogs: [audit, ...state.auditLogs],
    outbox: [outboxEvent, ...state.outbox],
    receiptSeq: state.receiptSeq + 1,
    journalSeq: state.journalSeq + 1,
    claimSeq: nextClaimSeq,
  };

  return { ok: true, state: nextState, invoice };
}

export async function postPurchaseTransaction(
  state: ErpState,
  input: {
    orgId: string;
    branchId: string;
    actor: string;
    supplierId: string;
    productId: string;
    lotNumber: string;
    expiryDate: string;
    qty: number;
    unitCostMinor: number;
    paymentMethod: 'cash' | 'credit';
  }
): Promise<{ ok: true; state: ErpState } | { ok: false; error: string }> {
  if (input.qty <= 0 || input.unitCostMinor <= 0) {
    return { ok: false, error: 'Quantity and unit cost must be greater than zero' };
  }
  const product = state.products.find((p) => p.id === input.productId && p.orgId === input.orgId);
  if (!product) return { ok: false, error: 'Product not found' };

  const createdAt = new Date().toISOString();
  const invoiceNo = `PUR-2026-${String(state.purchaseSeq).padStart(4, '0')}`;
  const totalMinor = input.qty * input.unitCostMinor;
  const batchId = makeId('bat');

  const newBatch: InventoryBatch = {
    id: batchId,
    orgId: input.orgId,
    branchId: input.branchId,
    productId: input.productId,
    warehouse: 'Main Store',
    lotNumber: input.lotNumber.trim() || `LOT-${Date.now().toString().slice(-4)}`,
    expiryDate: input.expiryDate,
    qty: input.qty,
    unitCostMinor: input.unitCostMinor,
  };

  const movement: StockMovement = {
    id: makeId('mov'),
    orgId: input.orgId,
    branchId: input.branchId,
    batchId,
    productId: input.productId,
    type: 'purchase',
    qtyDelta: input.qty,
    refDoc: invoiceNo,
    note: `Supplier receipt ${invoiceNo}`,
    createdBy: input.actor,
    createdAt,
  };

  const jeId = makeId('je');
  const entryNo = `JE-2026-${String(state.journalSeq).padStart(4, '0')}`;
  const creditAccCode = input.paymentMethod === 'cash' ? '1010' : '2010';
  const je: JournalEntry = {
    id: jeId,
    orgId: input.orgId,
    branchId: input.branchId,
    entryNo,
    date: createdAt.slice(0, 10),
    description: `Purchase ${invoiceNo} — ${product.tradeNameEn}`,
    sourceType: 'purchase',
    sourceId: invoiceNo,
    status: 'posted',
    lines: [
      { accountId: findAccountByCode(state, input.orgId, '1200'), debitMinor: totalMinor, creditMinor: 0 },
      { accountId: findAccountByCode(state, input.orgId, creditAccCode), debitMinor: 0, creditMinor: totalMinor },
    ],
    createdBy: input.actor,
    createdAt,
  };

  const purchase: PurchaseInvoice = {
    id: makeId('pur'),
    orgId: input.orgId,
    branchId: input.branchId,
    invoiceNo,
    supplierId: input.supplierId,
    productId: input.productId,
    lotNumber: newBatch.lotNumber,
    expiryDate: input.expiryDate,
    qty: input.qty,
    unitCostMinor: input.unitCostMinor,
    totalMinor,
    paymentMethod: input.paymentMethod,
    journalEntryId: jeId,
    createdAt,
  };

  const updatedSuppliers =
    input.paymentMethod === 'credit'
      ? state.suppliers.map((s) =>
          s.id === input.supplierId ? { ...s, balanceMinor: s.balanceMinor + totalMinor } : s
        )
      : state.suppliers;

  const { audit, outboxEvent } = await appendAuditAndOutbox(state, {
    orgId: input.orgId,
    branchId: input.branchId,
    actor: input.actor,
    action: 'PURCHASE_POSTED',
    resourceType: 'purchase_invoice',
    resourceId: invoiceNo,
    summary: `Received ${input.qty} x ${product.tradeNameEn} (${invoiceNo})`,
    eventType: 'purchase.posted',
  });

  return {
    ok: true,
    state: {
      ...state,
      batches: [newBatch, ...state.batches],
      movements: [movement, ...state.movements],
      purchases: [purchase, ...state.purchases],
      journals: [je, ...state.journals],
      suppliers: updatedSuppliers,
      auditLogs: [audit, ...state.auditLogs],
      outbox: [outboxEvent, ...state.outbox],
      purchaseSeq: state.purchaseSeq + 1,
      journalSeq: state.journalSeq + 1,
    },
  };
}

export async function postBalancedJournal(
  state: ErpState,
  input: {
    orgId: string;
    branchId: string;
    actor: string;
    description: string;
    sourceType: JournalEntry['sourceType'];
    lines: JournalLine[];
  }
): Promise<{ ok: true; state: ErpState } | { ok: false; error: string }> {
  const debitTotal = input.lines.reduce((s, l) => s + l.debitMinor, 0);
  const creditTotal = input.lines.reduce((s, l) => s + l.creditMinor, 0);
  if (debitTotal <= 0 || debitTotal !== creditTotal) {
    return { ok: false, error: 'Double-entry invariant failed: Total debits must equal total credits' };
  }

  const createdAt = new Date().toISOString();
  const entryNo = `JE-2026-${String(state.journalSeq).padStart(4, '0')}`;
  const je: JournalEntry = {
    id: makeId('je'),
    orgId: input.orgId,
    branchId: input.branchId,
    entryNo,
    date: createdAt.slice(0, 10),
    description: input.description,
    sourceType: input.sourceType,
    sourceId: null,
    status: 'posted',
    lines: input.lines,
    createdBy: input.actor,
    createdAt,
  };

  const { audit, outboxEvent } = await appendAuditAndOutbox(state, {
    orgId: input.orgId,
    branchId: input.branchId,
    actor: input.actor,
    action: 'JOURNAL_POSTED',
    resourceType: 'journal_entry',
    resourceId: entryNo,
    summary: `Posted balanced journal ${entryNo}: ${input.description}`,
    eventType: 'journal.posted',
  });

  return {
    ok: true,
    state: {
      ...state,
      journals: [je, ...state.journals],
      auditLogs: [audit, ...state.auditLogs],
      outbox: [outboxEvent, ...state.outbox],
      journalSeq: state.journalSeq + 1,
    },
  };
}

export async function reverseJournalEntry(
  state: ErpState,
  input: { journalId: string; orgId: string; branchId: string; actor: string }
): Promise<{ ok: true; state: ErpState } | { ok: false; error: string }> {
  const orig = state.journals.find((j) => j.id === input.journalId && j.orgId === input.orgId);
  if (!orig) return { ok: false, error: 'Journal entry not found' };
  if (orig.status === 'reversed') return { ok: false, error: 'Journal entry is already reversed' };

  const createdAt = new Date().toISOString();
  const revNo = `JE-2026-${String(state.journalSeq).padStart(4, '0')}`;
  const revId = makeId('je');
  const revJe: JournalEntry = {
    id: revId,
    orgId: input.orgId,
    branchId: input.branchId,
    entryNo: revNo,
    date: createdAt.slice(0, 10),
    description: `Reversal of ${orig.entryNo}`,
    sourceType: 'reversal',
    sourceId: orig.id,
    status: 'posted',
    lines: orig.lines.map((l) => ({
      accountId: l.accountId,
      debitMinor: l.creditMinor,
      creditMinor: l.debitMinor,
    })),
    createdBy: input.actor,
    createdAt,
  };

  const { audit, outboxEvent } = await appendAuditAndOutbox(state, {
    orgId: input.orgId,
    branchId: input.branchId,
    actor: input.actor,
    action: 'JOURNAL_REVERSED',
    resourceType: 'journal_entry',
    resourceId: orig.entryNo,
    summary: `Reversed ${orig.entryNo} via ${revNo}`,
    eventType: 'journal.reversed',
  });

  return {
    ok: true,
    state: {
      ...state,
      journals: [
        revJe,
        ...state.journals.map((j) =>
          j.id === orig.id ? { ...j, status: 'reversed' as const, reversedById: revId } : j
        ),
      ],
      auditLogs: [audit, ...state.auditLogs],
      outbox: [outboxEvent, ...state.outbox],
      journalSeq: state.journalSeq + 1,
    },
  };
}

export async function addProduct(
  state: ErpState,
  input: Omit<Product, 'id' | 'version'> & { actor: string; branchId: string }
): Promise<ErpState> {
  const newProduct: Product = {
    id: makeId('prd'),
    orgId: input.orgId,
    sku: input.sku,
    tradeNameAr: input.tradeNameAr,
    tradeNameEn: input.tradeNameEn,
    genericName: input.genericName,
    category: input.category,
    unit: input.unit,
    barcode: input.barcode,
    altBarcodes: input.altBarcodes,
    internalCode: input.internalCode,
    baseUnitName: input.baseUnitName,
    defaultPurchaseUnitId: input.defaultPurchaseUnitId,
    defaultSaleUnitId: input.defaultSaleUnitId,
    packageUnits: input.packageUnits,
    dosageStrength: input.dosageStrength,
    dosageForm: input.dosageForm,
    packageSize: input.packageSize,
    manufacturer: input.manufacturer,
    notes: input.notes,
    salePriceMinor: input.salePriceMinor,
    costPriceMinor: input.costPriceMinor,
    reorderLevel: input.reorderLevel,
    requiresRx: input.requiresRx,
    version: 1,
  };
  const { audit, outboxEvent } = await appendAuditAndOutbox(state, {
    orgId: input.orgId,
    branchId: input.branchId,
    actor: input.actor,
    action: 'PRODUCT_CREATED',
    resourceType: 'product',
    resourceId: newProduct.sku,
    summary: `Added medicine ${newProduct.tradeNameEn} (${newProduct.barcode})`,
    eventType: 'product.created',
  });
  return {
    ...state,
    products: [newProduct, ...state.products],
    auditLogs: [audit, ...state.auditLogs],
    outbox: [outboxEvent, ...state.outbox],
  };
}

export async function addStockAdjustment(
  state: ErpState,
  input: { orgId: string; branchId: string; actor: string; batchId: string; delta: number; note: string }
): Promise<{ ok: true; state: ErpState } | { ok: false; error: string }> {
  const batch = state.batches.find((b) => b.id === input.batchId && b.orgId === input.orgId);
  if (!batch) return { ok: false, error: 'Batch not found' };
  if (batch.qty + input.delta < 0) return { ok: false, error: 'Adjustment would result in negative stock' };

  const createdAt = new Date().toISOString();
  const mov: StockMovement = {
    id: makeId('mov'),
    orgId: input.orgId,
    branchId: input.branchId,
    batchId: batch.id,
    productId: batch.productId,
    type: 'adjustment',
    qtyDelta: input.delta,
    refDoc: `ADJ-${Date.now().toString().slice(-5)}`,
    note: input.note || 'Stocktake adjustment',
    createdBy: input.actor,
    createdAt,
  };
  const { audit, outboxEvent } = await appendAuditAndOutbox(state, {
    orgId: input.orgId,
    branchId: input.branchId,
    actor: input.actor,
    action: 'STOCK_ADJUSTED',
    resourceType: 'inventory_batch',
    resourceId: batch.lotNumber,
    summary: `Adjusted lot ${batch.lotNumber} by ${input.delta > 0 ? `+${input.delta}` : input.delta}`,
    eventType: 'stock.adjusted',
  });

  return {
    ok: true,
    state: {
      ...state,
      batches: state.batches.map((b) => (b.id === batch.id ? { ...b, qty: b.qty + input.delta } : b)),
      movements: [mov, ...state.movements],
      auditLogs: [audit, ...state.auditLogs],
      outbox: [outboxEvent, ...state.outbox],
    },
  };
}

export async function addOrganization(
  state: ErpState,
  input: { nameAr: string; nameEn: string; licenseTier: Organization['licenseTier']; maxBranches: number; actor: string }
): Promise<ErpState> {
  const orgId = makeId('org');
  const branchId = makeId('br');
  const org: Organization = {
    id: orgId,
    nameAr: input.nameAr,
    nameEn: input.nameEn,
    defaultCurrency: 'SDG',
    licenseTier: input.licenseTier,
    maxBranches: input.maxBranches,
    maxUsers: input.maxBranches * 5,
    createdAt: new Date().toISOString(),
  };
  const branch: Branch = {
    id: branchId,
    orgId,
    code: `BR-${String(state.branches.length + 1).padStart(2, '0')}`,
    nameAr: `الفرع الرئيسي — ${input.nameAr}`,
    nameEn: `Main Branch — ${input.nameEn}`,
    city: 'Khartoum',
    branchDbId: `db_${orgId.slice(-6)}.sqlite`,
    timezone: 'Africa/Khartoum',
    isActive: true,
  };
  const { audit, outboxEvent } = await appendAuditAndOutbox(state, {
    orgId,
    branchId,
    actor: input.actor,
    action: 'ORG_CREATED',
    resourceType: 'organization',
    resourceId: orgId,
    summary: `Created isolated organization ${input.nameEn}`,
    eventType: 'org.created',
  });
  const orgAccounts = [
    { id: `acc-${orgId}-1010`, orgId, code: '1010', nameAr: 'الصندوق النقدي — الفرع', nameEn: 'Cashbox — Branch', type: 'asset' as const },
    { id: `acc-${orgId}-1020`, orgId, code: '1020', nameAr: 'البنك (حساب جاري SDG)', nameEn: 'Bank Account (SDG)', type: 'asset' as const },
    { id: `acc-${orgId}-1100`, orgId, code: '1100', nameAr: 'العملاء (المدينون)', nameEn: 'Accounts Receivable', type: 'asset' as const },
    { id: `acc-${orgId}-1200`, orgId, code: '1200', nameAr: 'مخزون الأدوية', nameEn: 'Medicine Inventory', type: 'asset' as const },
    { id: `acc-${orgId}-2010`, orgId, code: '2010', nameAr: 'الموردون (الدائنون)', nameEn: 'Accounts Payable', type: 'liability' as const },
    { id: `acc-${orgId}-3010`, orgId, code: '3010', nameAr: 'رأس المال', nameEn: 'Owner Equity / Capital', type: 'equity' as const },
    { id: `acc-${orgId}-4010`, orgId, code: '4010', nameAr: 'إيرادات المبيعات', nameEn: 'Sales Revenue', type: 'revenue' as const },
    { id: `acc-${orgId}-5010`, orgId, code: '5010', nameAr: 'تكلفة البضاعة المباعة', nameEn: 'Cost of Goods Sold', type: 'expense' as const },
    { id: `acc-${orgId}-5100`, orgId, code: '5100', nameAr: 'مصروفات تشغيلية', nameEn: 'Operating Expenses', type: 'expense' as const },
  ];
  const defaultOwner: Employee = {
    id: makeId('emp'),
    orgId,
    branchId,
    username: `admin_${orgId.slice(-4)}`,
    fullName: `مدير — ${input.nameAr}`,
    roleId: 'owner',
    phone: '-',
    isActive: true,
  };
  const defaultCashbox = {
    id: makeId('cb'),
    orgId,
    branchId,
    nameAr: `صندوق الفرع الرئيسي — ${input.nameAr}`,
    nameEn: `Main Cashbox — ${input.nameEn}`,
    glAccountId: `acc-${orgId}-1010`,
    isShiftOpen: true,
    shiftOpenedAt: new Date().toISOString(),
  };
  return {
    ...state,
    organizations: [...state.organizations, org],
    branches: [...state.branches, branch],
    employees: [...state.employees, defaultOwner],
    accounts: [...state.accounts, ...orgAccounts],
    cashboxes: [...state.cashboxes, defaultCashbox],
    auditLogs: [audit, ...state.auditLogs],
    outbox: [outboxEvent, ...state.outbox],
  };
}

export async function addBranch(
  state: ErpState,
  input: { orgId: string; code: string; nameAr: string; nameEn: string; city: string; actor: string }
): Promise<ErpState> {
  const id = makeId('br');
  const branch: Branch = {
    id,
    orgId: input.orgId,
    code: input.code.toUpperCase(),
    nameAr: input.nameAr,
    nameEn: input.nameEn,
    city: input.city,
    branchDbId: `db_${input.code.toLowerCase().replace(/[^a-z0-9]/g, '')}.sqlite`,
    timezone: 'Africa/Khartoum',
    isActive: true,
  };
  const { audit, outboxEvent } = await appendAuditAndOutbox(state, {
    orgId: input.orgId,
    branchId: id,
    actor: input.actor,
    action: 'BRANCH_CREATED',
    resourceType: 'branch',
    resourceId: branch.code,
    summary: `Created branch ${branch.code} (${branch.branchDbId})`,
    eventType: 'branch.created',
  });
  return {
    ...state,
    branches: [...state.branches, branch],
    auditLogs: [audit, ...state.auditLogs],
    outbox: [outboxEvent, ...state.outbox],
  };
}

export async function addCustomer(
  state: ErpState,
  input: Omit<Customer, 'id' | 'balanceMinor'> & { branchId: string; actor: string }
): Promise<ErpState> {
  const c: Customer = {
    id: makeId('cus'),
    orgId: input.orgId,
    fullName: input.fullName,
    phone: input.phone,
    insuranceProvider: input.insuranceProvider,
    creditLimitMinor: input.creditLimitMinor,
    balanceMinor: 0,
  };
  const { audit, outboxEvent } = await appendAuditAndOutbox(state, {
    orgId: input.orgId,
    branchId: input.branchId,
    actor: input.actor,
    action: 'CUSTOMER_CREATED',
    resourceType: 'customer',
    resourceId: c.id,
    summary: `Added customer ${c.fullName}`,
    eventType: 'customer.created',
  });
  return {
    ...state,
    customers: [c, ...state.customers],
    auditLogs: [audit, ...state.auditLogs],
    outbox: [outboxEvent, ...state.outbox],
  };
}

export async function addSupplier(
  state: ErpState,
  input: Omit<Supplier, 'id' | 'balanceMinor'> & { branchId: string; actor: string }
): Promise<ErpState> {
  const s: Supplier = {
    id: makeId('sup'),
    orgId: input.orgId,
    name: input.name,
    phone: input.phone,
    creditDays: input.creditDays,
    balanceMinor: 0,
  };
  const { audit, outboxEvent } = await appendAuditAndOutbox(state, {
    orgId: input.orgId,
    branchId: input.branchId,
    actor: input.actor,
    action: 'SUPPLIER_CREATED',
    resourceType: 'supplier',
    resourceId: s.id,
    summary: `Added supplier ${s.name}`,
    eventType: 'supplier.created',
  });
  return {
    ...state,
    suppliers: [s, ...state.suppliers],
    auditLogs: [audit, ...state.auditLogs],
    outbox: [outboxEvent, ...state.outbox],
  };
}

export async function addPrescription(
  state: ErpState,
  input: {
    orgId: string;
    branchId: string;
    patientName: string;
    doctorName: string;
    productId: string;
    qty: number;
    dosageNote: string;
    actor: string;
  }
): Promise<ErpState> {
  const rx: Prescription = {
    id: makeId('rx'),
    orgId: input.orgId,
    branchId: input.branchId,
    rxNo: `RX-2026-${String(state.prescriptions.length + 43).padStart(4, '0')}`,
    patientName: input.patientName,
    doctorName: input.doctorName,
    productId: input.productId,
    qty: input.qty,
    dosageNote: input.dosageNote,
    status: 'pending',
    createdAt: new Date().toISOString(),
  };
  const { audit, outboxEvent } = await appendAuditAndOutbox(state, {
    orgId: input.orgId,
    branchId: input.branchId,
    actor: input.actor,
    action: 'PRESCRIPTION_CREATED',
    resourceType: 'prescription',
    resourceId: rx.rxNo,
    summary: `Recorded prescription ${rx.rxNo} for ${rx.patientName}`,
    eventType: 'rx.created',
  });
  return {
    ...state,
    prescriptions: [rx, ...state.prescriptions],
    auditLogs: [audit, ...state.auditLogs],
    outbox: [outboxEvent, ...state.outbox],
  };
}

export async function addEmployee(
  state: ErpState,
  input: {
    orgId: string;
    branchId: string;
    username: string;
    fullName: string;
    roleId: RoleId;
    phone: string;
    actor: string;
  }
): Promise<ErpState> {
  const emp: Employee = {
    id: makeId('emp'),
    orgId: input.orgId,
    branchId: input.branchId,
    username: input.username,
    fullName: input.fullName,
    roleId: input.roleId,
    phone: input.phone,
    isActive: true,
  };
  const { audit, outboxEvent } = await appendAuditAndOutbox(state, {
    orgId: input.orgId,
    branchId: input.branchId,
    actor: input.actor,
    action: 'EMPLOYEE_CREATED',
    resourceType: 'employee',
    resourceId: emp.username,
    summary: `Created employee ${emp.fullName} (${emp.roleId})`,
    eventType: 'employee.created',
  });
  return {
    ...state,
    employees: [...state.employees, emp],
    auditLogs: [audit, ...state.auditLogs],
    outbox: [outboxEvent, ...state.outbox],
  };
}

export function runOutboxSync(state: ErpState, isOnline: boolean): ErpState {
  if (!isOnline) {
    return {
      ...state,
      outbox: state.outbox.map((evt) =>
        evt.status === 'pending' || evt.status === 'retry_wait'
          ? { ...evt, status: 'retry_wait', attempts: evt.attempts + 1 }
          : evt
      ),
    };
  }
  return {
    ...state,
    outbox: state.outbox.map((evt) =>
      evt.status === 'pending' || evt.status === 'retry_wait'
        ? { ...evt, status: 'synced', attempts: evt.attempts + 1 }
        : evt
    ),
    lastSyncAt: new Date().toISOString(),
  };
}

export function resetErpState(): ErpState {
  const fresh = createCleanProductionErpState();
  saveErpState(fresh);
  return fresh;
}

/**
 * Permanently wipes all operational/business data and pre-migration backup snapshots,
 * returning a completely clean production state while recording a single fresh audit entry.
 * Caller MUST verify the System Administrator's password beforehand.
 */
export async function wipeAllOperationalDataClean(actor: string): Promise<ErpState> {
  const fresh = createCleanProductionErpState();
  const orgId = fresh.organizations[0]?.id ?? 'org-main';
  const branchId = fresh.branches[0]?.id ?? 'br-main-01';
  const cleanActor = actor.trim() || 'system_admin';
  const audit = await appendSecurityAuditEvent(fresh, {
    orgId,
    branchId,
    actor: cleanActor,
    action: 'ALL_DATA_WIPED',
    resourceType: 'database',
    resourceId: 'full_wipe',
    summary: `System administrator "${cleanActor}" permanently deleted all operational data`,
  });
  saveErpState(audit);
  try {
    localStorage.removeItem(PRE_MIGRATION_BACKUP_KEY);
  } catch {
    // Ignore storage errors
  }
  return audit;
}

export async function postSalesReturn(
  state: ErpState,
  input: { orgId: string; branchId: string; actor: string; invoiceId: string; reason: string }
): Promise<{ ok: true; state: ErpState } | { ok: false; error: string }> {
  const inv = state.sales.find((s) => s.id === input.invoiceId && s.orgId === input.orgId);
  if (!inv) return { ok: false, error: 'Invoice not found' };
  const existing = (state.salesReturns ?? []).some((r) => r.originalInvoiceId === inv.id);
  if (existing) return { ok: false, error: 'This invoice has already been returned' };

  const createdAt = new Date().toISOString();
  const returnNo = `RET-${inv.receiptNo}`;
  const updatedBatches = state.batches.map((b) => ({ ...b }));
  const newMovements: StockMovement[] = [];
  let totalCostMinor = 0;

  for (const line of inv.lines) {
    totalCostMinor += line.qty * line.unitCostMinor;
    const bat = updatedBatches.find((b) => b.id === line.batchId);
    if (bat) bat.qty += line.qty;
    newMovements.push({
      id: makeId('mov'),
      orgId: input.orgId,
      branchId: input.branchId,
      batchId: line.batchId,
      productId: line.productId,
      type: 'return_in',
      qtyDelta: line.qty,
      refDoc: returnNo,
      note: input.reason || `Return of ${inv.receiptNo}`,
      createdBy: input.actor,
      createdAt,
    });
  }

  const linkedClaim = (state.medicalClaims ?? []).find((c) => c.invoiceId === inv.id && c.orgId === input.orgId);
  if (linkedClaim && linkedClaim.paidAmountMinor > 0) {
    return {
      ok: false,
      error: `Cannot return contract invoice ${inv.receiptNo}: institutional claim ${linkedClaim.claimNumber} already has recorded payments (${(linkedClaim.paidAmountMinor / 100).toFixed(2)} SDG). Reconcile/refund the institution receipt first.`,
    };
  }

  const jeId = makeId('je');
  const entryNo = `JE-2026-${String(state.journalSeq).padStart(4, '0')}`;
  const lines: JournalLine[] = [
    { accountId: findAccountByCode(state, input.orgId, '4010'), debitMinor: inv.totalMinor, creditMinor: 0 },
  ];

  const activePaymentEntries = (inv.payments ?? []).filter((p) => p.status !== 'reversed');
  let patientCreditReversal = 0;

  if (activePaymentEntries.length > 0) {
    // Reverse exact original payment entries (including each bank's GL account in multi-bank/mixed sales)
    for (const p of activePaymentEntries) {
      if (p.amountMinor <= 0) continue;
      if (p.paymentMethod === 'bank') {
        const bank = p.bankId ? state.banks.find((b) => b.id === p.bankId && b.orgId === input.orgId) : undefined;
        lines.push({
          accountId: bank?.glAccountId || findAccountByCode(state, input.orgId, '1020'),
          debitMinor: 0,
          creditMinor: p.amountMinor,
        });
      } else if (p.paymentMethod === 'cash') {
        lines.push({
          accountId: findAccountByCode(state, input.orgId, '1010'),
          debitMinor: 0,
          creditMinor: p.amountMinor,
        });
      } else {
        patientCreditReversal += p.amountMinor;
        lines.push({
          accountId: findAccountByCode(state, input.orgId, '1100'),
          debitMinor: 0,
          creditMinor: p.amountMinor,
        });
      }
    }
    if (inv.contractSnapshot && inv.contractSnapshot.institutionContributionMinor > 0) {
      lines.push({
        accountId: findAccountByCode(state, input.orgId, MEDICAL_RECEIVABLE_GL_CODE),
        debitMinor: 0,
        creditMinor: inv.contractSnapshot.institutionContributionMinor,
      });
    }
  } else {
    // Legacy invoices created before invoice.payments existed
    const legacyBank = inv.bankId ? state.banks.find((b) => b.id === inv.bankId && b.orgId === input.orgId) : undefined;
    const legacyAccountId =
      inv.paymentMethod === 'cash'
        ? findAccountByCode(state, input.orgId, '1010')
        : inv.paymentMethod === 'bank'
          ? (legacyBank?.glAccountId || findAccountByCode(state, input.orgId, '1020'))
          : findAccountByCode(state, input.orgId, '1100');

    if (inv.contractSnapshot) {
      const ptShare = inv.contractSnapshot.patientContributionMinor;
      const instShare = inv.contractSnapshot.institutionContributionMinor;
      if (ptShare > 0) {
        lines.push({ accountId: legacyAccountId, debitMinor: 0, creditMinor: ptShare });
      }
      if (instShare > 0) {
        lines.push({ accountId: findAccountByCode(state, input.orgId, MEDICAL_RECEIVABLE_GL_CODE), debitMinor: 0, creditMinor: instShare });
      }
      if (inv.paymentMethod === 'credit') patientCreditReversal = ptShare;
    } else {
      lines.push({ accountId: legacyAccountId, debitMinor: 0, creditMinor: inv.totalMinor });
      if (inv.paymentMethod === 'credit') patientCreditReversal = inv.totalMinor;
    }
  }
  if (totalCostMinor > 0) {
    lines.push(
      { accountId: findAccountByCode(state, input.orgId, '1200'), debitMinor: totalCostMinor, creditMinor: 0 },
      { accountId: findAccountByCode(state, input.orgId, '5010'), debitMinor: 0, creditMinor: totalCostMinor }
    );
  }
  const je: JournalEntry = {
    id: jeId,
    orgId: input.orgId,
    branchId: input.branchId,
    entryNo,
    date: createdAt.slice(0, 10),
    description: `Sales Return ${returnNo} (${inv.receiptNo})`,
    sourceType: 'reversal',
    sourceId: inv.id,
    status: 'posted',
    lines,
    createdBy: input.actor,
    createdAt,
  };

  const retRecord = {
    id: makeId('ret'),
    orgId: input.orgId,
    branchId: input.branchId,
    returnNo,
    originalInvoiceId: inv.id,
    originalReceiptNo: inv.receiptNo,
    refundTotalMinor: inv.totalMinor,
    reason: input.reason || 'Customer return',
    journalEntryId: jeId,
    createdBy: input.actor,
    createdAt,
  };

  const updatedCustomers =
    inv.customerId && patientCreditReversal > 0
      ? state.customers.map((c) =>
          c.id === inv.customerId && c.orgId === input.orgId
            ? { ...c, balanceMinor: Math.max(0, c.balanceMinor - patientCreditReversal) }
            : c
        )
      : state.customers;

  // Preserve all payment entries permanently, marking them 'reversed' for audit trail
  const updatedSales = state.sales.map((s) => {
    if (s.id !== inv.id) return s;
    return {
      ...s,
      payments: s.payments?.map((p) => ({ ...p, status: 'reversed' as const })),
      contractSnapshot: s.contractSnapshot
        ? { ...s.contractSnapshot, status: 'returned' as const }
        : s.contractSnapshot,
    };
  });

  const updatedClaims = linkedClaim
    ? (state.medicalClaims ?? []).map((c) =>
        c.id === linkedClaim.id
          ? {
              ...c,
              status: 'cancelled' as const,
              remainingBalanceMinor: 0,
              rejectionReason: c.rejectionReason ?? `Cancelled due to sales return ${returnNo}`,
              updatedAt: createdAt,
            }
          : c,
      )
    : (state.medicalClaims ?? []);

  const { audit, outboxEvent } = await appendAuditAndOutbox(state, {
    orgId: input.orgId,
    branchId: input.branchId,
    actor: input.actor,
    action: 'SALES_RETURNED',
    resourceType: 'sales_return',
    resourceId: returnNo,
    summary: linkedClaim
      ? `Returned contract sale ${inv.receiptNo} (${(inv.totalMinor / 100).toFixed(2)} SDG) & cancelled claim ${linkedClaim.claimNumber}`
      : `Returned ${inv.receiptNo} (${(inv.totalMinor / 100).toFixed(2)} SDG)`,
    eventType: 'sale.returned',
  });

  return {
    ok: true,
    state: {
      ...state,
      batches: updatedBatches,
      movements: [...newMovements, ...state.movements],
      sales: updatedSales,
      salesReturns: [retRecord, ...(state.salesReturns ?? [])],
      medicalClaims: updatedClaims,
      journals: [je, ...state.journals],
      customers: updatedCustomers,
      auditLogs: [audit, ...state.auditLogs],
      outbox: [outboxEvent, ...state.outbox],
      journalSeq: state.journalSeq + 1,
    },
  };
}

export async function postBranchTransfer(
  state: ErpState,
  input: {
    orgId: string;
    fromBranchId: string;
    toBranchId: string;
    batchId: string;
    qty: number;
    actor: string;
  }
): Promise<{ ok: true; state: ErpState } | { ok: false; error: string }> {
  if (input.fromBranchId === input.toBranchId) {
    return { ok: false, error: 'Source and destination branches must differ' };
  }
  const srcBatch = state.batches.find(
    (b) => b.id === input.batchId && b.orgId === input.orgId && b.branchId === input.fromBranchId
  );
  if (!srcBatch) return { ok: false, error: 'Source batch not found' };
  if (srcBatch.expiryDate < localTodayIso()) {
    return { ok: false, error: `Batch ${srcBatch.lotNumber} is expired (${srcBatch.expiryDate}) and cannot be transferred to another branch` };
  }
  if (!Number.isInteger(input.qty) || input.qty <= 0 || srcBatch.qty < input.qty) {
    return { ok: false, error: `Insufficient quantity (${srcBatch.qty} available)` };
  }

  const createdAt = new Date().toISOString();
  const transferNo = `TRF-${Date.now().toString().slice(-6)}`;
  const destBatchId = makeId('bat');

  const updatedBatches = state.batches.map((b) =>
    b.id === srcBatch.id ? { ...b, qty: b.qty - input.qty } : b
  );
  updatedBatches.unshift({
    id: destBatchId,
    orgId: input.orgId,
    branchId: input.toBranchId,
    productId: srcBatch.productId,
    warehouse: 'Main Store',
    lotNumber: srcBatch.lotNumber,
    expiryDate: srcBatch.expiryDate,
    qty: input.qty,
    unitCostMinor: srcBatch.unitCostMinor,
  });

  const movOut: StockMovement = {
    id: makeId('mov'),
    orgId: input.orgId,
    branchId: input.fromBranchId,
    batchId: srcBatch.id,
    productId: srcBatch.productId,
    type: 'transfer_out',
    qtyDelta: -input.qty,
    refDoc: transferNo,
    note: `Transfer out to branch ${input.toBranchId}`,
    createdBy: input.actor,
    createdAt,
  };
  const movIn: StockMovement = {
    id: makeId('mov'),
    orgId: input.orgId,
    branchId: input.toBranchId,
    batchId: destBatchId,
    productId: srcBatch.productId,
    type: 'transfer_in',
    qtyDelta: input.qty,
    refDoc: transferNo,
    note: `Transfer in from branch ${input.fromBranchId}`,
    createdBy: input.actor,
    createdAt,
  };

  const transferRecord = {
    id: makeId('trf'),
    orgId: input.orgId,
    transferNo,
    fromBranchId: input.fromBranchId,
    toBranchId: input.toBranchId,
    productId: srcBatch.productId,
    lotNumber: srcBatch.lotNumber,
    qty: input.qty,
    createdBy: input.actor,
    createdAt,
  };

  const { audit, outboxEvent } = await appendAuditAndOutbox(state, {
    orgId: input.orgId,
    branchId: input.fromBranchId,
    actor: input.actor,
    action: 'BRANCH_TRANSFER',
    resourceType: 'branch_transfer',
    resourceId: transferNo,
    summary: `Transferred ${input.qty} of lot ${srcBatch.lotNumber} (${transferNo})`,
    eventType: 'stock.transferred',
  });

  return {
    ok: true,
    state: {
      ...state,
      batches: updatedBatches,
      movements: [movIn, movOut, ...state.movements],
      branchTransfers: [transferRecord, ...(state.branchTransfers ?? [])],
      auditLogs: [audit, ...state.auditLogs],
      outbox: [outboxEvent, ...state.outbox],
    },
  };
}

export async function closeAndReconcileShift(
  state: ErpState,
  input: { orgId: string; branchId: string; cashboxId: string; countedMinor: number; actor: string }
): Promise<{ ok: true; state: ErpState } | { ok: false; error: string }> {
  const cb = state.cashboxes.find((c) => c.id === input.cashboxId && c.orgId === input.orgId);
  if (!cb) return { ok: false, error: 'Cashbox not found' };
  const expectedMinor = computeAccountBalanceMinor(state, cb.glAccountId).netMinor;
  const varianceMinor = input.countedMinor - expectedMinor;
  const createdAt = new Date().toISOString();

  let journals = state.journals;
  let journalSeq = state.journalSeq;
  if (varianceMinor !== 0) {
    const je: JournalEntry = {
      id: makeId('je'),
      orgId: input.orgId,
      branchId: input.branchId,
      entryNo: `JE-2026-${String(journalSeq).padStart(4, '0')}`,
      date: createdAt.slice(0, 10),
      description: `Cash shift variance (${varianceMinor > 0 ? 'over' : 'short'})`,
      sourceType: 'cash',
      sourceId: cb.id,
      status: 'posted',
      lines:
        varianceMinor > 0
          ? [
              { accountId: cb.glAccountId, debitMinor: varianceMinor, creditMinor: 0 },
              { accountId: findAccountByCode(state, input.orgId, '4010'), debitMinor: 0, creditMinor: varianceMinor },
            ]
          : [
              { accountId: findAccountByCode(state, input.orgId, '5100'), debitMinor: Math.abs(varianceMinor), creditMinor: 0 },
              { accountId: cb.glAccountId, debitMinor: 0, creditMinor: Math.abs(varianceMinor) },
            ],
      createdBy: input.actor,
      createdAt,
    };
    journals = [je, ...journals];
    journalSeq += 1;
  }

  const record = {
    id: makeId('shf'),
    orgId: input.orgId,
    branchId: input.branchId,
    cashboxId: cb.id,
    expectedMinor,
    countedMinor: input.countedMinor,
    varianceMinor,
    closedBy: input.actor,
    closedAt: createdAt,
  };

  const { audit, outboxEvent } = await appendAuditAndOutbox(state, {
    orgId: input.orgId,
    branchId: input.branchId,
    actor: input.actor,
    action: 'SHIFT_RECONCILED',
    resourceType: 'cashbox',
    resourceId: cb.id,
    summary: `Shift reconciled: expected ${(expectedMinor / 100).toFixed(2)}, counted ${(input.countedMinor / 100).toFixed(2)}`,
    eventType: 'shift.closed',
  });

  return {
    ok: true,
    state: {
      ...state,
      cashboxes: state.cashboxes.map((c) =>
        c.id === cb.id ? { ...c, isShiftOpen: false } : c
      ),
      journals,
      journalSeq,
      shiftHistory: [record, ...(state.shiftHistory ?? [])],
      auditLogs: [audit, ...state.auditLogs],
      outbox: [outboxEvent, ...state.outbox],
    },
  };
}

export async function updateExchangeRate(
  state: ErpState,
  input: { orgId: string; branchId: string; actor: string; currency: 'USD' | 'SAR'; rateToSdg: number }
): Promise<ErpState> {
  const updatedAt = new Date().toISOString();
  const current = state.exchangeRates ?? [];
  const nextRates = current.some((r) => r.currency === input.currency)
    ? current.map((r) => (r.currency === input.currency ? { ...r, rateToSdg: input.rateToSdg, updatedAt } : r))
    : [...current, { currency: input.currency, rateToSdg: input.rateToSdg, updatedAt }];

  const { audit, outboxEvent } = await appendAuditAndOutbox(state, {
    orgId: input.orgId,
    branchId: input.branchId,
    actor: input.actor,
    action: 'FX_RATE_UPDATED',
    resourceType: 'exchange_rate',
    resourceId: input.currency,
    summary: `Updated ${input.currency}/SDG rate to ${input.rateToSdg}`,
    eventType: 'fx.updated',
  });

  return {
    ...state,
    exchangeRates: nextRates,
    auditLogs: [audit, ...state.auditLogs],
    outbox: [outboxEvent, ...state.outbox],
  };
}

export async function bulkImportProductsCsv(
  state: ErpState,
  input: { orgId: string; branchId: string; actor: string; csvText: string }
): Promise<{ imported: number; skippedDuplicates: number; state: ErpState }> {
  const lines = input.csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const existingBarcodes = new Set(
    state.products.filter((p) => p.orgId === input.orgId).map((p) => p.barcode)
  );
  const added: Product[] = [];
  let skippedDuplicates = 0;

  for (const row of lines) {
    const cols = row.split(',').map((c) => c.trim());
    if (cols.length < 4 || cols[0].toLowerCase() === 'barcode') continue;
    const [barcode, tradeNameAr, tradeNameEn, priceStr, genericName = '-'] = cols;
    if (!barcode || existingBarcodes.has(barcode)) {
      skippedDuplicates += 1;
      continue;
    }
    const price = Number(priceStr);
    if (!Number.isFinite(price) || price <= 0) continue;
    existingBarcodes.add(barcode);
    added.push({
      id: makeId('prd'),
      orgId: input.orgId,
      sku: `IMP-${barcode.slice(-5)}`,
      tradeNameAr,
      tradeNameEn: tradeNameEn || tradeNameAr,
      genericName,
      category: 'Imported',
      unit: 'Box',
      barcode,
      salePriceMinor: Math.round(price * 100),
      costPriceMinor: Math.round(price * 70),
      reorderLevel: 10,
      requiresRx: false,
      version: 1,
    });
  }

  if (added.length === 0) {
    return { imported: 0, skippedDuplicates, state };
  }

  const { audit, outboxEvent } = await appendAuditAndOutbox(state, {
    orgId: input.orgId,
    branchId: input.branchId,
    actor: input.actor,
    action: 'PRODUCTS_IMPORTED',
    resourceType: 'catalog',
    resourceId: `${added.length}_items`,
    summary: `Imported ${added.length} products via CSV (${skippedDuplicates} duplicate barcodes skipped)`,
    eventType: 'catalog.imported',
  });

  return {
    imported: added.length,
    skippedDuplicates,
    state: {
      ...state,
      products: [...added, ...state.products],
      auditLogs: [audit, ...state.auditLogs],
      outbox: [outboxEvent, ...state.outbox],
    },
  };
}

export function restoreErpStateFromJson(rawJson: string): { ok: true; state: ErpState } | { ok: false; error: string } {
  try {
    const parsed = JSON.parse(rawJson) as ErpState;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      (parsed.schemaVersion !== 1 && parsed.schemaVersion !== 2 && parsed.schemaVersion !== ERP_SCHEMA_VERSION) ||
      !Array.isArray(parsed.organizations) ||
      parsed.organizations.length === 0 ||
      !Array.isArray(parsed.branches) ||
      parsed.branches.length === 0 ||
      !Array.isArray(parsed.employees) ||
      !Array.isArray(parsed.products) ||
      !Array.isArray(parsed.batches) ||
      !Array.isArray(parsed.movements) ||
      !Array.isArray(parsed.suppliers) ||
      !Array.isArray(parsed.customers) ||
      !Array.isArray(parsed.prescriptions) ||
      !Array.isArray(parsed.purchases) ||
      !Array.isArray(parsed.sales) ||
      !Array.isArray(parsed.accounts) ||
      !Array.isArray(parsed.journals) ||
      !Array.isArray(parsed.cashboxes) ||
      !Array.isArray(parsed.banks) ||
      !Array.isArray(parsed.auditLogs) ||
      !Array.isArray(parsed.outbox)
    ) {
      return { ok: false, error: 'Invalid or incompatible backup structure: missing required ERP tables or schemaVersion mismatch' };
    }
    const normalized = migrateErpStateToLatest(parsed);
    saveErpState(normalized);
    return { ok: true, state: normalized };
  } catch {
    return { ok: false, error: 'Invalid JSON file' };
  }
}

// ---------- v0.3.0 Enterprise Operations ----------

export async function updateProduct(
  state: ErpState,
  input: {
    orgId: string;
    branchId: string;
    actor: string;
    productId: string;
    barcode: string;
    salePriceMinor: number;
    costPriceMinor: number;
    reorderLevel: number;
    requiresRx: boolean;
    tradeNameAr?: string;
    tradeNameEn?: string;
    genericName?: string;
    manufacturer?: string;
    dosageStrength?: string;
    dosageForm?: string;
    packageSize?: string;
    notes?: string;
    category?: string;
    unit?: string;
    baseUnitName?: string;
    defaultPurchaseUnitId?: string;
    defaultSaleUnitId?: string;
    packageUnits?: PackagingUnitConfig[];
  }
): Promise<{ ok: true; state: ErpState } | { ok: false; error: string }> {
  const existing = state.products.find((p) => p.id === input.productId && p.orgId === input.orgId);
  if (!existing) return { ok: false, error: 'Product not found' };
  const cleanedBarcode = input.barcode.trim();
  const bcNeedle = cleanedBarcode.toLowerCase();
  const duplicate = state.products.some((p) => {
    if (p.orgId !== input.orgId || p.id === input.productId) return false;
    if (p.barcode && p.barcode.trim().toLowerCase() === bcNeedle) return true;
    if ((p.altBarcodes ?? []).some((b) => b.trim().toLowerCase() === bcNeedle)) return true;
    if ((p.packageUnits ?? []).some((u) => u.barcode && u.barcode.trim().toLowerCase() === bcNeedle)) return true;
    return false;
  });
  if (duplicate) return { ok: false, error: 'Barcode already exists in this organization catalog' };
  if (input.salePriceMinor <= 0 || input.costPriceMinor < 0) {
    return { ok: false, error: 'Prices must be valid non-negative numbers' };
  }

  let validatedUnits: PackagingUnitConfig[] | undefined = existing.packageUnits;
  if (input.packageUnits !== undefined) {
    if (input.packageUnits.length === 0) {
      validatedUnits = undefined;
    } else {
      const pkgCheck = validatePackagingUnits(
        input.packageUnits,
        state.products,
        input.orgId,
        cleanedBarcode,
        input.productId,
      );
      if (!pkgCheck.ok) {
        return { ok: false, error: pkgCheck.errorAr ?? pkgCheck.errorEn ?? 'Invalid packaging configuration' };
      }
      validatedUnits = pkgCheck.normalized;
    }
  }

  const prevPkgSig = JSON.stringify(existing.packageUnits ?? []);
  const nextPkgSig = JSON.stringify(validatedUnits ?? []);
  const packagingChanged = input.packageUnits !== undefined && prevPkgSig !== nextPkgSig;

  const updated: Product = {
    ...existing,
    barcode: cleanedBarcode,
    salePriceMinor: input.salePriceMinor,
    costPriceMinor: input.costPriceMinor,
    reorderLevel: Math.max(0, input.reorderLevel),
    requiresRx: input.requiresRx,
    tradeNameAr: input.tradeNameAr?.trim() ? input.tradeNameAr.trim() : existing.tradeNameAr,
    tradeNameEn: input.tradeNameEn?.trim() ? input.tradeNameEn.trim() : existing.tradeNameEn,
    genericName: input.genericName !== undefined ? input.genericName.trim() : existing.genericName,
    manufacturer: input.manufacturer !== undefined ? input.manufacturer.trim() || undefined : existing.manufacturer,
    dosageStrength: input.dosageStrength !== undefined ? input.dosageStrength.trim() || undefined : existing.dosageStrength,
    dosageForm: input.dosageForm !== undefined ? input.dosageForm.trim() || undefined : existing.dosageForm,
    packageSize: input.packageSize !== undefined ? input.packageSize.trim() || undefined : existing.packageSize,
    notes: input.notes !== undefined ? input.notes.trim() || undefined : existing.notes,
    category: input.category?.trim() ? input.category.trim() : existing.category,
    unit: input.unit?.trim() ? input.unit.trim() : existing.unit,
    baseUnitName: input.baseUnitName !== undefined ? input.baseUnitName.trim() || undefined : existing.baseUnitName,
    defaultPurchaseUnitId: input.defaultPurchaseUnitId !== undefined ? input.defaultPurchaseUnitId || undefined : existing.defaultPurchaseUnitId,
    defaultSaleUnitId: input.defaultSaleUnitId !== undefined ? input.defaultSaleUnitId || undefined : existing.defaultSaleUnitId,
    packageUnits: validatedUnits,
    version: existing.version + 1,
  };
  const { audit, outboxEvent } = await appendAuditAndOutbox(state, {
    orgId: input.orgId,
    branchId: input.branchId,
    actor: input.actor,
    action: packagingChanged ? 'PACKAGING_CONFIG_UPDATED' : 'PRODUCT_UPDATED',
    resourceType: 'product',
    resourceId: updated.sku,
    summary: packagingChanged
      ? `Updated packaging units for ${updated.tradeNameEn} v${updated.version} (${(updated.packageUnits ?? []).map((u) => `${u.name}×${u.multiplier}`).join(', ') || 'single unit'})`
      : `Updated ${updated.tradeNameEn} v${updated.version} (${(updated.salePriceMinor / 100).toFixed(2)} SDG)`,
    eventType: 'product.updated',
  });
  return {
    ok: true,
    state: {
      ...state,
      products: state.products.map((p) => (p.id === updated.id ? updated : p)),
      auditLogs: [audit, ...state.auditLogs],
      outbox: [outboxEvent, ...state.outbox],
    },
  };
}

export async function addProductValidated(
  state: ErpState,
  input: Omit<Product, 'id' | 'version'> & { actor: string; branchId: string; allowEmptyBarcode?: boolean }
): Promise<{ ok: true; state: ErpState; product: Product } | { ok: false; error: string }> {
  const { allowEmptyBarcode, ...productInput } = input;
  const bc = productInput.barcode.trim();
  if (!bc && !allowEmptyBarcode) return { ok: false, error: 'Barcode is required' };
  if (bc) {
    const needle = bc.toLowerCase();
    const duplicate = state.products.find((p) => {
      if (p.orgId !== productInput.orgId) return false;
      if (p.barcode && p.barcode.trim().toLowerCase() === needle) return true;
      if ((p.altBarcodes ?? []).some((b) => b.trim().toLowerCase() === needle)) return true;
      if ((p.packageUnits ?? []).some((u) => u.barcode && u.barcode.trim().toLowerCase() === needle)) return true;
      return false;
    });
    if (duplicate) {
      return { ok: false, error: `Duplicate barcode (${bc}) already assigned to ${duplicate.tradeNameAr}` };
    }
  }
  let normalizedPackageUnits: PackagingUnitConfig[] | undefined;
  if (productInput.packageUnits && productInput.packageUnits.length > 0) {
    const pkgCheck = validatePackagingUnits(
      productInput.packageUnits,
      state.products,
      productInput.orgId,
      bc,
    );
    if (!pkgCheck.ok) {
      return { ok: false, error: pkgCheck.errorAr ?? pkgCheck.errorEn ?? 'Invalid packaging configuration' };
    }
    normalizedPackageUnits = pkgCheck.normalized;
  }
  if (productInput.salePriceMinor <= 0) return { ok: false, error: 'Sale price must be greater than zero' };
  const next = await addProduct(state, {
    ...productInput,
    barcode: bc,
    packageUnits: normalizedPackageUnits,
  });
  const created = next.products[0];
  return { ok: true, state: next, product: created };
}

export async function addBranchLicensed(
  state: ErpState,
  input: { orgId: string; code: string; nameAr: string; nameEn: string; city: string; actor: string }
): Promise<{ ok: true; state: ErpState } | { ok: false; error: string }> {
  const org = state.organizations.find((o) => o.id === input.orgId);
  if (!org) return { ok: false, error: 'Organization not found' };
  const used = state.branches.filter((b) => b.orgId === input.orgId).length;
  if (used >= org.maxBranches) {
    return { ok: false, error: `Branch license limit reached (${used}/${org.maxBranches})` };
  }
  const code = input.code.trim().toUpperCase();
  if (state.branches.some((b) => b.orgId === input.orgId && b.code === code)) {
    return { ok: false, error: `Branch code ${code} already exists` };
  }
  return { ok: true, state: await addBranch(state, { ...input, code }) };
}

export async function addEmployeeLicensed(
  state: ErpState,
  input: {
    orgId: string;
    branchId: string;
    username: string;
    fullName: string;
    roleId: RoleId;
    jobTitle?: string;
    phone: string;
    pin: string;
    mustChangePassword?: boolean;
    customPermissions?: PermissionId[];
    assignedLocationId?: string | null;
    actor: string;
  }
): Promise<{ ok: true; state: ErpState } | { ok: false; error: string }> {
  const org = state.organizations.find((o) => o.id === input.orgId);
  if (!org) return { ok: false, error: 'Organization not found' };
  const used = state.employees.filter((e) => e.orgId === input.orgId).length;
  if (used >= org.maxUsers) {
    return { ok: false, error: `User license limit reached (${used}/${org.maxUsers})` };
  }
  const uname = input.username.trim().toLowerCase();
  if (!USERNAME_REGEX.test(uname)) {
    return { ok: false, error: 'Username must be 3–32 characters (letters, numbers, ., _, -)' };
  }
  if (state.employees.some((e) => e.orgId === input.orgId && e.username.toLowerCase() === uname)) {
    return { ok: false, error: `Username "${uname}" already exists` };
  }
  const pwCheck = validateAdminPassword(input.pin);
  if (!pwCheck.ok) {
    return { ok: false, error: pwCheck.errorEn };
  }
  const hashed = await hashPasswordWithRandomSalt(input.pin);
  const validPermSet = new Set<PermissionId>(ALL_PERMISSIONS);
  const sanitizedPerms = Array.isArray(input.customPermissions)
    ? input.customPermissions.filter((p) => validPermSet.has(p))
    : undefined;
  const emp: Employee = {
    id: makeId('emp'),
    orgId: input.orgId,
    branchId: input.assignedLocationId || input.branchId,
    username: uname,
    fullName: input.fullName.trim(),
    jobTitle: input.jobTitle?.trim() ?? '',
    roleId: input.roleId,
    phone: input.phone.trim() || '-',
    isActive: true,
    passwordHashHex: hashed.passwordHashHex,
    saltHex: hashed.saltHex,
    passwordIterations: hashed.iterations,
    mustChangePassword: input.mustChangePassword ?? true,
    customPermissions: sanitizedPerms,
    assignedLocationId: input.assignedLocationId ?? null,
    lastLoginAt: null,
  };
  const { audit, outboxEvent } = await appendAuditAndOutbox(state, {
    orgId: input.orgId,
    branchId: input.branchId,
    actor: input.actor,
    action: 'USER_CREATED',
    resourceType: 'employee',
    resourceId: emp.username,
    summary: `Created user ${emp.fullName} (${emp.username}, role=${emp.roleId})`,
    eventType: 'employee.created',
  });
  return {
    ok: true,
    state: {
      ...state,
      employees: [...state.employees, emp],
      auditLogs: [audit, ...state.auditLogs],
      outbox: [outboxEvent, ...state.outbox],
    },
  };
}

export async function verifyEmployeePassword(emp: Employee, password: string): Promise<boolean> {
  if (emp.passwordHashHex && emp.saltHex && emp.passwordIterations) {
    return verifyPasswordPbkdf2(password, emp.saltHex, emp.passwordHashHex, emp.passwordIterations);
  }
  if (emp.pinHash) {
    const legacy = await hashEmployeePin(password, emp.orgId, emp.username);
    return legacy === emp.pinHash;
  }
  return false;
}

export async function updateEmployeeAccount(
  state: ErpState,
  input: {
    orgId: string;
    branchId: string;
    actor: string;
    employeeId: string;
    fullName?: string;
    username?: string;
    jobTitle?: string;
    phone?: string;
    roleId?: RoleId;
    isActive?: boolean;
    assignedLocationId?: string | null;
    customPermissions?: PermissionId[];
    newPassword?: string;
    mustChangePassword?: boolean;
  }
): Promise<{ ok: true; state: ErpState } | { ok: false; error: string }> {
  const emp = state.employees.find((e) => e.id === input.employeeId && e.orgId === input.orgId);
  if (!emp) return { ok: false, error: 'Employee not found' };

  let nextUsername = emp.username;
  if (input.username !== undefined) {
    const uname = input.username.trim().toLowerCase();
    if (!USERNAME_REGEX.test(uname)) {
      return { ok: false, error: 'Username must be 3–32 characters (letters, numbers, ., _, -)' };
    }
    if (
      uname !== emp.username.toLowerCase() &&
      state.employees.some((e) => e.orgId === input.orgId && e.id !== emp.id && e.username.toLowerCase() === uname)
    ) {
      return { ok: false, error: `Username "${uname}" already exists` };
    }
    nextUsername = uname;
  }

  let nextHash = emp.passwordHashHex;
  let nextSalt = emp.saltHex;
  let nextIter = emp.passwordIterations;
  let nextLegacyPin = emp.pinHash;
  let nextMustChange = emp.mustChangePassword;

  if (input.newPassword !== undefined && input.newPassword !== '') {
    const pwCheck = validateAdminPassword(input.newPassword);
    if (!pwCheck.ok) {
      return { ok: false, error: pwCheck.errorEn };
    }
    const hashed = await hashPasswordWithRandomSalt(input.newPassword);
    nextHash = hashed.passwordHashHex;
    nextSalt = hashed.saltHex;
    nextIter = hashed.iterations;
    nextLegacyPin = undefined;
    nextMustChange = input.mustChangePassword ?? true;
  } else if (input.mustChangePassword !== undefined) {
    nextMustChange = input.mustChangePassword;
  }

  const validPermSet = new Set<PermissionId>(ALL_PERMISSIONS);
  const nextPerms =
    input.customPermissions !== undefined
      ? input.customPermissions.filter((p) => validPermSet.has(p))
      : emp.customPermissions;

  const updatedEmp: Employee = {
    ...emp,
    username: nextUsername,
    fullName: input.fullName !== undefined && input.fullName.trim() ? input.fullName.trim() : emp.fullName,
    jobTitle: input.jobTitle !== undefined ? input.jobTitle.trim() : emp.jobTitle,
    phone: input.phone !== undefined ? input.phone.trim() || '-' : emp.phone,
    roleId: input.roleId ?? emp.roleId,
    isActive: input.isActive !== undefined ? input.isActive : emp.isActive,
    assignedLocationId:
      input.assignedLocationId !== undefined ? input.assignedLocationId : emp.assignedLocationId,
    branchId:
      input.assignedLocationId && state.branches.some((b) => b.id === input.assignedLocationId && b.orgId === input.orgId)
        ? input.assignedLocationId
        : emp.branchId,
    customPermissions: nextPerms,
    passwordHashHex: nextHash,
    saltHex: nextSalt,
    passwordIterations: nextIter,
    pinHash: nextLegacyPin,
    mustChangePassword: nextMustChange,
  };

  const action =
    input.newPassword
      ? 'USER_PASSWORD_RESET'
      : input.customPermissions !== undefined || input.roleId !== undefined
        ? 'USER_PERMISSIONS_UPDATED'
        : input.isActive !== undefined && input.isActive !== emp.isActive
          ? 'USER_STATUS_CHANGED'
          : 'USER_UPDATED';

  const { audit, outboxEvent } = await appendAuditAndOutbox(state, {
    orgId: input.orgId,
    branchId: input.branchId,
    actor: input.actor,
    action,
    resourceType: 'employee',
    resourceId: updatedEmp.username,
    summary: `Updated user ${updatedEmp.username} (action=${action}, active=${String(updatedEmp.isActive)}, role=${updatedEmp.roleId})`,
    eventType: 'employee.updated',
  });
  return {
    ok: true,
    state: {
      ...state,
      employees: state.employees.map((e) => (e.id === emp.id ? updatedEmp : e)),
      auditLogs: [audit, ...state.auditLogs],
      outbox: [outboxEvent, ...state.outbox],
    },
  };
}

export async function updateEmployeeSecurity(
  state: ErpState,
  input: {
    orgId: string;
    branchId: string;
    actor: string;
    employeeId: string;
    isActive?: boolean;
    newPin?: string;
  }
): Promise<{ ok: true; state: ErpState } | { ok: false; error: string }> {
  return updateEmployeeAccount(state, {
    orgId: input.orgId,
    branchId: input.branchId,
    actor: input.actor,
    employeeId: input.employeeId,
    isActive: input.isActive,
    newPassword: input.newPin,
    mustChangePassword: input.newPin ? true : undefined,
  });
}

export async function appendSecurityAuditEvent(
  state: ErpState,
  input: {
    orgId: string;
    branchId: string;
    actor: string;
    action: string;
    resourceType: string;
    resourceId: string;
    summary: string;
  },
): Promise<ErpState> {
  const { audit, outboxEvent } = await appendAuditAndOutbox(state, {
    ...input,
    eventType: `security.${input.action.toLowerCase()}`,
  });
  return {
    ...state,
    auditLogs: [audit, ...state.auditLogs],
    outbox: [outboxEvent, ...state.outbox],
  };
}

export async function setMultiBranchMode(
  state: ErpState,
  input: {
    orgId: string;
    branchId: string;
    actor: string;
    enabled: boolean;
  },
): Promise<ErpState> {
  const defaultLocationId = resolveDefaultLocationId(state, input.orgId);
  const { audit, outboxEvent } = await appendAuditAndOutbox(state, {
    orgId: input.orgId,
    branchId: input.branchId,
    actor: input.actor,
    action: 'BRANCH_MODE_CHANGED',
    resourceType: 'system_features',
    resourceId: 'multi_branch_enabled',
    summary: input.enabled
      ? 'Activated Multi-Branch Mode (all existing records preserved)'
      : 'Switched to Single Pharmacy Mode (all branch references preserved internally)',
    eventType: 'system.features_updated',
  });
  return {
    ...state,
    features: {
      multiBranchEnabled: input.enabled,
      defaultLocationId,
      updatedAt: new Date().toISOString(),
      updatedBy: input.actor,
    },
    auditLogs: [audit, ...state.auditLogs],
    outbox: [outboxEvent, ...state.outbox],
  };
}

export async function postPurchaseReturn(
  state: ErpState,
  input: { orgId: string; branchId: string; actor: string; purchaseId: string; reason: string }
): Promise<{ ok: true; state: ErpState } | { ok: false; error: string }> {
  const pur = state.purchases.find((p) => p.id === input.purchaseId && p.orgId === input.orgId);
  if (!pur) return { ok: false, error: 'Purchase invoice not found' };
  if ((state.purchaseReturns ?? []).some((r) => r.originalPurchaseId === pur.id)) {
    return { ok: false, error: 'Purchase invoice already returned' };
  }
  const batch = state.batches.find(
    (b) =>
      b.orgId === input.orgId &&
      b.branchId === pur.branchId &&
      b.productId === pur.productId &&
      b.lotNumber === pur.lotNumber
  );
  if (!batch || batch.qty < pur.qty) {
    return {
      ok: false,
      error: `Insufficient batch qty (${batch?.qty ?? 0} remaining, ${pur.qty} required to return)`,
    };
  }

  const createdAt = new Date().toISOString();
  const returnNo = `PRET-${pur.invoiceNo}`;
  const debitAccCode = pur.paymentMethod === 'cash' ? '1010' : '2010';
  const jeId = makeId('je');
  const je: JournalEntry = {
    id: jeId,
    orgId: input.orgId,
    branchId: input.branchId,
    entryNo: `JE-2026-${String(state.journalSeq).padStart(4, '0')}`,
    date: createdAt.slice(0, 10),
    description: `Purchase Return ${returnNo} (${pur.invoiceNo})`,
    sourceType: 'reversal',
    sourceId: pur.id,
    status: 'posted',
    lines: [
      { accountId: findAccountByCode(state, input.orgId, debitAccCode), debitMinor: pur.totalMinor, creditMinor: 0 },
      { accountId: findAccountByCode(state, input.orgId, '1200'), debitMinor: 0, creditMinor: pur.totalMinor },
    ],
    createdBy: input.actor,
    createdAt,
  };
  const mov: StockMovement = {
    id: makeId('mov'),
    orgId: input.orgId,
    branchId: pur.branchId,
    batchId: batch.id,
    productId: pur.productId,
    type: 'return_out',
    qtyDelta: -pur.qty,
    refDoc: returnNo,
    note:
      input.reason ||
      (pur.unitName && pur.purchaseUnitQty
        ? `Supplier return of ${pur.invoiceNo} — ${pur.purchaseUnitQty} ${pur.unitName} (=${pur.qty} base)`
        : `Supplier return of ${pur.invoiceNo}`),
    createdBy: input.actor,
    createdAt,
    ...(pur.unitName
      ? {
          unitName: pur.unitName,
          unitQty: pur.purchaseUnitQty,
          conversionFactor: pur.conversionFactor,
        }
      : {}),
  };
  const record: PurchaseReturn = {
    id: makeId('pret'),
    orgId: input.orgId,
    branchId: input.branchId,
    returnNo,
    originalPurchaseId: pur.id,
    originalInvoiceNo: pur.invoiceNo,
    supplierId: pur.supplierId,
    productId: pur.productId,
    lotNumber: pur.lotNumber,
    qty: pur.qty,
    refundTotalMinor: pur.totalMinor,
    reason: input.reason || 'Supplier return',
    journalEntryId: jeId,
    createdBy: input.actor,
    createdAt,
    ...(pur.unitName
      ? {
          unitName: pur.unitName,
          unitQty: pur.purchaseUnitQty,
          conversionFactor: pur.conversionFactor,
        }
      : {}),
  };
  const updatedSuppliers =
    pur.paymentMethod === 'credit'
      ? state.suppliers.map((s) =>
          s.id === pur.supplierId ? { ...s, balanceMinor: Math.max(0, s.balanceMinor - pur.totalMinor) } : s
        )
      : state.suppliers;
  const { audit, outboxEvent } = await appendAuditAndOutbox(state, {
    orgId: input.orgId,
    branchId: input.branchId,
    actor: input.actor,
    action: 'PURCHASE_RETURNED',
    resourceType: 'purchase_return',
    resourceId: returnNo,
    summary: `Returned purchase ${pur.invoiceNo} (${(pur.totalMinor / 100).toFixed(2)} SDG)`,
    eventType: 'purchase.returned',
  });
  return {
    ok: true,
    state: {
      ...state,
      batches: state.batches.map((b) => (b.id === batch.id ? { ...b, qty: b.qty - pur.qty } : b)),
      movements: [mov, ...state.movements],
      purchaseReturns: [record, ...(state.purchaseReturns ?? [])],
      suppliers: updatedSuppliers,
      journals: [je, ...state.journals],
      auditLogs: [audit, ...state.auditLogs],
      outbox: [outboxEvent, ...state.outbox],
      journalSeq: state.journalSeq + 1,
    },
  };
}

export async function collectCustomerPayment(
  state: ErpState,
  input: {
    orgId: string;
    branchId: string;
    actor: string;
    customerId: string;
    amountMinor: number;
    method: 'cash' | 'bank';
    bankId?: string | null;
    referenceNo?: string | null;
    note?: string;
  }
): Promise<{ ok: true; state: ErpState } | { ok: false; error: string }> {
  const customer = state.customers.find((c) => c.id === input.customerId && c.orgId === input.orgId);
  if (!customer) return { ok: false, error: 'Customer not found' };
  if (input.amountMinor <= 0 || input.amountMinor > customer.balanceMinor) {
    return { ok: false, error: 'Amount must be positive and not exceed balance due' };
  }
  const createdAt = new Date().toISOString();
  const voucherNo = `RCV-${Date.now().toString().slice(-6)}`;
  const jeId = makeId('je');
  const debitAcc = input.method === 'cash' ? '1010' : '1020';
  const je: JournalEntry = {
    id: jeId,
    orgId: input.orgId,
    branchId: input.branchId,
    entryNo: `JE-2026-${String(state.journalSeq).padStart(4, '0')}`,
    date: createdAt.slice(0, 10),
    description: `Customer receipt ${voucherNo} — ${customer.fullName}`,
    sourceType: input.method,
    sourceId: voucherNo,
    status: 'posted',
    lines: [
      { accountId: findAccountByCode(state, input.orgId, debitAcc), debitMinor: input.amountMinor, creditMinor: 0 },
      { accountId: findAccountByCode(state, input.orgId, '1100'), debitMinor: 0, creditMinor: input.amountMinor },
    ],
    createdBy: input.actor,
    createdAt,
  };
  const voucher: PaymentVoucher = {
    id: makeId('vch'),
    orgId: input.orgId,
    branchId: input.branchId,
    voucherNo,
    type: 'customer_receipt',
    counterpartyName: customer.fullName,
    paymentMethod: input.method,
    bankId: input.method === 'bank' ? (input.bankId ?? null) : null,
    referenceNo: input.referenceNo?.trim() || null,
    amountMinor: input.amountMinor,
    description: input.note || `Credit collection (${input.method})`,
    journalEntryId: jeId,
    createdBy: input.actor,
    createdAt,
  };
  const { audit, outboxEvent } = await appendAuditAndOutbox(state, {
    orgId: input.orgId,
    branchId: input.branchId,
    actor: input.actor,
    action: 'CUSTOMER_PAYMENT_RECEIVED',
    resourceType: 'voucher',
    resourceId: voucherNo,
    summary: `Collected ${(input.amountMinor / 100).toFixed(2)} SDG from ${customer.fullName}`,
    eventType: 'ar.collected',
  });
  return {
    ok: true,
    state: {
      ...state,
      customers: state.customers.map((c) =>
        c.id === customer.id ? { ...c, balanceMinor: c.balanceMinor - input.amountMinor } : c
      ),
      journals: [je, ...state.journals],
      vouchers: [voucher, ...(state.vouchers ?? [])],
      auditLogs: [audit, ...state.auditLogs],
      outbox: [outboxEvent, ...state.outbox],
      journalSeq: state.journalSeq + 1,
    },
  };
}

export async function paySupplierBalance(
  state: ErpState,
  input: {
    orgId: string;
    branchId: string;
    actor: string;
    supplierId: string;
    amountMinor: number;
    method: 'cash' | 'bank';
    bankId?: string | null;
    referenceNo?: string | null;
    note?: string;
  }
): Promise<{ ok: true; state: ErpState } | { ok: false; error: string }> {
  const supplier = state.suppliers.find((s) => s.id === input.supplierId && s.orgId === input.orgId);
  if (!supplier) return { ok: false, error: 'Supplier not found' };
  if (input.amountMinor <= 0 || input.amountMinor > supplier.balanceMinor) {
    return { ok: false, error: 'Amount must be positive and not exceed payable balance' };
  }
  const createdAt = new Date().toISOString();
  const voucherNo = `PAY-${Date.now().toString().slice(-6)}`;
  const jeId = makeId('je');
  const creditAcc = input.method === 'cash' ? '1010' : '1020';
  const je: JournalEntry = {
    id: jeId,
    orgId: input.orgId,
    branchId: input.branchId,
    entryNo: `JE-2026-${String(state.journalSeq).padStart(4, '0')}`,
    date: createdAt.slice(0, 10),
    description: `Supplier payment ${voucherNo} — ${supplier.name}`,
    sourceType: input.method,
    sourceId: voucherNo,
    status: 'posted',
    lines: [
      { accountId: findAccountByCode(state, input.orgId, '2010'), debitMinor: input.amountMinor, creditMinor: 0 },
      { accountId: findAccountByCode(state, input.orgId, creditAcc), debitMinor: 0, creditMinor: input.amountMinor },
    ],
    createdBy: input.actor,
    createdAt,
  };
  const voucher: PaymentVoucher = {
    id: makeId('vch'),
    orgId: input.orgId,
    branchId: input.branchId,
    voucherNo,
    type: 'supplier_payment',
    counterpartyName: supplier.name,
    paymentMethod: input.method,
    bankId: input.method === 'bank' ? (input.bankId ?? null) : null,
    referenceNo: input.referenceNo?.trim() || null,
    amountMinor: input.amountMinor,
    description: input.note || `Supplier AP settlement (${input.method})`,
    journalEntryId: jeId,
    createdBy: input.actor,
    createdAt,
  };
  const { audit, outboxEvent } = await appendAuditAndOutbox(state, {
    orgId: input.orgId,
    branchId: input.branchId,
    actor: input.actor,
    action: 'SUPPLIER_PAYMENT_POSTED',
    resourceType: 'voucher',
    resourceId: voucherNo,
    summary: `Paid ${(input.amountMinor / 100).toFixed(2)} SDG to ${supplier.name}`,
    eventType: 'ap.paid',
  });
  return {
    ok: true,
    state: {
      ...state,
      suppliers: state.suppliers.map((s) =>
        s.id === supplier.id ? { ...s, balanceMinor: s.balanceMinor - input.amountMinor } : s
      ),
      journals: [je, ...state.journals],
      vouchers: [voucher, ...(state.vouchers ?? [])],
      auditLogs: [audit, ...state.auditLogs],
      outbox: [outboxEvent, ...state.outbox],
      journalSeq: state.journalSeq + 1,
    },
  };
}

export async function postCashBankTransfer(
  state: ErpState,
  input: {
    orgId: string;
    branchId: string;
    actor: string;
    direction: 'cash_to_bank' | 'bank_to_cash';
    amountMinor: number;
    bankId?: string | null;
    referenceNo?: string | null;
    note?: string;
  }
): Promise<{ ok: true; state: ErpState } | { ok: false; error: string }> {
  if (input.amountMinor <= 0) return { ok: false, error: 'Transfer amount must be positive' };
  const createdAt = new Date().toISOString();
  const voucherNo = `CBT-${Date.now().toString().slice(-6)}`;
  const jeId = makeId('je');
  const debitAcc = input.direction === 'cash_to_bank' ? '1020' : '1010';
  const creditAcc = input.direction === 'cash_to_bank' ? '1010' : '1020';
  const label = input.direction === 'cash_to_bank' ? 'Cash Deposit to Bank' : 'Bank Withdrawal to Cashbox';
  const je: JournalEntry = {
    id: jeId,
    orgId: input.orgId,
    branchId: input.branchId,
    entryNo: `JE-2026-${String(state.journalSeq).padStart(4, '0')}`,
    date: createdAt.slice(0, 10),
    description: `${label} (${voucherNo})${input.note ? ` — ${input.note}` : ''}`,
    sourceType: 'bank',
    sourceId: voucherNo,
    status: 'posted',
    lines: [
      { accountId: findAccountByCode(state, input.orgId, debitAcc), debitMinor: input.amountMinor, creditMinor: 0 },
      { accountId: findAccountByCode(state, input.orgId, creditAcc), debitMinor: 0, creditMinor: input.amountMinor },
    ],
    createdBy: input.actor,
    createdAt,
  };
  const voucher: PaymentVoucher = {
    id: makeId('vch'),
    orgId: input.orgId,
    branchId: input.branchId,
    voucherNo,
    type: input.direction,
    counterpartyName: label,
    paymentMethod: 'bank',
    bankId: input.bankId ?? null,
    referenceNo: input.referenceNo?.trim() || null,
    amountMinor: input.amountMinor,
    description: input.note || label,
    journalEntryId: jeId,
    createdBy: input.actor,
    createdAt,
  };
  const { audit, outboxEvent } = await appendAuditAndOutbox(state, {
    orgId: input.orgId,
    branchId: input.branchId,
    actor: input.actor,
    action: 'TREASURY_TRANSFER',
    resourceType: 'voucher',
    resourceId: voucherNo,
    summary: `${label}: ${(input.amountMinor / 100).toFixed(2)} SDG`,
    eventType: 'treasury.transferred',
  });
  return {
    ok: true,
    state: {
      ...state,
      journals: [je, ...state.journals],
      vouchers: [voucher, ...(state.vouchers ?? [])],
      auditLogs: [audit, ...state.auditLogs],
      outbox: [outboxEvent, ...state.outbox],
      journalSeq: state.journalSeq + 1,
    },
  };
}

export async function postExpenseVoucher(
  state: ErpState,
  input: {
    orgId: string;
    branchId: string;
    actor: string;
    category: string;
    amountMinor: number;
    method: 'cash' | 'bank';
  }
): Promise<{ ok: true; state: ErpState } | { ok: false; error: string }> {
  if (!input.category.trim() || input.amountMinor <= 0) {
    return { ok: false, error: 'Expense description and positive amount are required' };
  }
  const createdAt = new Date().toISOString();
  const voucherNo = `EXP-${Date.now().toString().slice(-6)}`;
  const jeId = makeId('je');
  const creditAcc = input.method === 'cash' ? '1010' : '1020';
  const je: JournalEntry = {
    id: jeId,
    orgId: input.orgId,
    branchId: input.branchId,
    entryNo: `JE-2026-${String(state.journalSeq).padStart(4, '0')}`,
    date: createdAt.slice(0, 10),
    description: `Operating Expense (${voucherNo}): ${input.category.trim()}`,
    sourceType: input.method,
    sourceId: voucherNo,
    status: 'posted',
    lines: [
      { accountId: findAccountByCode(state, input.orgId, '5100'), debitMinor: input.amountMinor, creditMinor: 0 },
      { accountId: findAccountByCode(state, input.orgId, creditAcc), debitMinor: 0, creditMinor: input.amountMinor },
    ],
    createdBy: input.actor,
    createdAt,
  };
  const voucher: PaymentVoucher = {
    id: makeId('vch'),
    orgId: input.orgId,
    branchId: input.branchId,
    voucherNo,
    type: 'expense',
    counterpartyName: input.category.trim(),
    paymentMethod: input.method,
    amountMinor: input.amountMinor,
    description: input.category.trim(),
    journalEntryId: jeId,
    createdBy: input.actor,
    createdAt,
  };
  const { audit, outboxEvent } = await appendAuditAndOutbox(state, {
    orgId: input.orgId,
    branchId: input.branchId,
    actor: input.actor,
    action: 'EXPENSE_POSTED',
    resourceType: 'voucher',
    resourceId: voucherNo,
    summary: `Expense "${input.category.trim()}": ${(input.amountMinor / 100).toFixed(2)} SDG (${input.method})`,
    eventType: 'expense.posted',
  });
  return {
    ok: true,
    state: {
      ...state,
      journals: [je, ...state.journals],
      vouchers: [voucher, ...(state.vouchers ?? [])],
      auditLogs: [audit, ...state.auditLogs],
      outbox: [outboxEvent, ...state.outbox],
      journalSeq: state.journalSeq + 1,
    },
  };
}

export function countBankAccountReferences(
  state: ErpState,
  orgId: string,
  bankId: string,
): { total: number; sales: number; purchases: number; claims: number; vouchers: number } {
  const sales = state.sales.filter(
    (s) =>
      s.orgId === orgId &&
      (s.bankId === bankId || (s.payments ?? []).some((p) => p.bankId === bankId)),
  ).length;
  const purchases = state.purchases.filter((p) => p.orgId === orgId && p.bankId === bankId).length;
  const claims = (state.medicalClaimPayments ?? []).filter(
    (c) => c.orgId === orgId && c.bankId === bankId,
  ).length;
  const vouchers = (state.vouchers ?? []).filter(
    (v) => v.orgId === orgId && v.bankId === bankId,
  ).length;
  return { total: sales + purchases + claims + vouchers, sales, purchases, claims, vouchers };
}

export async function addBankAccount(
  state: ErpState,
  input: {
    orgId: string;
    branchId: string;
    actor: string;
    bankName: string;
    accountNumber: string;
    currency: 'SDG' | 'USD' | 'SAR';
    accountHolderName?: string;
    paymentAppType?: BankPaymentAppType;
    description?: string;
  }
): Promise<{ ok: true; state: ErpState; bank: BankAccount } | { ok: false; error: string }> {
  if (!input.bankName.trim() || !input.accountNumber.trim()) {
    return { ok: false, error: 'اسم البنك/التطبيق ورقم الحساب مطلوبان' };
  }
  const normalizedAcct = input.accountNumber.trim().toLowerCase();
  const duplicate = state.banks.some(
    (b) => b.orgId === input.orgId && b.accountNumber.trim().toLowerCase() === normalizedAcct,
  );
  if (duplicate) {
    return { ok: false, error: 'رقم الحساب مسجل مسبقاً ضمن حسابات الصيدلية.' };
  }
  const now = new Date().toISOString();
  const acct: BankAccount = {
    id: makeId('bnk'),
    orgId: input.orgId,
    bankName: input.bankName.trim(),
    accountNumber: input.accountNumber.trim(),
    accountHolderName: input.accountHolderName?.trim() || undefined,
    paymentAppType: input.paymentAppType ?? 'bank',
    description: input.description?.trim() || undefined,
    currency: input.currency,
    glAccountId: findAccountByCode(state, input.orgId, '1020'),
    isActive: true,
    updatedAt: now,
    updatedBy: input.actor,
  };
  const { audit, outboxEvent } = await appendAuditAndOutbox(state, {
    orgId: input.orgId,
    branchId: input.branchId,
    actor: input.actor,
    action: 'BANK_ACCOUNT_CREATED',
    resourceType: 'bank',
    resourceId: acct.accountNumber,
    summary: `Added ${acct.paymentAppType}: ${acct.bankName} (${acct.currency})${acct.accountHolderName ? ` — Holder: ${acct.accountHolderName}` : ''}`,
    eventType: 'bank.created',
  });
  return {
    ok: true,
    bank: acct,
    state: {
      ...state,
      banks: [...state.banks, acct],
      auditLogs: [audit, ...state.auditLogs],
      outbox: [outboxEvent, ...state.outbox],
    },
  };
}

export async function updateBankAccount(
  state: ErpState,
  input: {
    orgId: string;
    branchId: string;
    actor: string;
    bankId: string;
    bankName: string;
    accountNumber: string;
    accountHolderName?: string;
    paymentAppType?: BankPaymentAppType;
    description?: string;
    currency: 'SDG' | 'USD' | 'SAR';
    isActive: boolean;
    callerPermissions?: PermissionId[];
    isSystemAdmin?: boolean;
  }
): Promise<{ ok: true; state: ErpState; bank: BankAccount } | { ok: false; error: string }> {
  if (
    !input.isSystemAdmin &&
    input.callerPermissions &&
    !input.callerPermissions.includes('banks.edit')
  ) {
    return { ok: false, error: 'ليس لديك صلاحية تعديل بيانات الحسابات البنكية.' };
  }
  const existing = state.banks.find((b) => b.id === input.bankId && b.orgId === input.orgId);
  if (!existing) return { ok: false, error: 'الحساب البنكي غير موجود.' };
  if (!input.bankName.trim() || !input.accountNumber.trim()) {
    return { ok: false, error: 'اسم البنك/التطبيق ورقم الحساب مطلوبان.' };
  }
  const normalizedAcct = input.accountNumber.trim().toLowerCase();
  const duplicate = state.banks.some(
    (b) =>
      b.orgId === input.orgId &&
      b.id !== existing.id &&
      b.accountNumber.trim().toLowerCase() === normalizedAcct,
  );
  if (duplicate) {
    return { ok: false, error: 'رقم الحساب مستخدم لحساب بنكي آخر.' };
  }
  const now = new Date().toISOString();
  const updated: BankAccount = {
    ...existing,
    bankName: input.bankName.trim(),
    accountNumber: input.accountNumber.trim(),
    accountHolderName: input.accountHolderName?.trim() || undefined,
    paymentAppType: input.paymentAppType ?? existing.paymentAppType ?? 'bank',
    description: input.description?.trim() || undefined,
    currency: input.currency,
    isActive: input.isActive,
    updatedAt: now,
    updatedBy: input.actor,
  };
  const beforeSummary = `${existing.bankName} | ${existing.accountHolderName ?? '-'} | ${existing.accountNumber} | ${existing.paymentAppType ?? 'bank'} | ${existing.isActive === false ? 'inactive' : 'active'}`;
  const afterSummary = `${updated.bankName} | ${updated.accountHolderName ?? '-'} | ${updated.accountNumber} | ${updated.paymentAppType ?? 'bank'} | ${updated.isActive === false ? 'inactive' : 'active'}`;
  const { audit, outboxEvent } = await appendAuditAndOutbox(state, {
    orgId: input.orgId,
    branchId: input.branchId,
    actor: input.actor,
    action: 'BANK_ACCOUNT_UPDATED',
    resourceType: 'bank',
    resourceId: updated.accountNumber,
    summary: `Before: [${beforeSummary}] → After: [${afterSummary}]`,
    eventType: 'bank.updated',
  });
  return {
    ok: true,
    bank: updated,
    state: {
      ...state,
      banks: state.banks.map((b) => (b.id === updated.id ? updated : b)),
      auditLogs: [audit, ...state.auditLogs],
      outbox: [outboxEvent, ...state.outbox],
    },
  };
}

export async function toggleBankAccountStatus(
  state: ErpState,
  input: {
    orgId: string;
    branchId: string;
    actor: string;
    bankId: string;
    isActive: boolean;
    callerPermissions?: PermissionId[];
    isSystemAdmin?: boolean;
  }
): Promise<{ ok: true; state: ErpState } | { ok: false; error: string }> {
  if (
    !input.isSystemAdmin &&
    input.callerPermissions &&
    !input.callerPermissions.includes('banks.deactivate')
  ) {
    return { ok: false, error: 'ليس لديك صلاحية تفعيل أو أرشفة الحسابات البنكية.' };
  }
  const bank = state.banks.find((b) => b.id === input.bankId && b.orgId === input.orgId);
  if (!bank) return { ok: false, error: 'Bank account not found' };
  const now = new Date().toISOString();
  const { audit, outboxEvent } = await appendAuditAndOutbox(state, {
    orgId: input.orgId,
    branchId: input.branchId,
    actor: input.actor,
    action: input.isActive ? 'BANK_ACCOUNT_ACTIVATED' : 'BANK_ACCOUNT_DEACTIVATED',
    resourceType: 'bank',
    resourceId: bank.accountNumber,
    summary: `${input.isActive ? 'Activated' : 'Deactivated/Archived'} bank account ${bank.bankName}`,
    eventType: 'bank.status_updated',
  });
  return {
    ok: true,
    state: {
      ...state,
      banks: state.banks.map((b) =>
        b.id === bank.id ? { ...b, isActive: input.isActive, updatedAt: now, updatedBy: input.actor } : b
      ),
      auditLogs: [audit, ...state.auditLogs],
      outbox: [outboxEvent, ...state.outbox],
    },
  };
}

export async function deleteOrDeactivateBankAccount(
  state: ErpState,
  input: {
    orgId: string;
    branchId: string;
    actor: string;
    bankId: string;
    mode: 'delete' | 'deactivate';
    callerPermissions?: PermissionId[];
    isSystemAdmin?: boolean;
  }
): Promise<
  | { ok: true; state: ErpState; action: 'deleted' | 'deactivated' }
  | { ok: false; error: string; hasReferences?: boolean; referenceCount?: number }
> {
  const bank = state.banks.find((b) => b.id === input.bankId && b.orgId === input.orgId);
  if (!bank) return { ok: false, error: 'الحساب البنكي غير موجود.' };

  if (input.mode === 'deactivate') {
    const res = await toggleBankAccountStatus(state, {
      orgId: input.orgId,
      branchId: input.branchId,
      actor: input.actor,
      bankId: input.bankId,
      isActive: false,
      callerPermissions: input.callerPermissions,
      isSystemAdmin: input.isSystemAdmin,
    });
    if (!res.ok) return res;
    return { ok: true, state: res.state, action: 'deactivated' };
  }

  if (
    !input.isSystemAdmin &&
    input.callerPermissions &&
    !input.callerPermissions.includes('banks.delete')
  ) {
    return { ok: false, error: 'ليس لديك صلاحية حذف الحسابات البنكية نهائياً.' };
  }

  const refs = countBankAccountReferences(state, input.orgId, bank.id);
  if (refs.total > 0) {
    return {
      ok: false,
      hasReferences: true,
      referenceCount: refs.total,
      error: `لا يمكن حذف هذا الحساب نهائياً لأنه مرتبط بـ ${refs.total} معاملة تاريخية (مبيعات: ${refs.sales}، مشتريات: ${refs.purchases}، مطالبات: ${refs.claims}، سندات: ${refs.vouchers}). يمكنك تعطيله/أرشفته بأمان مع الحفاظ على السجلات التاريخية.`,
    };
  }

  const { audit, outboxEvent } = await appendAuditAndOutbox(state, {
    orgId: input.orgId,
    branchId: input.branchId,
    actor: input.actor,
    action: 'BANK_ACCOUNT_DELETED',
    resourceType: 'bank',
    resourceId: bank.accountNumber,
    summary: `Permanently deleted unlinked bank account ${bank.bankName} (${bank.accountNumber})`,
    eventType: 'bank.deleted',
  });
  return {
    ok: true,
    action: 'deleted',
    state: {
      ...state,
      banks: state.banks.filter((b) => b.id !== bank.id),
      auditLogs: [audit, ...state.auditLogs],
      outbox: [outboxEvent, ...state.outbox],
    },
  };
}

export async function recordAuditReportExport(
  state: ErpState,
  input: {
    orgId: string;
    branchId: string;
    actor: string;
    reportTitle: string;
    format: 'csv' | 'pdf_print';
    periodLabel: string;
  }
): Promise<ErpState> {
  const { audit, outboxEvent } = await appendAuditAndOutbox(state, {
    orgId: input.orgId,
    branchId: input.branchId,
    actor: input.actor,
    action: 'PERIOD_AUDIT_EXPORTED',
    resourceType: 'report',
    resourceId: input.format,
    summary: `Exported ${input.reportTitle} (${input.periodLabel}) as ${input.format}`,
    eventType: 'report.exported',
  });
  return {
    ...state,
    auditLogs: [audit, ...state.auditLogs],
    outbox: [outboxEvent, ...state.outbox],
  };
}

export async function toggleCashboxShift(
  state: ErpState,
  input: { orgId: string; branchId: string; actor: string; cashboxId: string; open: boolean }
): Promise<{ ok: true; state: ErpState } | { ok: false; error: string }> {
  const cb = state.cashboxes.find((c) => c.id === input.cashboxId && c.orgId === input.orgId);
  if (!cb) return { ok: false, error: 'Cashbox not found' };
  const now = new Date().toISOString();
  const { audit, outboxEvent } = await appendAuditAndOutbox(state, {
    orgId: input.orgId,
    branchId: input.branchId,
    actor: input.actor,
    action: input.open ? 'SHIFT_OPENED' : 'SHIFT_CLOSED',
    resourceType: 'cashbox',
    resourceId: cb.id,
    summary: `${input.open ? 'Opened' : 'Closed'} shift for ${cb.nameEn}`,
    eventType: input.open ? 'shift.opened' : 'shift.closed',
  });
  return {
    ok: true,
    state: {
      ...state,
      cashboxes: state.cashboxes.map((c) =>
        c.id === cb.id ? { ...c, isShiftOpen: input.open, shiftOpenedAt: input.open ? now : c.shiftOpenedAt } : c
      ),
      auditLogs: [audit, ...state.auditLogs],
      outbox: [outboxEvent, ...state.outbox],
    },
  };
}

export async function verifyAuditChain(
  auditLogs: AuditLogEntry[]
): Promise<{ valid: boolean; checked: number; brokenAtId?: string; reason?: string }> {
  // auditLogs are stored newest-first; reverse to verify from GENESIS forward
  const chronological = [...auditLogs].reverse();
  let expectedPrev = 'GENESIS';
  for (let i = 0; i < chronological.length; i++) {
    const entry = chronological[i];
    if (entry.prevHash !== expectedPrev) {
      return {
        valid: false,
        checked: i + 1,
        brokenAtId: entry.id,
        reason: `prevHash mismatch (expected ${expectedPrev.slice(0, 8)}, got ${entry.prevHash.slice(0, 8)})`,
      };
    }
    if (entry.id !== 'aud-genesis') {
      const recomputed = (
        await computeAuditHash(
          `${entry.prevHash}|${entry.id}|${entry.orgId}|${entry.branchId}|${entry.actor}|${entry.action}|${entry.resourceType}|${entry.resourceId}|${entry.summary}|${entry.createdAt}`
        )
      ).slice(0, 32);
      if (recomputed !== entry.entryHash) {
        return {
          valid: false,
          checked: i + 1,
          brokenAtId: entry.id,
          reason: 'entryHash digest tampered or corrupted',
        };
      }
    }
    expectedPrev = entry.entryHash;
  }
  return { valid: true, checked: chronological.length };
}

export async function addGlAccount(
  state: ErpState,
  input: {
    orgId: string;
    branchId: string;
    actor: string;
    code: string;
    nameAr: string;
    nameEn: string;
    type: 'asset' | 'liability' | 'equity' | 'revenue' | 'expense';
  }
): Promise<{ ok: true; state: ErpState } | { ok: false; error: string }> {
  const code = input.code.trim();
  const nameAr = input.nameAr.trim();
  const nameEn = (input.nameEn.trim() || nameAr);
  if (!/^\d{3,8}$/.test(code)) {
    return { ok: false, error: 'Account code must be 3 to 8 digits' };
  }
  if (!nameAr) {
    return { ok: false, error: 'Account Arabic name is required' };
  }
  const exists = state.accounts.some((a) => a.orgId === input.orgId && a.code === code);
  if (exists) {
    return { ok: false, error: `Account code ${code} already exists in this organization` };
  }
  const newAcc = {
    id: makeId('acc'),
    orgId: input.orgId,
    code,
    nameAr,
    nameEn,
    type: input.type,
  };
  const { audit, outboxEvent } = await appendAuditAndOutbox(state, {
    orgId: input.orgId,
    branchId: input.branchId,
    actor: input.actor,
    action: 'GL_ACCOUNT_CREATED',
    resourceType: 'account',
    resourceId: newAcc.code,
    summary: `Added GL account ${newAcc.code} — ${newAcc.nameEn} (${newAcc.type})`,
    eventType: 'account.created',
  });
  return {
    ok: true,
    state: {
      ...state,
      accounts: [...state.accounts, newAcc].sort((a, b) => a.code.localeCompare(b.code)),
      auditLogs: [audit, ...state.auditLogs],
      outbox: [outboxEvent, ...state.outbox],
    },
  };
}

export interface SystemIntegrityReport {
  checkedAt: string;
  storageBytes: number;
  orgJournalsCount: number;
  unbalancedJournals: string[];
  trialBalanceDiffMinor: number;
  negativeStockBatches: string[];
  duplicateBarcodes: string[];
  auditValid: boolean;
  auditChecked: number;
  auditReason?: string;
  pendingOutbox: number;
  conflictOutbox: number;
  overallOk: boolean;
}

export async function runSystemIntegrityAudit(
  state: ErpState,
  orgId: string
): Promise<SystemIntegrityReport> {
  const orgJournals = state.journals.filter((j) => j.orgId === orgId);
  const unbalancedJournals: string[] = [];
  for (const je of orgJournals) {
    const dr = je.lines.reduce((s, l) => s + l.debitMinor, 0);
    const cr = je.lines.reduce((s, l) => s + l.creditMinor, 0);
    if (dr !== cr) unbalancedJournals.push(je.entryNo);
  }

  const orgAccounts = state.accounts.filter((a) => a.orgId === orgId);
  let totalDr = 0;
  let totalCr = 0;
  for (const acc of orgAccounts) {
    const bal = computeAccountBalanceMinor(state, acc.id);
    totalDr += bal.debitMinor;
    totalCr += bal.creditMinor;
  }
  const trialBalanceDiffMinor = totalDr - totalCr;

  const negativeStockBatches = state.batches
    .filter((b) => b.orgId === orgId && b.qty < 0)
    .map((b) => b.lotNumber);

  const seenBarcodes = new Set<string>();
  const duplicateBarcodes: string[] = [];
  for (const p of state.products.filter((x) => x.orgId === orgId)) {
    const key = p.barcode.trim().toLowerCase();
    if (seenBarcodes.has(key)) duplicateBarcodes.push(p.barcode);
    else seenBarcodes.add(key);
  }

  const auditRes = await verifyAuditChain(state.auditLogs);
  const orgOutbox = state.outbox.filter((e) => e.orgId === orgId);
  const pendingOutbox = orgOutbox.filter((e) => e.status === 'pending' || e.status === 'retry_wait').length;
  const conflictOutbox = orgOutbox.filter((e) => e.status === 'conflict').length;
  const storageBytes = new TextEncoder().encode(JSON.stringify(state)).length;

  const overallOk =
    unbalancedJournals.length === 0 &&
    trialBalanceDiffMinor === 0 &&
    negativeStockBatches.length === 0 &&
    duplicateBarcodes.length === 0 &&
    auditRes.valid &&
    conflictOutbox === 0;

  return {
    checkedAt: new Date().toISOString(),
    storageBytes,
    orgJournalsCount: orgJournals.length,
    unbalancedJournals,
    trialBalanceDiffMinor,
    negativeStockBatches,
    duplicateBarcodes,
    auditValid: auditRes.valid,
    auditChecked: auditRes.checked,
    auditReason: auditRes.reason,
    pendingOutbox,
    conflictOutbox,
    overallOk,
  };
}

// ---------- Medical Contracts, Institutions & Claims Operations ----------

export async function upsertMedicalInstitution(
  state: ErpState,
  input: {
    orgId: string;
    branchId: string;
    actor: string;
    canCreate?: boolean;
    canEdit?: boolean;
    institution: {
      id?: string;
      code: string;
      nameAr: string;
      nameEn: string;
      contractNumber: string;
      startDate: string;
      endDate: string;
      status: MedicalInstitution['status'];
      eligibleCategories: string[];
      allowCustomerDiscounts: boolean;
      requiresBeneficiaryCode: boolean;
      requiresBeneficiaryName: boolean;
      requiresBeneficiaryType: boolean;
      requiresRelationship: boolean;
      requiresPrescriptionNo: boolean;
      claimsCycleDays: number;
      claimsContact?: string;
      notes?: string;
      attachmentNote?: string;
    };
  },
): Promise<{ ok: true; state: ErpState; institution: MedicalInstitution } | { ok: false; error: string }> {
  const data = input.institution;
  const isEdit = Boolean(data.id);
  if (isEdit && input.canEdit === false) {
    return { ok: false, error: 'You do not have permission to edit medical contract institutions.' };
  }
  if (!isEdit && input.canCreate === false) {
    return { ok: false, error: 'You do not have permission to create medical contract institutions.' };
  }

  const code = data.code.trim().toUpperCase();
  const nameAr = data.nameAr.trim();
  const nameEn = (data.nameEn.trim() || nameAr);
  const contractNumber = data.contractNumber.trim();
  if (!/^[A-Z0-9_-]{2,16}$/.test(code)) {
    return { ok: false, error: 'Institution code must be 2–16 alphanumeric characters.' };
  }
  if (!nameAr) return { ok: false, error: 'Institution Arabic name is required.' };
  if (!contractNumber) return { ok: false, error: 'Contract number is required.' };
  if (!isValidIsoDate(data.startDate) || !isValidIsoDate(data.endDate)) {
    return { ok: false, error: 'Contract start and expiration dates must be valid YYYY-MM-DD dates.' };
  }
  if (data.endDate < data.startDate) {
    return { ok: false, error: 'Contract expiration date cannot precede start date.' };
  }
  if (!Number.isFinite(data.claimsCycleDays) || data.claimsCycleDays < 1 || data.claimsCycleDays > 365) {
    return { ok: false, error: 'Claims cycle days must be between 1 and 365.' };
  }

  const existingList = state.medicalInstitutions ?? [];
  const duplicateCode = existingList.some(
    (i) => i.orgId === input.orgId && i.code.toUpperCase() === code && i.id !== data.id,
  );
  if (duplicateCode) {
    return { ok: false, error: `Institution code "${code}" already exists in this organization.` };
  }

  const nowIso = new Date().toISOString();
  const prev = data.id ? existingList.find((i) => i.id === data.id && i.orgId === input.orgId) : undefined;
  if (isEdit && !prev) {
    return { ok: false, error: 'Institution not found.' };
  }

  const record: MedicalInstitution = {
    id: prev?.id ?? makeId('inst'),
    orgId: input.orgId,
    code,
    nameAr,
    nameEn,
    contractNumber,
    startDate: data.startDate,
    endDate: data.endDate,
    status: data.status,
    eligibleCategories: data.eligibleCategories.map((c) => c.trim()).filter(Boolean),
    allowCustomerDiscounts: Boolean(data.allowCustomerDiscounts),
    requiresBeneficiaryCode: Boolean(data.requiresBeneficiaryCode),
    requiresBeneficiaryName: Boolean(data.requiresBeneficiaryName),
    requiresBeneficiaryType: Boolean(data.requiresBeneficiaryType),
    requiresRelationship: Boolean(data.requiresRelationship),
    requiresPrescriptionNo: false,
    claimsCycleDays: Math.round(data.claimsCycleDays),
    claimsContact: data.claimsContact?.trim() ?? '',
    notes: data.notes?.trim() ?? '',
    attachmentNote: data.attachmentNote?.trim() ?? '',
    receivableGlCode: prev?.receivableGlCode ?? MEDICAL_RECEIVABLE_GL_CODE,
    createdBy: prev?.createdBy ?? input.actor,
    createdAt: prev?.createdAt ?? nowIso,
    updatedAt: nowIso,
  };

  // Ensure GL account 1120 exists for this org
  const has1120 = state.accounts.some((a) => a.orgId === input.orgId && a.code === MEDICAL_RECEIVABLE_GL_CODE);
  const nextAccounts = has1120 ? state.accounts : [...state.accounts, buildMedicalReceivableAccount(input.orgId)];

  const nextInstitutions = prev
    ? existingList.map((i) => (i.id === prev.id ? record : i))
    : [...existingList, record];

  const { audit, outboxEvent } = await appendAuditAndOutbox(state, {
    orgId: input.orgId,
    branchId: input.branchId,
    actor: input.actor,
    action: prev ? 'CONTRACT_INSTITUTION_UPDATED' : 'CONTRACT_INSTITUTION_CREATED',
    resourceType: 'medical_institution',
    resourceId: record.code,
    summary: `${prev ? 'Updated' : 'Created'} medical institution ${record.nameEn} (${record.code}, status=${record.status}, contract=${record.contractNumber})`,
    eventType: prev ? 'contract.institution_updated' : 'contract.institution_created',
  });

  return {
    ok: true,
    institution: record,
    state: {
      ...state,
      accounts: nextAccounts,
      medicalInstitutions: nextInstitutions,
      auditLogs: [audit, ...state.auditLogs],
      outbox: [outboxEvent, ...state.outbox],
    },
  };
}

export async function saveMedicalContractRuleVersion(
  state: ErpState,
  input: {
    orgId: string;
    branchId: string;
    actor: string;
    canManageRules?: boolean;
    rule: {
      institutionId: string;
      nameAr: string;
      nameEn: string;
      beneficiaryScope: MedicalContractRule['beneficiaryScope'];
      patientRateBps: number;
      institutionRateBps: number;
      coverageLimitMinor: number | null;
      maxPatientContributionMinor: number | null;
      excessPaidByPatient: boolean;
      allowCustomerDiscounts: boolean;
      eligibleProductCategories: string[];
      effectiveFrom: string;
      effectiveTo: string | null;
      isActive: boolean;
      supersedesRuleId?: string | null;
      deactivateConflicting?: boolean;
    };
  },
): Promise<{ ok: true; state: ErpState; rule: MedicalContractRule } | { ok: false; error: string }> {
  if (input.canManageRules === false) {
    return { ok: false, error: 'You do not have permission to manage contract rules.' };
  }
  const inst = (state.medicalInstitutions ?? []).find(
    (i) => i.id === input.rule.institutionId && i.orgId === input.orgId,
  );
  if (!inst) return { ok: false, error: 'Institution not found.' };

  const validation = validateContractRule(input.rule);
  if (!validation.valid) {
    return { ok: false, error: validation.errors.join(' ') };
  }

  const existingRules = state.medicalContractRules ?? [];
  const scopeRules = existingRules.filter(
    (r) =>
      r.orgId === input.orgId &&
      r.institutionId === input.rule.institutionId &&
      r.beneficiaryScope === input.rule.beneficiaryScope,
  );
  const maxVersion = scopeRules.reduce((max, r) => Math.max(max, r.version), 0);
  const nextVersion = maxVersion + 1;

  const newRuleId = makeId('rule');
  const conflicts = detectRuleConflicts(
    existingRules.filter((r) => r.orgId === input.orgId),
    {
      id: newRuleId,
      institutionId: input.rule.institutionId,
      beneficiaryScope: input.rule.beneficiaryScope,
      effectiveFrom: input.rule.effectiveFrom,
      effectiveTo: input.rule.effectiveTo,
      isActive: input.rule.isActive,
      supersedesRuleId: input.rule.supersedesRuleId ?? null,
    },
  );
  if (conflicts.length > 0 && !input.rule.deactivateConflicting) {
    return {
      ok: false,
      error: `Date range conflicts with active rule v${conflicts[0].version} (${conflicts[0].nameEn}). Confirm replacing the overlapping rule.`,
    };
  }

  const nowIso = new Date().toISOString();
  const newRule: MedicalContractRule = {
    id: newRuleId,
    orgId: input.orgId,
    institutionId: inst.id,
    version: nextVersion,
    nameAr: input.rule.nameAr.trim() || `${inst.nameAr} — إصدار ${nextVersion}`,
    nameEn: input.rule.nameEn.trim() || `${inst.nameEn} — Rule v${nextVersion}`,
    beneficiaryScope: input.rule.beneficiaryScope,
    patientRateBps: input.rule.patientRateBps,
    institutionRateBps: input.rule.institutionRateBps,
    coverageLimitMinor: input.rule.coverageLimitMinor,
    maxPatientContributionMinor: input.rule.maxPatientContributionMinor,
    excessPaidByPatient: Boolean(input.rule.excessPaidByPatient),
    allowCustomerDiscounts: Boolean(input.rule.allowCustomerDiscounts),
    eligibleProductCategories: input.rule.eligibleProductCategories.map((c) => c.trim()).filter(Boolean),
    effectiveFrom: input.rule.effectiveFrom,
    effectiveTo: input.rule.effectiveTo,
    isActive: Boolean(input.rule.isActive),
    supersedesRuleId: input.rule.supersedesRuleId ?? (conflicts[0]?.id ?? null),
    createdBy: input.actor,
    createdAt: nowIso,
  };

  const conflictIds = new Set(conflicts.map((c) => c.id));
  const updatedRules = existingRules.map((r) => {
    if (
      r.id === input.rule.supersedesRuleId ||
      (input.rule.deactivateConflicting && conflictIds.has(r.id))
    ) {
      return { ...r, isActive: false };
    }
    return r;
  });

  // Historical invoices and existing claims are NEVER touched — only future invoices read the new version.
  const { audit, outboxEvent } = await appendAuditAndOutbox(state, {
    orgId: input.orgId,
    branchId: input.branchId,
    actor: input.actor,
    action: 'CONTRACT_RULE_VERSION_ACTIVATED',
    resourceType: 'medical_contract_rule',
    resourceId: `${inst.code}-v${newRule.version}`,
    summary: `Saved ${inst.code} rule v${newRule.version} (${newRule.beneficiaryScope}): pt=${(newRule.patientRateBps / 100).toFixed(2)}%, inst=${(newRule.institutionRateBps / 100).toFixed(2)}%, limit=${newRule.coverageLimitMinor !== null ? (newRule.coverageLimitMinor / 100).toFixed(2) : 'unlimited'} SDG`,
    eventType: 'contract.rule_updated',
  });

  return {
    ok: true,
    rule: newRule,
    state: {
      ...state,
      medicalContractRules: [newRule, ...updatedRules],
      auditLogs: [audit, ...state.auditLogs],
      outbox: [outboxEvent, ...state.outbox],
    },
  };
}

export async function toggleMedicalContractRuleActive(
  state: ErpState,
  input: {
    orgId: string;
    branchId: string;
    actor: string;
    ruleId: string;
    isActive: boolean;
    canManageRules?: boolean;
  },
): Promise<{ ok: true; state: ErpState } | { ok: false; error: string }> {
  if (input.canManageRules === false) {
    return { ok: false, error: 'You do not have permission to manage contract rules.' };
  }
  const existing = (state.medicalContractRules ?? []).find(
    (r) => r.id === input.ruleId && r.orgId === input.orgId,
  );
  if (!existing) return { ok: false, error: 'Rule not found.' };
  if (input.isActive) {
    const conflicts = detectRuleConflicts(
      (state.medicalContractRules ?? []).filter((r) => r.orgId === input.orgId),
      { ...existing, isActive: true },
    );
    if (conflicts.length > 0) {
      return {
        ok: false,
        error: `Cannot activate rule v${existing.version}: overlaps with active rule v${conflicts[0].version}.`,
      };
    }
  }
  const { audit, outboxEvent } = await appendAuditAndOutbox(state, {
    orgId: input.orgId,
    branchId: input.branchId,
    actor: input.actor,
    action: input.isActive ? 'CONTRACT_RULE_ENABLED' : 'CONTRACT_RULE_DISABLED',
    resourceType: 'medical_contract_rule',
    resourceId: existing.id,
    summary: `${input.isActive ? 'Activated' : 'Deactivated'} contract rule v${existing.version} (${existing.nameEn})`,
    eventType: 'contract.rule_toggled',
  });
  return {
    ok: true,
    state: {
      ...state,
      medicalContractRules: (state.medicalContractRules ?? []).map((r) =>
        r.id === existing.id ? { ...r, isActive: input.isActive } : r,
      ),
      auditLogs: [audit, ...state.auditLogs],
      outbox: [outboxEvent, ...state.outbox],
    },
  };
}

export async function submitMonthlyClaimBatch(
  state: ErpState,
  input: {
    orgId: string;
    branchId: string;
    actor: string;
    institutionId: string;
    referenceNo: string;
    periodStart: string;
    periodEnd: string;
    claimIds: string[];
    notes?: string;
    canSubmitClaims?: boolean;
  },
): Promise<{ ok: true; state: ErpState; submission: MedicalClaimSubmission } | { ok: false; error: string }> {
  if (input.canSubmitClaims === false) {
    return { ok: false, error: 'You do not have permission to submit medical claims.' };
  }
  const inst = (state.medicalInstitutions ?? []).find(
    (i) => i.id === input.institutionId && i.orgId === input.orgId,
  );
  if (!inst) return { ok: false, error: 'Institution not found.' };
  const refNo = input.referenceNo.trim();
  if (!refNo) return { ok: false, error: 'Claim submission reference number is required.' };
  if (!isValidIsoDate(input.periodStart) || !isValidIsoDate(input.periodEnd) || input.periodEnd < input.periodStart) {
    return { ok: false, error: 'Valid claim period start and end dates are required.' };
  }

  const dupRef = (state.medicalClaimSubmissions ?? []).some(
    (s) =>
      s.orgId === input.orgId &&
      s.institutionId === inst.id &&
      s.referenceNo.toLowerCase() === refNo.toLowerCase(),
  );
  if (dupRef) {
    return { ok: false, error: `Submission reference "${refNo}" already exists for ${inst.nameEn}.` };
  }

  const orgClaims = (state.medicalClaims ?? []).filter((c) => c.orgId === input.orgId);
  const check = validateClaimSubmissionSelection(orgClaims, inst.id, input.claimIds);
  if (!check.ok) return { ok: false, error: check.error };

  const nowIso = new Date().toISOString();
  const submission: MedicalClaimSubmission = {
    id: makeId('sub'),
    orgId: input.orgId,
    branchId: input.branchId,
    institutionId: inst.id,
    institutionNameSnapshot: inst.nameEn,
    referenceNo: refNo,
    periodStart: input.periodStart,
    periodEnd: input.periodEnd,
    claimIds: check.selectedClaims.map((c) => c.id),
    invoiceCount: check.selectedClaims.length,
    totalClaimedMinor: check.totalMinor,
    notes: input.notes?.trim() ?? '',
    submittedBy: input.actor,
    submittedAt: nowIso,
  };

  const selectedSet = new Set(submission.claimIds);
  const updatedClaims = (state.medicalClaims ?? []).map((c) =>
    selectedSet.has(c.id)
      ? {
          ...c,
          status: 'submitted' as const,
          submissionId: submission.id,
          submissionRefNo: refNo,
          submittedAt: nowIso,
          updatedAt: nowIso,
        }
      : c,
  );

  const { audit, outboxEvent } = await appendAuditAndOutbox(state, {
    orgId: input.orgId,
    branchId: input.branchId,
    actor: input.actor,
    action: 'MEDICAL_CLAIMS_SUBMITTED',
    resourceType: 'medical_claim_submission',
    resourceId: refNo,
    summary: `Submitted ${submission.invoiceCount} claim(s) to ${inst.nameEn} (${refNo}, ${(submission.totalClaimedMinor / 100).toFixed(2)} SDG)`,
    eventType: 'claims.submitted',
  });

  return {
    ok: true,
    submission,
    state: {
      ...state,
      medicalClaims: updatedClaims,
      medicalClaimSubmissions: [submission, ...(state.medicalClaimSubmissions ?? [])],
      auditLogs: [audit, ...state.auditLogs],
      outbox: [outboxEvent, ...state.outbox],
    },
  };
}

export async function recordInstitutionPayment(
  state: ErpState,
  input: {
    orgId: string;
    branchId: string;
    actor: string;
    claimId: string;
    amountMinor: number;
    method: 'cash' | 'bank';
    bankId?: string | null;
    referenceNo?: string;
    notes?: string;
    canRecordPayments?: boolean;
  },
): Promise<{ ok: true; state: ErpState; payment: MedicalClaimPayment } | { ok: false; error: string }> {
  if (input.canRecordPayments === false) {
    return { ok: false, error: 'You do not have permission to record institutional payments.' };
  }
  const claim = (state.medicalClaims ?? []).find((c) => c.id === input.claimId && c.orgId === input.orgId);
  if (!claim) return { ok: false, error: 'Claim not found.' };

  let selectedBank: BankAccount | undefined;
  if (input.method === 'bank') {
    const bankId = (input.bankId ?? '').trim();
    if (!bankId) {
      return { ok: false, error: 'يرجى اختيار البنك لإتمام الدفع عبر "بنكي".' };
    }
    selectedBank = state.banks.find((b) => b.id === bankId && b.orgId === input.orgId);
    if (!selectedBank) {
      return { ok: false, error: 'البنك المحدد غير موجود ضمن بنوك المؤسسة.' };
    }
    if (selectedBank.isActive === false) {
      return { ok: false, error: `البنك "${selectedBank.bankName}" غير نشط.` };
    }
  }

  const calc = computeClaimAfterPayment(claim, input.amountMinor);
  if (!calc.ok) return { ok: false, error: calc.error };

  const nowIso = new Date().toISOString();
  const receiptNo = `MRV-${Date.now().toString().slice(-6)}`;
  const jeId = makeId('je');
  const debitAccountId =
    input.method === 'cash'
      ? findAccountByCode(state, input.orgId, '1010')
      : (selectedBank?.glAccountId || findAccountByCode(state, input.orgId, '1020'));
  const instGlCode =
    (state.medicalInstitutions ?? []).find((i) => i.id === claim.institutionId)?.receivableGlCode ??
    MEDICAL_RECEIVABLE_GL_CODE;

  const je: JournalEntry = {
    id: jeId,
    orgId: input.orgId,
    branchId: input.branchId,
    entryNo: `JE-2026-${String(state.journalSeq).padStart(4, '0')}`,
    date: nowIso.slice(0, 10),
    description: `Institution receipt ${receiptNo} — ${claim.institutionNameSnapshotEn} (${claim.claimNumber})`,
    sourceType: input.method,
    sourceId: receiptNo,
    status: 'posted',
    lines: [
      { accountId: debitAccountId, debitMinor: input.amountMinor, creditMinor: 0 },
      { accountId: findAccountByCode(state, input.orgId, instGlCode), debitMinor: 0, creditMinor: input.amountMinor },
    ],
    createdBy: input.actor,
    createdAt: nowIso,
  };

  const payment: MedicalClaimPayment = {
    id: makeId('mpay'),
    orgId: input.orgId,
    branchId: input.branchId,
    receiptNo,
    institutionId: claim.institutionId,
    claimId: claim.id,
    amountMinor: input.amountMinor,
    paymentMethod: input.method,
    bankId: selectedBank?.id ?? null,
    referenceNo: input.referenceNo?.trim() ?? '',
    notes: input.notes?.trim() ?? '',
    journalEntryId: jeId,
    recordedBy: input.actor,
    recordedAt: nowIso,
  };

  const voucher: PaymentVoucher = {
    id: makeId('vch'),
    orgId: input.orgId,
    branchId: input.branchId,
    voucherNo: receiptNo,
    type: 'customer_receipt',
    counterpartyName: `${claim.institutionNameSnapshotEn} (${claim.claimNumber})`,
    paymentMethod: input.method,
    amountMinor: input.amountMinor,
    description: input.notes?.trim() || `Medical claim settlement (${claim.receiptNo})`,
    journalEntryId: jeId,
    createdBy: input.actor,
    createdAt: nowIso,
  };

  const { audit, outboxEvent } = await appendAuditAndOutbox(state, {
    orgId: input.orgId,
    branchId: input.branchId,
    actor: input.actor,
    action: 'MEDICAL_CLAIM_PAYMENT_POSTED',
    resourceType: 'medical_claim',
    resourceId: claim.claimNumber,
    summary: `Recorded ${(input.amountMinor / 100).toFixed(2)} SDG payment for ${claim.claimNumber} (${input.method}, status=${calc.status})`,
    eventType: 'claims.payment_posted',
  });

  return {
    ok: true,
    payment,
    state: {
      ...state,
      medicalClaims: (state.medicalClaims ?? []).map((c) =>
        c.id === claim.id
          ? {
              ...c,
              paidAmountMinor: calc.paidAmountMinor,
              remainingBalanceMinor: calc.remainingBalanceMinor,
              status: calc.status,
              updatedAt: nowIso,
            }
          : c,
      ),
      medicalClaimPayments: [payment, ...(state.medicalClaimPayments ?? [])],
      journals: [je, ...state.journals],
      vouchers: [voucher, ...(state.vouchers ?? [])],
      auditLogs: [audit, ...state.auditLogs],
      outbox: [outboxEvent, ...state.outbox],
      journalSeq: state.journalSeq + 1,
    },
  };
}

export async function rejectMedicalClaim(
  state: ErpState,
  input: {
    orgId: string;
    branchId: string;
    actor: string;
    claimId: string;
    reason: string;
    /** Optional authorized reclassification target ('keep_receivable' leaves in 1120 awaiting appeal; '5100' writes off to expense; '1100' moves to patient AR). */
    reclassifyTo?: 'keep_receivable' | '5100' | '1100';
    canRecordPayments?: boolean;
  },
): Promise<{ ok: true; state: ErpState } | { ok: false; error: string }> {
  if (input.canRecordPayments === false) {
    return { ok: false, error: 'You do not have permission to reject medical claims.' };
  }
  const reason = input.reason.trim();
  if (!reason) return { ok: false, error: 'Rejection reason is required.' };

  const claim = (state.medicalClaims ?? []).find((c) => c.id === input.claimId && c.orgId === input.orgId);
  if (!claim) return { ok: false, error: 'Claim not found.' };
  if (claim.status === 'cancelled' || claim.status === 'fully_paid' || claim.status === 'rejected') {
    return { ok: false, error: `Claim ${claim.claimNumber} cannot be rejected (status: ${claim.status}).` };
  }

  const nowIso = new Date().toISOString();
  const rejectedAmt = claim.remainingBalanceMinor;
  const reclassifyTo = input.reclassifyTo ?? 'keep_receivable';

  let journals = state.journals;
  let journalSeq = state.journalSeq;
  if (reclassifyTo !== 'keep_receivable' && rejectedAmt > 0) {
    const instGlCode =
      (state.medicalInstitutions ?? []).find((i) => i.id === claim.institutionId)?.receivableGlCode ??
      MEDICAL_RECEIVABLE_GL_CODE;
    const je: JournalEntry = {
      id: makeId('je'),
      orgId: input.orgId,
      branchId: input.branchId,
      entryNo: `JE-2026-${String(journalSeq).padStart(4, '0')}`,
      date: nowIso.slice(0, 10),
      description: `Rejected claim reclassification ${claim.claimNumber} (${instGlCode} → ${reclassifyTo}): ${reason}`,
      sourceType: 'manual',
      sourceId: claim.claimNumber,
      status: 'posted',
      lines: [
        { accountId: findAccountByCode(state, input.orgId, reclassifyTo), debitMinor: rejectedAmt, creditMinor: 0 },
        { accountId: findAccountByCode(state, input.orgId, instGlCode), debitMinor: 0, creditMinor: rejectedAmt },
      ],
      createdBy: input.actor,
      createdAt: nowIso,
    };
    journals = [je, ...journals];
    journalSeq += 1;
  }

  // Never silently delete a rejected claim — preserve full audit & balance history.
  const { audit, outboxEvent } = await appendAuditAndOutbox(state, {
    orgId: input.orgId,
    branchId: input.branchId,
    actor: input.actor,
    action: 'MEDICAL_CLAIM_REJECTED',
    resourceType: 'medical_claim',
    resourceId: claim.claimNumber,
    summary: `Rejected claim ${claim.claimNumber} (${(rejectedAmt / 100).toFixed(2)} SDG, reclassify=${reclassifyTo}): ${reason}`,
    eventType: 'claims.rejected',
  });

  return {
    ok: true,
    state: {
      ...state,
      medicalClaims: (state.medicalClaims ?? []).map((c) =>
        c.id === claim.id
          ? {
              ...c,
              status: 'rejected' as const,
              rejectedAmountMinor: c.rejectedAmountMinor + rejectedAmt,
              remainingBalanceMinor: reclassifyTo === 'keep_receivable' ? rejectedAmt : 0,
              rejectionReason: reason,
              reclassifiedToAccountCode: reclassifyTo === 'keep_receivable' ? null : reclassifyTo,
              updatedAt: nowIso,
            }
          : c,
      ),
      journals,
      journalSeq,
      auditLogs: [audit, ...state.auditLogs],
      outbox: [outboxEvent, ...state.outbox],
    },
  };
}

export interface MonthlyInstitutionStatement {
  institutionId: string;
  institutionNameAr: string;
  institutionNameEn: string;
  contractNumber: string;
  periodStart: string;
  periodEnd: string;
  invoiceCount: number;
  totalInvoiceMinor: number;
  totalPatientShareMinor: number;
  totalInstitutionShareMinor: number;
  previousUnpaidBalanceMinor: number;
  paymentsReceivedMinor: number;
  rejectedAmountMinor: number;
  remainingReceivableMinor: number;
  claims: MedicalClaim[];
}

export function buildMonthlyInstitutionStatement(
  state: ErpState,
  input: {
    orgId: string;
    institutionId: string;
    periodStart: string;
    periodEnd: string;
  },
): MonthlyInstitutionStatement | null {
  const inst = (state.medicalInstitutions ?? []).find(
    (i) => i.id === input.institutionId && i.orgId === input.orgId,
  );
  if (!inst) return null;

  const instClaims = (state.medicalClaims ?? []).filter(
    (c) => c.orgId === input.orgId && c.institutionId === inst.id && c.status !== 'cancelled',
  );
  const periodClaims = instClaims
    .filter((c) => c.invoiceDate >= input.periodStart && c.invoiceDate <= input.periodEnd)
    .sort((a, b) => a.invoiceDate.localeCompare(b.invoiceDate));

  const previousUnpaidBalanceMinor = instClaims
    .filter((c) => c.invoiceDate < input.periodStart)
    .reduce((s, c) => s + c.remainingBalanceMinor, 0);

  const periodPaymentsMinor = (state.medicalClaimPayments ?? [])
    .filter(
      (p) =>
        p.orgId === input.orgId &&
        p.institutionId === inst.id &&
        p.recordedAt.slice(0, 10) >= input.periodStart &&
        p.recordedAt.slice(0, 10) <= input.periodEnd,
    )
    .reduce((s, p) => s + p.amountMinor, 0);

  return {
    institutionId: inst.id,
    institutionNameAr: inst.nameAr,
    institutionNameEn: inst.nameEn,
    contractNumber: inst.contractNumber,
    periodStart: input.periodStart,
    periodEnd: input.periodEnd,
    invoiceCount: periodClaims.length,
    totalInvoiceMinor: periodClaims.reduce((s, c) => s + c.invoiceTotalMinor, 0),
    totalPatientShareMinor: periodClaims.reduce((s, c) => s + c.patientShareMinor, 0),
    totalInstitutionShareMinor: periodClaims.reduce((s, c) => s + c.institutionShareMinor, 0),
    previousUnpaidBalanceMinor,
    paymentsReceivedMinor: periodPaymentsMinor,
    rejectedAmountMinor: periodClaims.reduce((s, c) => s + c.rejectedAmountMinor, 0),
    remainingReceivableMinor: instClaims.reduce((s, c) => s + c.remainingBalanceMinor, 0),
    claims: periodClaims,
  };
}

/**
 * Records a receipt reprint event in the tamper-evident audit chain (and native SQLite if in Tauri)
 * without ever duplicating or altering the original finalized sale invoice.
 */
export async function recordReceiptReprintAudit(
  state: ErpState,
  input: {
    orgId: string;
    branchId: string;
    actor: string;
    invoiceId: string;
    receiptNo: string;
    printerName: string;
    transport: string;
  },
): Promise<ErpState> {
  const { audit, outboxEvent } = await appendAuditAndOutbox(state, {
    orgId: input.orgId,
    branchId: input.branchId,
    actor: input.actor,
    action: 'sale.receipt_reprinted',
    resourceType: 'sale_invoice',
    resourceId: input.invoiceId,
    summary: `Reprinted receipt ${input.receiptNo} via ${input.transport}${input.printerName ? ` (${input.printerName})` : ''}`,
    eventType: 'sale.receipt_reprinted',
  });
  return {
    ...state,
    auditLogs: [audit, ...state.auditLogs],
    outbox: [outboxEvent, ...state.outbox],
  };
}

/**
 * Safely registers an additional/alternative barcode on an existing product without creating duplicates.
 * Rejects barcodes already assigned to any other product in the same organization.
 */
export async function registerAltBarcodeForProduct(
  state: ErpState,
  input: {
    orgId: string;
    branchId: string;
    actor: string;
    productId: string;
    barcode: string;
  },
): Promise<{ ok: true; state: ErpState; product: Product } | { ok: false; error: string }> {
  const cleaned = input.barcode.trim();
  if (!cleaned || cleaned.length > 64) {
    return { ok: false, error: 'الباركود غير صالح (1 إلى 64 حرفاً).' };
  }
  const needle = cleaned.toLowerCase();
  const target = state.products.find((p) => p.id === input.productId && p.orgId === input.orgId);
  if (!target) {
    return { ok: false, error: 'الصنف المحدد غير موجود.' };
  }

  // Prevent duplicate barcode assignments across products in the same org
  const conflict = state.products.find((p) => {
    if (p.orgId !== input.orgId) return false;
    if (p.barcode.trim().toLowerCase() === needle) return true;
    if ((p.altBarcodes ?? []).some((b) => b.trim().toLowerCase() === needle)) return true;
    if ((p.packageUnits ?? []).some((u) => u.barcode.trim().toLowerCase() === needle)) return true;
    return false;
  });
  if (conflict) {
    return {
      ok: false,
      error:
        conflict.id === target.id
          ? 'هذا الباركود مسجل مسبقاً لهذا الصنف.'
          : `هذا الباركود مسجل مسبقاً لصنف آخر: ${conflict.tradeNameAr}`,
    };
  }

  const updatedProduct: Product = {
    ...target,
    altBarcodes: [...(target.altBarcodes ?? []), cleaned],
    version: target.version + 1,
  };

  const { audit, outboxEvent } = await appendAuditAndOutbox(state, {
    orgId: input.orgId,
    branchId: input.branchId,
    actor: input.actor,
    action: 'product.alt_barcode_added',
    resourceType: 'product',
    resourceId: target.id,
    summary: `Registered alt barcode ${cleaned} for ${target.tradeNameEn}`,
    eventType: 'product.updated',
  });

  return {
    ok: true,
    product: updatedProduct,
    state: {
      ...state,
      products: state.products.map((p) => (p.id === target.id ? updatedProduct : p)),
      auditLogs: [audit, ...state.auditLogs],
      outbox: [outboxEvent, ...state.outbox],
    },
  };
}

// =============================================================================
// Expiry Date Validation & Batch-Level Correction (with immutable audit log)
// =============================================================================

export function isValidIsoCalendarDate(value: string): boolean {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1990 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const check = new Date(Date.UTC(year, month - 1, day));
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day
  );
}

export async function updateBatchExpiryDate(
  state: ErpState,
  input: {
    orgId: string;
    branchId: string;
    actor: string;
    batchId: string;
    newExpiryDate: string;
    reason: string;
  },
): Promise<{ ok: true; state: ErpState; record: ExpiryDateChangeRecord } | { ok: false; error: string }> {
  const newDate = input.newExpiryDate.trim();
  if (!isValidIsoCalendarDate(newDate)) {
    return { ok: false, error: 'تاريخ الصلاحية غير صالح. يرجى استخدام تنسيق YYYY-MM-DD صحيح.' };
  }
  const batch = state.batches.find(
    (b) => b.id === input.batchId && b.orgId === input.orgId && b.branchId === input.branchId,
  );
  if (!batch) {
    return { ok: false, error: 'التشغيلة المحددة غير موجودة في هذا الفرع.' };
  }
  if (batch.expiryDate === newDate) {
    return { ok: false, error: 'تاريخ الصلاحية الجديد مطابق للتاريخ الحالي.' };
  }
  const product = state.products.find((p) => p.id === batch.productId && p.orgId === input.orgId);
  const productName = product ? `${product.tradeNameAr} (${product.tradeNameEn})` : batch.productId;
  const changedAt = new Date().toISOString();
  const reason = input.reason.trim() || 'Correction of batch expiry date';

  const record: ExpiryDateChangeRecord = {
    id: makeId('expchg'),
    orgId: input.orgId,
    branchId: input.branchId,
    batchId: batch.id,
    productId: batch.productId,
    productName,
    lotNumber: batch.lotNumber,
    previousExpiryDate: batch.expiryDate,
    newExpiryDate: newDate,
    reason,
    changedBy: input.actor,
    changedAt,
  };

  const updatedBatches = state.batches.map((b) =>
    b.id === batch.id
      ? {
          ...b,
          // Strictly modify only expiryDate and its history — preserve qty, unitCostMinor, and unrelated batches.
          expiryDate: newDate,
          expiryHistory: [record, ...(b.expiryHistory ?? [])],
        }
      : b,
  );

  const { audit, outboxEvent } = await appendAuditAndOutbox(state, {
    orgId: input.orgId,
    branchId: input.branchId,
    actor: input.actor,
    action: 'BATCH_EXPIRY_UPDATED',
    resourceType: 'inventory_batch',
    resourceId: batch.id,
    summary: `${product?.tradeNameEn ?? batch.productId} [${batch.lotNumber}]: ${batch.expiryDate} → ${newDate} (${reason})`,
    eventType: 'batch.expiry_updated',
  });

  return {
    ok: true,
    record,
    state: {
      ...state,
      batches: updatedBatches,
      expiryEditHistory: [record, ...(state.expiryEditHistory ?? [])],
      auditLogs: [audit, ...state.auditLogs],
      outbox: [outboxEvent, ...state.outbox],
    },
  };
}

// =============================================================================
// Supplier Management (Edit, Safe Delete / Deactivate, Reactivate)
// =============================================================================

export function hasSupplierTransactions(state: ErpState, orgId: string, supplierId: string): boolean {
  const supplier = state.suppliers.find((s) => s.id === supplierId && s.orgId === orgId);
  if (!supplier) return false;
  if (supplier.balanceMinor !== 0) return true;
  if (state.purchases.some((p) => p.orgId === orgId && p.supplierId === supplierId)) return true;
  if ((state.purchaseReturns ?? []).some((r) => r.orgId === orgId && r.supplierId === supplierId)) return true;
  if (
    (state.vouchers ?? []).some(
      (v) => v.orgId === orgId && v.type === 'supplier_payment' && v.counterpartyName === supplier.name,
    )
  ) {
    return true;
  }
  return false;
}

export async function updateSupplierDetails(
  state: ErpState,
  input: {
    orgId: string;
    branchId: string;
    actor: string;
    supplierId: string;
    name: string;
    phone: string;
    creditDays: number;
    contactPerson?: string;
    address?: string;
    email?: string;
    taxNo?: string;
    notes?: string;
    isActive?: boolean;
  },
): Promise<{ ok: true; state: ErpState; supplier: Supplier } | { ok: false; error: string }> {
  const name = input.name.trim();
  if (!name) return { ok: false, error: 'اسم المورد مطلوب.' };
  const target = state.suppliers.find((s) => s.id === input.supplierId && s.orgId === input.orgId);
  if (!target) return { ok: false, error: 'المورد غير موجود.' };
  const email = input.email?.trim() ?? '';
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, error: 'صيغة البريد الإلكتروني غير صالحة.' };
  }
  const creditDays = Number.isFinite(input.creditDays) && input.creditDays >= 0 ? Math.round(input.creditDays) : target.creditDays;

  const updated: Supplier = {
    ...target,
    name,
    phone: input.phone.trim(),
    creditDays,
    contactPerson: input.contactPerson?.trim() || undefined,
    address: input.address?.trim() || undefined,
    email: email || undefined,
    taxNo: input.taxNo?.trim() || undefined,
    notes: input.notes?.trim() || undefined,
    isActive: typeof input.isActive === 'boolean' ? input.isActive : (target.isActive ?? true),
    // Never mutate historical balanceMinor or invoices when updating contact details.
    balanceMinor: target.balanceMinor,
  };

  const { audit, outboxEvent } = await appendAuditAndOutbox(state, {
    orgId: input.orgId,
    branchId: input.branchId,
    actor: input.actor,
    action: 'SUPPLIER_UPDATED',
    resourceType: 'supplier',
    resourceId: target.id,
    summary: `Updated supplier profile: ${target.name} → ${updated.name}`,
    eventType: 'supplier.updated',
  });

  return {
    ok: true,
    supplier: updated,
    state: {
      ...state,
      suppliers: state.suppliers.map((s) => (s.id === target.id ? updated : s)),
      auditLogs: [audit, ...state.auditLogs],
      outbox: [outboxEvent, ...state.outbox],
    },
  };
}

export async function deleteOrDeactivateSupplier(
  state: ErpState,
  input: {
    orgId: string;
    branchId: string;
    actor: string;
    supplierId: string;
    mode: 'delete' | 'deactivate' | 'reactivate';
  },
): Promise<{ ok: true; state: ErpState; outcome: 'deleted' | 'deactivated' | 'reactivated' } | { ok: false; error: string; hasHistory?: boolean }> {
  const target = state.suppliers.find((s) => s.id === input.supplierId && s.orgId === input.orgId);
  if (!target) return { ok: false, error: 'المورد غير موجود.' };

  if (input.mode === 'reactivate') {
    const updated: Supplier = { ...target, isActive: true };
    const { audit, outboxEvent } = await appendAuditAndOutbox(state, {
      orgId: input.orgId,
      branchId: input.branchId,
      actor: input.actor,
      action: 'SUPPLIER_UPDATED',
      resourceType: 'supplier',
      resourceId: target.id,
      summary: `Reactivated supplier: ${target.name}`,
      eventType: 'supplier.updated',
    });
    return {
      ok: true,
      outcome: 'reactivated',
      state: {
        ...state,
        suppliers: state.suppliers.map((s) => (s.id === target.id ? updated : s)),
        auditLogs: [audit, ...state.auditLogs],
        outbox: [outboxEvent, ...state.outbox],
      },
    };
  }

  const linked = hasSupplierTransactions(state, input.orgId, input.supplierId);
  if (input.mode === 'delete' && linked) {
    return {
      ok: false,
      hasHistory: true,
      error: 'لا يمكن حذف هذا المورد نهائياً لأنه مرتبط بفواتير مشتريات أو دفعات أو رصيد مالي. يمكنك إيقافه / أرشفته مع حفظ السجلات التاريخية.',
    };
  }

  if (input.mode === 'deactivate') {
    const updated: Supplier = { ...target, isActive: false };
    const { audit, outboxEvent } = await appendAuditAndOutbox(state, {
      orgId: input.orgId,
      branchId: input.branchId,
      actor: input.actor,
      action: 'SUPPLIER_DEACTIVATED',
      resourceType: 'supplier',
      resourceId: target.id,
      summary: `Archived/deactivated supplier: ${target.name}`,
      eventType: 'supplier.deactivated',
    });
    return {
      ok: true,
      outcome: 'deactivated',
      state: {
        ...state,
        suppliers: state.suppliers.map((s) => (s.id === target.id ? updated : s)),
        auditLogs: [audit, ...state.auditLogs],
        outbox: [outboxEvent, ...state.outbox],
      },
    };
  }

  const { audit, outboxEvent } = await appendAuditAndOutbox(state, {
    orgId: input.orgId,
    branchId: input.branchId,
    actor: input.actor,
    action: 'SUPPLIER_DELETED',
    resourceType: 'supplier',
    resourceId: target.id,
    summary: `Deleted unlinked supplier: ${target.name}`,
    eventType: 'supplier.deleted',
  });
  return {
    ok: true,
    outcome: 'deleted',
    state: {
      ...state,
      suppliers: state.suppliers.filter((s) => s.id !== target.id),
      auditLogs: [audit, ...state.auditLogs],
      outbox: [outboxEvent, ...state.outbox],
    },
  };
}

// =============================================================================
// Cash Vaults (Primary Main Cash Vault + Additional Vaults)
// =============================================================================

export function isPrimaryCashVault(state: ErpState, cashbox: Cashbox): boolean {
  if (cashbox.isPrimary === true) return true;
  const orgBoxes = state.cashboxes.filter((c) => c.orgId === cashbox.orgId);
  if (orgBoxes.some((c) => c.isPrimary === true)) return false;
  return orgBoxes[0]?.id === cashbox.id;
}

export function resolveCashVaultDisplayName(
  state: ErpState,
  cashbox: Cashbox,
  language: Language,
): string {
  const isAr = language === 'ar';
  const raw = isAr ? cashbox.nameAr : cashbox.nameEn;
  const legacyPrimary = new Set([
    'صندوق الكاشير الرئيسي (1)',
    'صندوق بورتسودان الرئيسي',
    'main pos drawer #1',
    'port sudan main cashbox',
    'main cashier drawer (1)',
    'port sudan main drawer',
  ]);
  if (isPrimaryCashVault(state, cashbox) && legacyPrimary.has(raw.trim().toLowerCase())) {
    return isAr ? 'الخزنة الرئيسية' : 'Main Cash Vault';
  }
  return raw;
}

export function hasCashVaultTransactions(state: ErpState, cashboxId: string): boolean {
  const cb = state.cashboxes.find((c) => c.id === cashboxId);
  if (!cb) return false;
  if ((state.shiftHistory ?? []).some((h) => h.cashboxId === cashboxId)) return true;
  if (state.purchases.some((p) => p.cashboxId === cashboxId)) return true;
  if (
    state.journals.some(
      (j) => j.orgId === cb.orgId && j.lines.some((l) => l.accountId === cb.glAccountId),
    )
  ) {
    return true;
  }
  return false;
}

export async function addCashVault(
  state: ErpState,
  input: {
    orgId: string;
    branchId: string;
    actor: string;
    nameAr: string;
    nameEn?: string;
    description?: string;
    glAccountId?: string;
    openingBalanceMinor?: number;
  },
): Promise<{ ok: true; state: ErpState; vault: Cashbox } | { ok: false; error: string }> {
  const nameAr = input.nameAr.trim();
  const nameEn = (input.nameEn?.trim() || nameAr).trim();
  if (!nameAr) return { ok: false, error: 'اسم الخزنة مطلوب.' };

  const duplicate = state.cashboxes.some(
    (c) => c.orgId === input.orgId && c.nameAr.trim().toLowerCase() === nameAr.toLowerCase(),
  );
  if (duplicate) return { ok: false, error: 'توجد خزنة بنفس الاسم مسجلة مسبقاً.' };

  const openingMinor = Math.round(input.openingBalanceMinor ?? 0);
  if (!Number.isFinite(openingMinor) || openingMinor < 0) {
    return { ok: false, error: 'الرصيد الافتتاحي يجب أن يكون صفراً أو أكبر.' };
  }

  let glAccountId = input.glAccountId?.trim() || '';
  let nextAccounts = state.accounts;

  if (!glAccountId) {
    // Allocate a clean asset account code under 1011, 1012, ... so each vault maintains an independent balance.
    const existingCodes = new Set(state.accounts.filter((a) => a.orgId === input.orgId).map((a) => a.code));
    let seq = 1011;
    while (existingCodes.has(String(seq))) seq += 1;
    const newCode = String(seq);
    glAccountId = makeId(`acc-${newCode}`);
    nextAccounts = [
      ...state.accounts,
      {
        id: glAccountId,
        orgId: input.orgId,
        code: newCode,
        nameAr: `خزنة نقدية — ${nameAr}`,
        nameEn: `Cash Vault — ${nameEn}`,
        type: 'asset',
      },
    ];
  } else {
    const exists = state.accounts.some((a) => a.id === glAccountId && a.orgId === input.orgId);
    if (!exists) return { ok: false, error: 'الحساب المحاسبي المختار غير موجود.' };
  }

  const createdAt = new Date().toISOString();
  const vault: Cashbox = {
    id: makeId('cb'),
    orgId: input.orgId,
    branchId: input.branchId,
    nameAr,
    nameEn,
    glAccountId,
    description: input.description?.trim() || undefined,
    isPrimary: false,
    isActive: true,
    isShiftOpen: false,
    shiftOpenedAt: null,
    createdAt,
    createdBy: input.actor,
  };

  let nextJournals = state.journals;
  let nextJournalSeq = state.journalSeq;
  if (openingMinor > 0) {
    const equityAccId = findAccountByCode(state, input.orgId, '3010');
    const je: JournalEntry = {
      id: makeId('je'),
      orgId: input.orgId,
      branchId: input.branchId,
      entryNo: `JE-2026-${String(state.journalSeq).padStart(4, '0')}`,
      date: createdAt.slice(0, 10),
      description: `Opening balance — Cash Vault: ${nameEn}`,
      sourceType: 'opening',
      sourceId: vault.id,
      status: 'posted',
      lines: [
        { accountId: glAccountId, debitMinor: openingMinor, creditMinor: 0 },
        { accountId: equityAccId, debitMinor: 0, creditMinor: openingMinor },
      ],
      createdBy: input.actor,
      createdAt,
    };
    nextJournals = [je, ...state.journals];
    nextJournalSeq += 1;
  }

  const { audit, outboxEvent } = await appendAuditAndOutbox(state, {
    orgId: input.orgId,
    branchId: input.branchId,
    actor: input.actor,
    action: 'CASH_VAULT_CREATED',
    resourceType: 'cashbox',
    resourceId: vault.id,
    summary: `Created cash vault "${nameAr}" (opening: ${(openingMinor / 100).toFixed(2)} SDG)`,
    eventType: 'cash_vault.created',
  });

  return {
    ok: true,
    vault,
    state: {
      ...state,
      accounts: nextAccounts,
      cashboxes: [...state.cashboxes, vault],
      journals: nextJournals,
      journalSeq: nextJournalSeq,
      auditLogs: [audit, ...state.auditLogs],
      outbox: [outboxEvent, ...state.outbox],
    },
  };
}

export async function updateCashVault(
  state: ErpState,
  input: {
    orgId: string;
    branchId: string;
    actor: string;
    vaultId: string;
    nameAr: string;
    nameEn?: string;
    description?: string;
    isActive?: boolean;
  },
): Promise<{ ok: true; state: ErpState; vault: Cashbox } | { ok: false; error: string }> {
  const target = state.cashboxes.find((c) => c.id === input.vaultId && c.orgId === input.orgId);
  if (!target) return { ok: false, error: 'الخزنة غير موجودة.' };
  const nameAr = input.nameAr.trim();
  if (!nameAr) return { ok: false, error: 'اسم الخزنة مطلوب.' };
  const nextActive = typeof input.isActive === 'boolean' ? input.isActive : (target.isActive ?? true);
  if (!nextActive && isPrimaryCashVault(state, target)) {
    return { ok: false, error: 'لا يمكن إيقاف الخزنة الرئيسية.' };
  }
  const updated: Cashbox = {
    ...target,
    nameAr,
    nameEn: input.nameEn?.trim() || target.nameEn,
    description: input.description?.trim() || undefined,
    isActive: nextActive,
  };
  const { audit, outboxEvent } = await appendAuditAndOutbox(state, {
    orgId: input.orgId,
    branchId: input.branchId,
    actor: input.actor,
    action: 'CASH_VAULT_UPDATED',
    resourceType: 'cashbox',
    resourceId: target.id,
    summary: `Updated cash vault "${target.nameAr}" → "${updated.nameAr}"`,
    eventType: 'cash_vault.updated',
  });
  return {
    ok: true,
    vault: updated,
    state: {
      ...state,
      cashboxes: state.cashboxes.map((c) => (c.id === target.id ? updated : c)),
      auditLogs: [audit, ...state.auditLogs],
      outbox: [outboxEvent, ...state.outbox],
    },
  };
}

export async function deleteOrDeactivateCashVault(
  state: ErpState,
  input: {
    orgId: string;
    branchId: string;
    actor: string;
    vaultId: string;
    mode: 'delete' | 'deactivate' | 'reactivate';
  },
): Promise<{ ok: true; state: ErpState; outcome: 'deleted' | 'deactivated' | 'reactivated' } | { ok: false; error: string; hasHistory?: boolean }> {
  const target = state.cashboxes.find((c) => c.id === input.vaultId && c.orgId === input.orgId);
  if (!target) return { ok: false, error: 'الخزنة غير موجودة.' };

  if (input.mode === 'reactivate') {
    const updated: Cashbox = { ...target, isActive: true };
    const { audit, outboxEvent } = await appendAuditAndOutbox(state, {
      orgId: input.orgId,
      branchId: input.branchId,
      actor: input.actor,
      action: 'CASH_VAULT_UPDATED',
      resourceType: 'cashbox',
      resourceId: target.id,
      summary: `Reactivated cash vault: ${target.nameAr}`,
      eventType: 'cash_vault.updated',
    });
    return {
      ok: true,
      outcome: 'reactivated',
      state: {
        ...state,
        cashboxes: state.cashboxes.map((c) => (c.id === target.id ? updated : c)),
        auditLogs: [audit, ...state.auditLogs],
        outbox: [outboxEvent, ...state.outbox],
      },
    };
  }

  if (isPrimaryCashVault(state, target)) {
    return { ok: false, hasHistory: true, error: 'لا يمكن حذف أو إيقاف الخزنة الرئيسية.' };
  }

  const linked = hasCashVaultTransactions(state, target.id);
  if (input.mode === 'delete' && linked) {
    return {
      ok: false,
      hasHistory: true,
      error: 'لا يمكن حذف هذه الخزنة لأنها تحتوي على حركات مالية مسجلة. يمكنك إيقافها / أرشفتها مع الاحتفاظ بجميع السجلات.',
    };
  }

  if (input.mode === 'deactivate') {
    const updated: Cashbox = { ...target, isActive: false, isShiftOpen: false };
    const { audit, outboxEvent } = await appendAuditAndOutbox(state, {
      orgId: input.orgId,
      branchId: input.branchId,
      actor: input.actor,
      action: 'CASH_VAULT_DEACTIVATED',
      resourceType: 'cashbox',
      resourceId: target.id,
      summary: `Archived/deactivated cash vault: ${target.nameAr}`,
      eventType: 'cash_vault.deactivated',
    });
    return {
      ok: true,
      outcome: 'deactivated',
      state: {
        ...state,
        cashboxes: state.cashboxes.map((c) => (c.id === target.id ? updated : c)),
        auditLogs: [audit, ...state.auditLogs],
        outbox: [outboxEvent, ...state.outbox],
      },
    };
  }

  const { audit, outboxEvent } = await appendAuditAndOutbox(state, {
    orgId: input.orgId,
    branchId: input.branchId,
    actor: input.actor,
    action: 'CASH_VAULT_DELETED',
    resourceType: 'cashbox',
    resourceId: target.id,
    summary: `Deleted unlinked cash vault: ${target.nameAr}`,
    eventType: 'cash_vault.deleted',
  });
  return {
    ok: true,
    outcome: 'deleted',
    state: {
      ...state,
      cashboxes: state.cashboxes.filter((c) => c.id !== target.id),
      auditLogs: [audit, ...state.auditLogs],
      outbox: [outboxEvent, ...state.outbox],
    },
  };
}

// =============================================================================
// Redesigned Multi-Item Stock Entry (Atomic Batches + Balanced Double-Entry GL)
// =============================================================================

export interface PurchaseBatchLineInput {
  productId: string;
  lotNumber: string;
  expiryDate: string; // YYYY-MM-DD
  /** Quantity in the selected purchase unit (converted to base units using conversionFactor). */
  qty: number;
  /** Purchase cost per 1 selected purchase unit in integer minor units. */
  unitCostMinor: number;
  sellingPriceMinor?: number;
  discountMinor?: number;
  /** Optional packaging unit metadata (defaults to base unit factor = 1). */
  unitId?: string;
  unitName?: string;
  conversionFactor?: number;
}

export interface PurchaseBatchEntryInput {
  orgId: string;
  branchId: string;
  actor: string;
  supplierId: string;
  supplierInvoiceNo?: string;
  purchaseDate?: string;
  referenceNo?: string;
  paymentMethod: 'cash' | 'bank' | 'credit';
  paidAmountMinor?: number;
  bankId?: string | null;
  cashboxId?: string | null;
  additionalCostsMinor?: number;
  notes?: string;
  idempotencyKey?: string;
  lines: PurchaseBatchLineInput[];
}

export async function postPurchaseBatchEntry(
  state: ErpState,
  input: PurchaseBatchEntryInput,
): Promise<{ ok: true; state: ErpState; invoiceNo: string; invoices: PurchaseInvoice[]; totalMinor: number; remainingMinor: number } | { ok: false; error: string }> {
  if (!input.lines || input.lines.length === 0) {
    return { ok: false, error: 'يرجى إضافة دواء واحد على الأقل قبل حفظ الإدخال.' };
  }
  const supplier = state.suppliers.find((s) => s.id === input.supplierId && s.orgId === input.orgId);
  if (!supplier) {
    return { ok: false, error: 'يرجى اختيار مورد صالح.' };
  }
  if (input.idempotencyKey && state.purchases.some((p) => p.idempotencyKey === input.idempotencyKey)) {
    return { ok: false, error: 'تم تسجيل هذه العملية مسبقاً (تم منع الإرسال المكرر).' };
  }

  let subtotalMinor = 0;
  let totalDiscountMinor = 0;
  for (const line of input.lines) {
    const prod = state.products.find((p) => p.id === line.productId && p.orgId === input.orgId);
    if (!prod) return { ok: false, error: 'أحد الأدوية المضافة غير موجود في الكتالوج.' };
    if (!Number.isFinite(line.qty) || Math.round(line.qty) <= 0) {
      return { ok: false, error: `الكمية غير صالحة للدواء: ${prod.tradeNameAr}` };
    }
    if (!Number.isFinite(line.unitCostMinor) || Math.round(line.unitCostMinor) <= 0) {
      return { ok: false, error: `سعر الشراء غير صالح للدواء: ${prod.tradeNameAr}` };
    }
    if (!isValidIsoCalendarDate(line.expiryDate)) {
      return { ok: false, error: `تاريخ الصلاحية غير صالح للدواء: ${prod.tradeNameAr}` };
    }
    const qty = Math.round(line.qty);
    const cost = Math.round(line.unitCostMinor);
    const disc = Math.max(0, Math.round(line.discountMinor ?? 0));
    const gross = qty * cost;
    if (disc > gross) {
      return { ok: false, error: `الخصم أكبر من قيمة السطر للدواء: ${prod.tradeNameAr}` };
    }
    subtotalMinor += gross;
    totalDiscountMinor += disc;
  }

  const additionalCostsMinor = Math.max(0, Math.round(input.additionalCostsMinor ?? 0));
  const finalTotalMinor = subtotalMinor - totalDiscountMinor + additionalCostsMinor;
  if (finalTotalMinor <= 0) {
    return { ok: false, error: 'الإجمالي النهائي للفاتورة يجب أن يكون أكبر من صفر.' };
  }

  const requestedPaid =
    typeof input.paidAmountMinor === 'number' && Number.isFinite(input.paidAmountMinor)
      ? Math.max(0, Math.round(input.paidAmountMinor))
      : input.paymentMethod === 'credit'
        ? 0
        : finalTotalMinor;
  if (requestedPaid > finalTotalMinor) {
    return { ok: false, error: 'المبلغ المدفوع لا يمكن أن يتجاوز الإجمالي النهائي.' };
  }
  const remainingMinor = finalTotalMinor - requestedPaid;

  let paymentGlId = findAccountByCode(state, input.orgId, '1010');
  if (requestedPaid > 0) {
    if (input.paymentMethod === 'bank') {
      const bank = state.banks.find(
        (b) => b.id === input.bankId && b.orgId === input.orgId && b.isActive !== false,
      );
      if (!bank) {
        return { ok: false, error: 'يرجى اختيار بنك نشط لسداد الدفعة عبر "بنك".' };
      }
      paymentGlId = bank.glAccountId;
    } else if (input.cashboxId) {
      const vault = state.cashboxes.find(
        (c) => c.id === input.cashboxId && c.orgId === input.orgId && c.isActive !== false,
      );
      if (vault) paymentGlId = vault.glAccountId;
    }
  }

  const createdAt = new Date().toISOString();
  const invoiceNo = `PUR-2026-${String(state.purchaseSeq).padStart(4, '0')}`;
  const purchaseGroupId = makeId('pgrp');
  const jeId = makeId('je');
  const entryNo = `JE-2026-${String(state.journalSeq).padStart(4, '0')}`;
  const purchaseDate = input.purchaseDate && isValidIsoCalendarDate(input.purchaseDate)
    ? input.purchaseDate
    : createdAt.slice(0, 10);

  const inventoryGlId = findAccountByCode(state, input.orgId, '1200');
  const apGlId = findAccountByCode(state, input.orgId, '2010');

  const journalLines: JournalEntry['lines'] = [
    { accountId: inventoryGlId, debitMinor: finalTotalMinor, creditMinor: 0 },
  ];
  if (requestedPaid > 0) {
    journalLines.push({ accountId: paymentGlId, debitMinor: 0, creditMinor: requestedPaid });
  }
  if (remainingMinor > 0) {
    journalLines.push({ accountId: apGlId, debitMinor: 0, creditMinor: remainingMinor });
  }

  const je: JournalEntry = {
    id: jeId,
    orgId: input.orgId,
    branchId: input.branchId,
    entryNo,
    date: purchaseDate,
    description: `Stock Entry ${invoiceNo} — ${supplier.name} (${input.lines.length} items)`,
    sourceType: 'purchase',
    sourceId: invoiceNo,
    status: 'posted',
    lines: journalLines,
    createdBy: input.actor,
    createdAt,
  };

  const newBatches: InventoryBatch[] = [];
  const newMovements: StockMovement[] = [];
  const newInvoices: PurchaseInvoice[] = [];
  const updatedProductPrices = new Map<string, number>();

  for (let i = 0; i < input.lines.length; i += 1) {
    const line = input.lines[i];
    const prod = state.products.find((p) => p.id === line.productId && p.orgId === input.orgId);
    const matchedPkgUnit = prod && (line.unitId || (line.unitName && line.conversionFactor && line.conversionFactor > 1))
      ? findProductUnit(prod, line.unitId, line.unitName)
      : undefined;
    const isPackagedLine = Boolean(matchedPkgUnit || line.unitId || (line.conversionFactor && line.conversionFactor > 1));
    const conversionFactor = matchedPkgUnit
      ? Math.max(1, Math.trunc(matchedPkgUnit.multiplier))
      : Math.max(1, Math.trunc(line.conversionFactor ?? 1));
    const resolvedUnitName = matchedPkgUnit
      ? (matchedPkgUnit.nameAr || matchedPkgUnit.name)
      : line.unitName;
    const resolvedUnitId = matchedPkgUnit?.id ?? line.unitId;

    const purchaseUnitQty = Math.round(line.qty);
    const purchaseUnitCostMinor = Math.round(line.unitCostMinor);
    const disc = Math.max(0, Math.round(line.discountMinor ?? 0));
    const lineGross = purchaseUnitQty * purchaseUnitCostMinor;
    const lineNet = lineGross - disc;
    const baseQty = purchaseUnitQty * conversionFactor;
    const baseUnitCostMinor = Math.max(0, Math.round(lineGross / baseQty));
    const lotNumber = line.lotNumber.trim() || `LOT-${Date.now().toString().slice(-4)}-${i + 1}`;
    const batchId = makeId('bat');

    // Never merge distinct batches into one record — always create a dedicated InventoryBatch entry.
    // All internal inventory balances & batch unit costs use the medicine's smallest base stock unit.
    newBatches.push({
      id: batchId,
      orgId: input.orgId,
      branchId: input.branchId,
      productId: line.productId,
      warehouse: 'Main Store',
      lotNumber,
      expiryDate: line.expiryDate,
      qty: baseQty,
      unitCostMinor: baseUnitCostMinor,
    });

    newMovements.push({
      id: makeId('mov'),
      orgId: input.orgId,
      branchId: input.branchId,
      batchId,
      productId: line.productId,
      type: 'purchase',
      qtyDelta: baseQty,
      refDoc: invoiceNo,
      note: isPackagedLine && resolvedUnitName
        ? `${input.notes?.trim() || `Stock entry ${invoiceNo}`} — ${purchaseUnitQty} ${resolvedUnitName}${conversionFactor > 1 ? ` (=${baseQty} base)` : ''}`
        : input.notes?.trim() || `Stock entry ${invoiceNo}`,
      createdBy: input.actor,
      createdAt,
      ...(isPackagedLine
        ? {
            unitName: resolvedUnitName,
            unitQty: purchaseUnitQty,
            conversionFactor,
          }
        : {}),
    });

    // Only auto-update product base salePriceMinor when purchased in base unit (factor === 1)
    if (conversionFactor === 1 && typeof line.sellingPriceMinor === 'number' && line.sellingPriceMinor > 0) {
      updatedProductPrices.set(line.productId, Math.round(line.sellingPriceMinor));
    }

    newInvoices.push({
      id: makeId('pur'),
      orgId: input.orgId,
      branchId: input.branchId,
      invoiceNo: input.lines.length === 1 ? invoiceNo : `${invoiceNo}-${i + 1}`,
      purchaseGroupId,
      batchId,
      supplierId: supplier.id,
      productId: line.productId,
      lotNumber,
      expiryDate: line.expiryDate,
      qty: baseQty,
      unitCostMinor: baseUnitCostMinor,
      totalMinor: lineNet,
      discountMinor: disc,
      additionalCostsMinor: i === 0 ? additionalCostsMinor : 0,
      paidAmountMinor: i === 0 ? requestedPaid : 0,
      remainingBalanceMinor: i === 0 ? remainingMinor : 0,
      sellingPriceMinor: line.sellingPriceMinor ? Math.round(line.sellingPriceMinor) : undefined,
      supplierInvoiceNo: input.supplierInvoiceNo?.trim() || undefined,
      purchaseDate,
      referenceNo: input.referenceNo?.trim() || undefined,
      paymentMethod: input.paymentMethod,
      bankId: input.paymentMethod === 'bank' ? (input.bankId ?? null) : null,
      cashboxId: input.paymentMethod === 'cash' ? (input.cashboxId ?? null) : null,
      notes: input.notes?.trim() || undefined,
      createdBy: input.actor,
      idempotencyKey: i === 0 ? input.idempotencyKey : undefined,
      journalEntryId: jeId,
      createdAt,
      ...(isPackagedLine
        ? {
            unitId: resolvedUnitId,
            unitName: resolvedUnitName,
            purchaseUnitQty,
            purchaseUnitCostMinor,
            conversionFactor,
          }
        : {}),
    });
  }

  const nextProducts =
    updatedProductPrices.size > 0
      ? state.products.map((p) => {
          const newSell = updatedProductPrices.get(p.id);
          return typeof newSell === 'number' && newSell > 0 && newSell !== p.salePriceMinor
            ? { ...p, salePriceMinor: newSell, version: p.version + 1 }
            : p;
        })
      : state.products;

  const nextSuppliers =
    remainingMinor > 0
      ? state.suppliers.map((s) =>
          s.id === supplier.id ? { ...s, balanceMinor: s.balanceMinor + remainingMinor } : s,
        )
      : state.suppliers;

  const { audit, outboxEvent } = await appendAuditAndOutbox(state, {
    orgId: input.orgId,
    branchId: input.branchId,
    actor: input.actor,
    action: 'PURCHASE_BATCH_POSTED',
    resourceType: 'purchase_invoice',
    resourceId: invoiceNo,
    summary: `Stock entry ${invoiceNo} from ${supplier.name}: ${input.lines.length} line(s), total ${(finalTotalMinor / 100).toFixed(2)} SDG, paid ${(requestedPaid / 100).toFixed(2)} SDG`,
    eventType: 'purchase.posted',
  });

  return {
    ok: true,
    invoiceNo,
    invoices: newInvoices,
    totalMinor: finalTotalMinor,
    remainingMinor,
    state: {
      ...state,
      products: nextProducts,
      batches: [...newBatches, ...state.batches],
      movements: [...newMovements, ...state.movements],
      purchases: [...newInvoices, ...state.purchases],
      suppliers: nextSuppliers,
      journals: [je, ...state.journals],
      auditLogs: [audit, ...state.auditLogs],
      outbox: [outboxEvent, ...state.outbox],
      purchaseSeq: state.purchaseSeq + 1,
      journalSeq: state.journalSeq + 1,
    },
  };
}


