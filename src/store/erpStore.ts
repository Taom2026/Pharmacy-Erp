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
  Branch,
  Customer,
  Employee,
  ErpState,
  InventoryBatch,
  JournalEntry,
  JournalLine,
  Organization,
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
import { createInitialErpState, ERP_SCHEMA_VERSION } from './seedData';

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
  return firstActive?.id ?? state.branches.find((b) => !orgId || b.orgId === orgId)?.id ?? state.branches[0]?.id ?? 'br-krt-01';
}

export function isMultiBranchEnabled(state: ErpState): boolean {
  return Boolean(state.features?.multiBranchEnabled);
}

/**
 * Safely migrates v1 state snapshots to v2 without deleting any business records,
 * employees, accounting entries, inventory batches, or audit history.
 */
export function migrateErpStateToLatest(parsed: ErpState): ErpState {
  const firstOrg = parsed.organizations[0];
  const defaultLoc = resolveDefaultLocationId(parsed, firstOrg?.id);
  const existingFeatures = parsed.features;
  return {
    ...parsed,
    schemaVersion: ERP_SCHEMA_VERSION,
    features: {
      multiBranchEnabled:
        typeof existingFeatures?.multiBranchEnabled === 'boolean'
          ? existingFeatures.multiBranchEnabled
          : false,
      defaultLocationId:
        typeof existingFeatures?.defaultLocationId === 'string' && existingFeatures.defaultLocationId
          ? existingFeatures.defaultLocationId
          : defaultLoc,
      updatedAt: existingFeatures?.updatedAt ?? new Date().toISOString(),
      updatedBy: existingFeatures?.updatedBy ?? 'migration-v2',
    },
    purchaseReturns: Array.isArray(parsed.purchaseReturns) ? parsed.purchaseReturns : [],
    salesReturns: Array.isArray(parsed.salesReturns) ? parsed.salesReturns : [],
    branchTransfers: Array.isArray(parsed.branchTransfers) ? parsed.branchTransfers : [],
    shiftHistory: Array.isArray(parsed.shiftHistory) ? parsed.shiftHistory : [],
    vouchers: Array.isArray(parsed.vouchers) ? parsed.vouchers : [],
    exchangeRates: Array.isArray(parsed.exchangeRates) ? parsed.exchangeRates : [],
  };
}

export function loadErpState(): ErpState {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return createInitialErpState();
    const parsed = JSON.parse(raw) as ErpState;
    if (
      !parsed ||
      (parsed.schemaVersion !== 1 && parsed.schemaVersion !== ERP_SCHEMA_VERSION) ||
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
      return createInitialErpState();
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
    return createInitialErpState();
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

export async function postSaleTransaction(
  state: ErpState,
  input: {
    orgId: string;
    branchId: string;
    actor: string;
    customerId: string | null;
    paymentMethod: 'cash' | 'bank' | 'credit';
    items: { productId: string; qty: number }[];
    prescriptionId?: string | null;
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
  if (input.paymentMethod === 'credit' && !customer) {
    return { ok: false, error: 'A valid organization customer is required for credit sales' };
  }
  if (input.prescriptionId) {
    const rx = state.prescriptions.find((r) => r.id === input.prescriptionId && r.orgId === input.orgId);
    if (!rx) return { ok: false, error: 'Prescription not found in this organization' };
    if (rx.status === 'dispensed') return { ok: false, error: 'Prescription has already been dispensed' };
  }

  // FEFO batch allocation across non-expired branch stock only
  for (const item of input.items) {
    const reqQty = Math.trunc(item.qty);
    if (!Number.isFinite(item.qty) || reqQty <= 0 || reqQty !== item.qty) {
      return { ok: false, error: 'Quantity must be a positive whole number' };
    }
    const product = state.products.find((p) => p.id === item.productId && p.orgId === input.orgId);
    if (!product) return { ok: false, error: 'Product not found in organization catalog' };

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
    if (available < reqQty) {
      return {
        ok: false,
        error:
          expiredQty > 0
            ? `Insufficient valid (non-expired) stock for ${product.tradeNameEn}: ${available} sellable, ${expiredQty} expired (blocked for patient safety)`
            : `Insufficient stock for ${product.tradeNameEn} (${available} available, ${reqQty} requested)`,
      };
    }

    let remaining = reqQty;
    for (const batch of eligibleBatches) {
      if (remaining <= 0) break;
      const take = Math.min(batch.qty, remaining);
      batch.qty -= take;
      remaining -= take;

      const lineTotal = take * product.salePriceMinor;
      totalMinor += lineTotal;
      totalCostMinor += take * batch.unitCostMinor;

      invoiceLines.push({
        productId: product.id,
        productName: product.tradeNameAr,
        batchId: batch.id,
        lotNumber: batch.lotNumber,
        qty: take,
        unitPriceMinor: product.salePriceMinor,
        unitCostMinor: batch.unitCostMinor,
        lineTotalMinor: lineTotal,
      });

      newMovements.push({
        id: makeId('mov'),
        orgId: input.orgId,
        branchId: input.branchId,
        batchId: batch.id,
        productId: product.id,
        type: 'sale',
        qtyDelta: -take,
        refDoc: receiptNo,
        note: `POS sale (${input.paymentMethod})`,
        createdBy: input.actor,
        createdAt,
      });
    }
  }

  // Build balanced double-entry journal (Revenue + COGS)
  const debitAccCode =
    input.paymentMethod === 'cash' ? '1010' : input.paymentMethod === 'bank' ? '1020' : '1100';
  const jeId = makeId('je');
  const entryNo = `JE-2026-${String(state.journalSeq).padStart(4, '0')}`;
  const jeLines: JournalLine[] = [
    { accountId: findAccountByCode(state, input.orgId, debitAccCode), debitMinor: totalMinor, creditMinor: 0 },
    { accountId: findAccountByCode(state, input.orgId, '4010'), debitMinor: 0, creditMinor: totalMinor },
  ];
  if (totalCostMinor > 0) {
    jeLines.push(
      { accountId: findAccountByCode(state, input.orgId, '5010'), debitMinor: totalCostMinor, creditMinor: 0 },
      { accountId: findAccountByCode(state, input.orgId, '1200'), debitMinor: 0, creditMinor: totalCostMinor }
    );
  }

  const journalEntry: JournalEntry = {
    id: jeId,
    orgId: input.orgId,
    branchId: input.branchId,
    entryNo,
    date: createdAt.slice(0, 10),
    description: `POS Receipt ${receiptNo} (${input.paymentMethod})`,
    sourceType: 'sale',
    sourceId: receiptNo,
    status: 'posted',
    lines: jeLines,
    createdBy: input.actor,
    createdAt,
  };

  // Enforce customer credit limit on credit sales
  if (
    input.paymentMethod === 'credit' &&
    customer &&
    customer.creditLimitMinor > 0 &&
    customer.balanceMinor + totalMinor > customer.creditLimitMinor
  ) {
    return {
      ok: false,
      error: `Credit limit exceeded for ${customer.fullName} (limit ${(customer.creditLimitMinor / 100).toFixed(2)} SDG, current ${(customer.balanceMinor / 100).toFixed(2)} SDG)`,
    };
  }

  const invoice: SaleInvoice = {
    id: makeId('inv'),
    orgId: input.orgId,
    branchId: input.branchId,
    receiptNo,
    customerId: input.customerId,
    customerName: customer?.fullName ?? 'عميل نقدي',
    paymentMethod: input.paymentMethod,
    currency: 'SDG',
    totalMinor,
    lines: invoiceLines,
    journalEntryId: jeId,
    createdBy: input.actor,
    createdAt,
  };

  const updatedCustomers =
    input.paymentMethod === 'credit' && input.customerId
      ? state.customers.map((c) =>
          c.id === input.customerId && c.orgId === input.orgId
            ? { ...c, balanceMinor: c.balanceMinor + totalMinor }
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

  const { audit, outboxEvent } = await appendAuditAndOutbox(state, {
    orgId: input.orgId,
    branchId: input.branchId,
    actor: input.actor,
    action: 'SALE_POSTED',
    resourceType: 'sales_invoice',
    resourceId: receiptNo,
    summary: `Posted sale ${receiptNo} (${(totalMinor / 100).toFixed(2)} SDG, ${input.paymentMethod})`,
    eventType: 'sale.posted',
  });

  const nextState: ErpState = {
    ...state,
    batches: updatedBatches,
    movements: [...newMovements, ...state.movements],
    sales: [invoice, ...state.sales],
    journals: [journalEntry, ...state.journals],
    customers: updatedCustomers,
    prescriptions: updatedPrescriptions,
    auditLogs: [audit, ...state.auditLogs],
    outbox: [outboxEvent, ...state.outbox],
    receiptSeq: state.receiptSeq + 1,
    journalSeq: state.journalSeq + 1,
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
  const fresh = createInitialErpState();
  saveErpState(fresh);
  return fresh;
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

  const creditAccCode =
    inv.paymentMethod === 'cash' ? '1010' : inv.paymentMethod === 'bank' ? '1020' : '1100';
  const jeId = makeId('je');
  const entryNo = `JE-2026-${String(state.journalSeq).padStart(4, '0')}`;
  const lines: JournalLine[] = [
    { accountId: findAccountByCode(state, input.orgId, '4010'), debitMinor: inv.totalMinor, creditMinor: 0 },
    { accountId: findAccountByCode(state, input.orgId, creditAccCode), debitMinor: 0, creditMinor: inv.totalMinor },
  ];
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
    inv.paymentMethod === 'credit' && inv.customerId
      ? state.customers.map((c) =>
          c.id === inv.customerId && c.orgId === input.orgId
            ? { ...c, balanceMinor: Math.max(0, c.balanceMinor - inv.totalMinor) }
            : c
        )
      : state.customers;

  const { audit, outboxEvent } = await appendAuditAndOutbox(state, {
    orgId: input.orgId,
    branchId: input.branchId,
    actor: input.actor,
    action: 'SALES_RETURNED',
    resourceType: 'sales_return',
    resourceId: returnNo,
    summary: `Returned ${inv.receiptNo} (${(inv.totalMinor / 100).toFixed(2)} SDG)`,
    eventType: 'sale.returned',
  });

  return {
    ok: true,
    state: {
      ...state,
      batches: updatedBatches,
      movements: [...newMovements, ...state.movements],
      salesReturns: [retRecord, ...(state.salesReturns ?? [])],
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
      (parsed.schemaVersion !== 1 && parsed.schemaVersion !== ERP_SCHEMA_VERSION) ||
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
  }
): Promise<{ ok: true; state: ErpState } | { ok: false; error: string }> {
  const existing = state.products.find((p) => p.id === input.productId && p.orgId === input.orgId);
  if (!existing) return { ok: false, error: 'Product not found' };
  const duplicate = state.products.some(
    (p) => p.orgId === input.orgId && p.id !== input.productId && p.barcode === input.barcode.trim()
  );
  if (duplicate) return { ok: false, error: 'Barcode already exists in this organization catalog' };
  if (input.salePriceMinor <= 0 || input.costPriceMinor < 0) {
    return { ok: false, error: 'Prices must be valid non-negative numbers' };
  }

  const updated: Product = {
    ...existing,
    barcode: input.barcode.trim(),
    salePriceMinor: input.salePriceMinor,
    costPriceMinor: input.costPriceMinor,
    reorderLevel: Math.max(0, input.reorderLevel),
    requiresRx: input.requiresRx,
    version: existing.version + 1,
  };
  const { audit, outboxEvent } = await appendAuditAndOutbox(state, {
    orgId: input.orgId,
    branchId: input.branchId,
    actor: input.actor,
    action: 'PRODUCT_UPDATED',
    resourceType: 'product',
    resourceId: updated.sku,
    summary: `Updated ${updated.tradeNameEn} v${updated.version} (${(updated.salePriceMinor / 100).toFixed(2)} SDG)`,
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
  input: Omit<Product, 'id' | 'version'> & { actor: string; branchId: string }
): Promise<{ ok: true; state: ErpState } | { ok: false; error: string }> {
  const bc = input.barcode.trim();
  if (!bc) return { ok: false, error: 'Barcode is required' };
  const duplicate = state.products.some((p) => p.orgId === input.orgId && p.barcode === bc);
  if (duplicate) return { ok: false, error: `Duplicate barcode (${bc}) in organization catalog` };
  if (input.salePriceMinor <= 0) return { ok: false, error: 'Sale price must be greater than zero' };
  const next = await addProduct(state, { ...input, barcode: bc });
  return { ok: true, state: next };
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
    note: input.reason || `Supplier return of ${pur.invoiceNo}`,
    createdBy: input.actor,
    createdAt,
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

export async function addBankAccount(
  state: ErpState,
  input: {
    orgId: string;
    branchId: string;
    actor: string;
    bankName: string;
    accountNumber: string;
    currency: 'SDG' | 'USD' | 'SAR';
  }
): Promise<{ ok: true; state: ErpState } | { ok: false; error: string }> {
  if (!input.bankName.trim() || !input.accountNumber.trim()) {
    return { ok: false, error: 'Bank name and account number are required' };
  }
  const acct: BankAccount = {
    id: makeId('bnk'),
    orgId: input.orgId,
    bankName: input.bankName.trim(),
    accountNumber: input.accountNumber.trim(),
    currency: input.currency,
    glAccountId: findAccountByCode(state, input.orgId, '1020'),
  };
  const { audit, outboxEvent } = await appendAuditAndOutbox(state, {
    orgId: input.orgId,
    branchId: input.branchId,
    actor: input.actor,
    action: 'BANK_ACCOUNT_CREATED',
    resourceType: 'bank',
    resourceId: acct.accountNumber,
    summary: `Added bank account ${acct.bankName} (${acct.currency})`,
    eventType: 'bank.created',
  });
  return {
    ok: true,
    state: {
      ...state,
      banks: [...state.banks, acct],
      auditLogs: [audit, ...state.auditLogs],
      outbox: [outboxEvent, ...state.outbox],
    },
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

