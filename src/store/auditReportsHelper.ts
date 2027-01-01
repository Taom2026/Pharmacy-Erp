import {
  BankAccount,
  BankPaymentAppType,
  ErpState,
  InvoicePaymentMethod,
  Language,
  MedicalClaimPayment,
  PaymentVoucher,
  PurchaseInvoice,
  SaleInvoice,
} from '../types/erp';

export const BANK_APP_TYPE_LABELS: Record<BankPaymentAppType, { ar: string; en: string }> = {
  bank: { ar: 'حساب بنكي', en: 'Bank Account' },
  bankak: { ar: 'بنكك (Bankak)', en: 'Bankak' },
  ocash: { ar: 'أوكاش (O-Cash)', en: 'O-Cash' },
  custom: { ar: 'تطبيق دفع آخر', en: 'Custom Payment App' },
};

export function getBankAppTypeLabel(type: BankPaymentAppType | undefined, language: Language): string {
  const key: BankPaymentAppType = type ?? 'bank';
  return language === 'ar' ? BANK_APP_TYPE_LABELS[key].ar : BANK_APP_TYPE_LABELS[key].en;
}

/**
 * Formats a registered bank/payment app label explicitly so reports never collapse
 * into generic "Bank Transfer" when a registered account exists.
 */
export function formatBankAppLabel(
  bank: Pick<BankAccount, 'bankName' | 'paymentAppType'> | undefined,
  fallbackSnapshot: string | null | undefined,
  language: Language,
): string {
  if (bank) {
    const type = bank.paymentAppType ?? 'bank';
    const name = bank.bankName.trim();
    if (type === 'bankak') {
      return name.toLowerCase().includes('bankak') || name.includes('بنكك')
        ? name
        : language === 'ar'
          ? `بنكك — ${name}`
          : `Bankak — ${name}`;
    }
    if (type === 'ocash') {
      return name.toLowerCase().includes('o-cash') ||
        name.toLowerCase().includes('ocash') ||
        name.includes('أوكاش')
        ? name
        : language === 'ar'
          ? `أوكاش — ${name}`
          : `O-Cash — ${name}`;
    }
    return name;
  }
  const snap = fallbackSnapshot?.trim();
  if (snap) return snap;
  return language === 'ar' ? 'تحويل بنكي (غير محدد)' : 'Bank Transfer (Unspecified)';
}

/**
 * Masks sensitive account numbers for restricted users while showing trailing 4 digits
 * for operational reconciliation.
 */
export function maskAccountNumber(accountNumber: string | undefined | null, canViewFull: boolean): string {
  const raw = (accountNumber ?? '').trim();
  if (!raw) return '—';
  if (canViewFull) return raw;
  if (raw.length <= 4) return '****';
  return `${'*'.repeat(Math.min(8, raw.length - 4))}${raw.slice(-4)}`;
}

/** Formats an ISO timestamp or YYYY-MM-DD date in the local timezone. */
export function formatLocalDateTime(iso: string | undefined | null, language: Language): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(language === 'ar' ? 'ar-SD' : 'en-GB', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

/** Returns local calendar date key YYYY-MM-DD for filtering. */
export function toLocalDateKey(isoOrDate: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(isoOrDate)) return isoOrDate;
  const d = new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return isoOrDate.slice(0, 10);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export type AuditPeriodMode = 'monthly' | 'annual' | 'custom';

export interface AuditPeriodBounds {
  fromDate: string; // YYYY-MM-DD inclusive
  toDate: string;   // YYYY-MM-DD inclusive
  labelAr: string;
  labelEn: string;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function lastDayOfMonth(year: number, month1to12: number): number {
  return new Date(year, month1to12, 0).getDate();
}

export function getPeriodBounds(
  mode: AuditPeriodMode,
  opts: { year: number; month: number; fromDate?: string; toDate?: string },
): AuditPeriodBounds {
  const safeYear = Number.isFinite(opts.year) && opts.year >= 2000 && opts.year <= 2100 ? Math.trunc(opts.year) : new Date().getFullYear();
  const safeMonth = Math.min(12, Math.max(1, Math.trunc(opts.month || 1)));

  if (mode === 'annual') {
    return {
      fromDate: `${safeYear}-01-01`,
      toDate: `${safeYear}-12-31`,
      labelAr: `السنة المالية ${safeYear}`,
      labelEn: `Year ${safeYear}`,
    };
  }
  if (mode === 'custom' && opts.fromDate && opts.toDate) {
    const [a, b] = opts.fromDate <= opts.toDate ? [opts.fromDate, opts.toDate] : [opts.toDate, opts.fromDate];
    return {
      fromDate: a,
      toDate: b,
      labelAr: `من ${a} إلى ${b}`,
      labelEn: `${a} to ${b}`,
    };
  }
  const last = lastDayOfMonth(safeYear, safeMonth);
  const ym = `${safeYear}-${pad2(safeMonth)}`;
  return {
    fromDate: `${ym}-01`,
    toDate: `${ym}-${pad2(last)}`,
    labelAr: `شهر ${ym}`,
    labelEn: `Month ${ym}`,
  };
}

export function getPreviousPeriodBounds(
  mode: AuditPeriodMode,
  opts: { year: number; month: number; fromDate?: string; toDate?: string },
): AuditPeriodBounds {
  const safeYear = Number.isFinite(opts.year) ? Math.trunc(opts.year) : new Date().getFullYear();
  const safeMonth = Math.min(12, Math.max(1, Math.trunc(opts.month || 1)));

  if (mode === 'annual') {
    return getPeriodBounds('annual', { year: safeYear - 1, month: 1 });
  }
  if (mode === 'custom' && opts.fromDate && opts.toDate) {
    const current = getPeriodBounds('custom', opts);
    const startMs = new Date(`${current.fromDate}T00:00:00`).getTime();
    const endMs = new Date(`${current.toDate}T00:00:00`).getTime();
    const spanDays = Math.max(1, Math.round((endMs - startMs) / 86_400_000) + 1);
    const prevEnd = new Date(startMs - 86_400_000);
    const prevStart = new Date(prevEnd.getTime() - (spanDays - 1) * 86_400_000);
    const fmt = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
    return getPeriodBounds('custom', {
      year: prevStart.getFullYear(),
      month: prevStart.getMonth() + 1,
      fromDate: fmt(prevStart),
      toDate: fmt(prevEnd),
    });
  }
  const prevMonth = safeMonth === 1 ? 12 : safeMonth - 1;
  const prevYear = safeMonth === 1 ? safeYear - 1 : safeYear;
  return getPeriodBounds('monthly', { year: prevYear, month: prevMonth });
}

export function isInDateRange(isoOrDate: string, bounds: AuditPeriodBounds): boolean {
  const key = toLocalDateKey(isoOrDate);
  return key >= bounds.fromDate && key <= bounds.toDate;
}

export interface AuditFilter {
  mode: AuditPeriodMode;
  year: number;
  month: number;
  fromDate?: string;
  toDate?: string;
  employee?: string;
  supplierId?: string;
  productQuery?: string;
  paymentMethod?: 'all' | 'cash' | 'bank' | 'credit' | 'mixed';
  bankId?: string;
  transactionNo?: string;
  status?: string;
}

export interface PaymentAppBreakdownItem {
  key: string;
  method: 'cash' | 'bank' | 'credit';
  bankId: string | null;
  paymentAppType: BankPaymentAppType | null;
  label: string;
  accountHolderName: string | null;
  accountNumberMasked: string;
  txCount: number;
  totalMinor: number;
}

export interface AuditDiscrepancy {
  id: string;
  sourceType: 'sale' | 'purchase';
  docNo: string;
  severity: 'warning' | 'critical';
  expectedMinor: number;
  recordedMinor: number;
  diffMinor: number;
  reasonAr: string;
  reasonEn: string;
}

export interface SalesPaymentSplitRow {
  paymentMethod: InvoicePaymentMethod;
  bankId: string | null;
  bankLabel: string;
  paymentAppType: BankPaymentAppType | null;
  accountHolderName: string | null;
  accountNumberMasked: string;
  referenceNo: string | null;
  amountMinor: number;
  status: string;
}

export interface SalesAuditRow {
  invoiceId: string;
  receiptNo: string;
  createdAt: string;
  dateKey: string;
  employee: string;
  customerName: string;
  invoiceType: 'cash' | 'medical_contract';
  productSummary: string;
  productCodes: string;
  totalQty: number;
  grossMinor: number;
  discountMinor: number;
  netMinor: number;
  returnedMinor: number;
  paymentMethodDisplay: 'cash' | 'bank' | 'credit' | 'mixed';
  bankLabel: string;
  accountHolderName: string | null;
  accountNumberMasked: string;
  referenceNo: string | null;
  paymentSplits: SalesPaymentSplitRow[];
  status: 'completed' | 'partially_returned' | 'returned' | 'cancelled';
  journalEntryId: string;
  lines: Array<{
    productId: string;
    productName: string;
    barcode: string;
    sku: string;
    qty: number;
    unitPriceMinor: number;
    lineTotalMinor: number;
  }>;
}

export interface SalesAuditReport {
  bounds: AuditPeriodBounds;
  prevBounds: AuditPeriodBounds;
  generatedAt: string;
  txCount: number;
  grossSalesMinor: number;
  discountMinor: number;
  returnsMinor: number;
  cancelledMinor: number;
  netSalesMinor: number;
  cashMinor: number;
  bankMinor: number;
  creditMinor: number;
  customerOutstandingMinor: number;
  prevNetSalesMinor: number;
  deltaMinor: number;
  deltaPct: number | null;
  paymentAppBreakdown: PaymentAppBreakdownItem[];
  discrepancies: AuditDiscrepancy[];
  rows: SalesAuditRow[];
}

export interface PurchasesAuditRow {
  purchaseId: string;
  invoiceNo: string;
  supplierInvoiceNo: string | null;
  createdAt: string;
  dateKey: string;
  supplierId: string;
  supplierName: string;
  productId: string;
  productName: string;
  productCode: string;
  qty: number;
  unitCostMinor: number;
  grossMinor: number;
  discountMinor: number;
  finalMinor: number;
  paidMinor: number;
  remainingMinor: number;
  returnedMinor: number;
  paymentMethod: InvoicePaymentMethod;
  bankId: string | null;
  bankLabel: string;
  accountHolderName: string | null;
  accountNumberMasked: string;
  referenceNo: string | null;
  employee: string;
  paymentStatus: 'paid' | 'partial' | 'credit' | 'returned';
  journalEntryId: string;
}

export interface PurchasesAuditReport {
  bounds: AuditPeriodBounds;
  prevBounds: AuditPeriodBounds;
  generatedAt: string;
  txCount: number;
  grossPurchaseMinor: number;
  discountMinor: number;
  totalPurchaseMinor: number;
  paidMinor: number;
  outstandingMinor: number;
  returnsMinor: number;
  cashMinor: number;
  bankMinor: number;
  creditMinor: number;
  prevTotalPurchaseMinor: number;
  deltaMinor: number;
  deltaPct: number | null;
  supplierBreakdown: Array<{ supplierId: string; supplierName: string; txCount: number; totalMinor: number; paidMinor: number; remainingMinor: number }>;
  paymentAppBreakdown: PaymentAppBreakdownItem[];
  discrepancies: AuditDiscrepancy[];
  rows: PurchasesAuditRow[];
}

export interface BankTransferReportRow {
  id: string;
  sourceType: 'sale' | 'purchase' | 'claim_payment' | 'voucher';
  docNo: string;
  direction: 'in' | 'out';
  bankId: string | null;
  bankLabel: string;
  paymentAppType: BankPaymentAppType | null;
  accountHolderName: string | null;
  accountNumberMasked: string;
  referenceNo: string | null;
  amountMinor: number;
  timestamp: string;
  employee: string;
  counterparty: string;
  status: string;
}

function getSaleSplits(
  inv: SaleInvoice,
  bankMap: Map<string, BankAccount>,
  language: Language,
  canViewFullAccount: boolean,
): SalesPaymentSplitRow[] {
  if (inv.payments && inv.payments.length > 0) {
    return inv.payments.map((p) => {
      const bank = p.bankId ? bankMap.get(p.bankId) : undefined;
      return {
        paymentMethod: p.paymentMethod,
        bankId: p.bankId ?? null,
        bankLabel:
          p.paymentMethod === 'bank'
            ? formatBankAppLabel(bank, p.bankNameSnapshot, language)
            : p.paymentMethod === 'cash'
              ? language === 'ar'
                ? 'نقدي (كاش)'
                : 'Cash'
              : language === 'ar'
                ? 'آجل / ذمم'
                : 'Credit / Receivable',
        paymentAppType: p.paymentMethod === 'bank' ? (bank?.paymentAppType ?? 'bank') : null,
        accountHolderName: bank?.accountHolderName?.trim() || null,
        accountNumberMasked:
          p.paymentMethod === 'bank' ? maskAccountNumber(bank?.accountNumber, canViewFullAccount) : '—',
        referenceNo: p.referenceNo?.trim() || null,
        amountMinor: Math.round(p.amountMinor),
        status: p.status,
      };
    });
  }

  const bank = inv.bankId ? bankMap.get(inv.bankId) : undefined;
  return [
    {
      paymentMethod: inv.paymentMethod,
      bankId: inv.bankId ?? null,
      bankLabel:
        inv.paymentMethod === 'bank'
          ? formatBankAppLabel(bank, null, language)
          : inv.paymentMethod === 'cash'
            ? language === 'ar'
              ? 'نقدي (كاش)'
              : 'Cash'
            : language === 'ar'
              ? 'آجل / ذمم'
              : 'Credit / Receivable',
      paymentAppType: inv.paymentMethod === 'bank' ? (bank?.paymentAppType ?? 'bank') : null,
      accountHolderName: bank?.accountHolderName?.trim() || null,
      accountNumberMasked:
        inv.paymentMethod === 'bank' ? maskAccountNumber(bank?.accountNumber, canViewFullAccount) : '—',
      referenceNo: inv.bankReferenceNo?.trim() || null,
      amountMinor: Math.round(inv.totalMinor),
      status: 'posted',
    },
  ];
}

function resolveSaleMethodDisplay(splits: SalesPaymentSplitRow[], fallback: InvoicePaymentMethod): 'cash' | 'bank' | 'credit' | 'mixed' {
  const active = splits.filter((s) => s.status !== 'reversed' && s.status !== 'cancelled');
  if (active.length <= 1) return active[0]?.paymentMethod ?? fallback;
  const distinctMethods = new Set(active.map((s) => s.paymentMethod));
  const distinctBanks = new Set(active.filter((s) => s.bankId).map((s) => s.bankId));
  if (distinctMethods.size > 1 || distinctBanks.size > 1) return 'mixed';
  return active[0].paymentMethod;
}

function computeDeltaPct(currentMinor: number, prevMinor: number): number | null {
  if (prevMinor === 0) return currentMinor === 0 ? 0 : null;
  return Math.round(((currentMinor - prevMinor) / Math.abs(prevMinor)) * 1000) / 10;
}

function filterSaleRow(row: SalesAuditRow, filter: AuditFilter): boolean {
  if (filter.employee && filter.employee !== 'all' && row.employee !== filter.employee) return false;
  if (filter.paymentMethod && filter.paymentMethod !== 'all') {
    if (filter.paymentMethod === 'mixed') {
      if (row.paymentMethodDisplay !== 'mixed') return false;
    } else if (row.paymentMethodDisplay !== filter.paymentMethod) {
      // Allow matching if any split used that method (for audit drilldown)
      if (!row.paymentSplits.some((s) => s.paymentMethod === filter.paymentMethod)) return false;
    }
  }
  if (filter.bankId && filter.bankId !== 'all') {
    if (!row.paymentSplits.some((s) => s.bankId === filter.bankId)) return false;
  }
  if (filter.status && filter.status !== 'all' && row.status !== filter.status) return false;
  if (filter.transactionNo?.trim()) {
    const q = filter.transactionNo.trim().toLowerCase();
    const hitReceipt = row.receiptNo.toLowerCase().includes(q);
    const hitRef = row.paymentSplits.some((s) => (s.referenceNo ?? '').toLowerCase().includes(q));
    if (!hitReceipt && !hitRef) return false;
  }
  if (filter.productQuery?.trim()) {
    const q = filter.productQuery.trim().toLowerCase();
    const hit = row.lines.some(
      (l) =>
        l.productName.toLowerCase().includes(q) ||
        l.barcode.toLowerCase().includes(q) ||
        l.sku.toLowerCase().includes(q),
    );
    if (!hit) return false;
  }
  return true;
}

function addPaymentBreakdown(
  map: Map<string, PaymentAppBreakdownItem>,
  item: {
    method: 'cash' | 'bank' | 'credit';
    bankId: string | null;
    paymentAppType: BankPaymentAppType | null;
    label: string;
    accountHolderName: string | null;
    accountNumberMasked: string;
    amountMinor: number;
  },
): void {
  const key = item.method === 'bank' ? `bank:${item.bankId ?? item.label}` : item.method;
  const existing = map.get(key);
  if (existing) {
    existing.txCount += 1;
    existing.totalMinor += item.amountMinor;
  } else {
    map.set(key, {
      key,
      method: item.method,
      bankId: item.bankId,
      paymentAppType: item.paymentAppType,
      label: item.label,
      accountHolderName: item.accountHolderName,
      accountNumberMasked: item.accountNumberMasked,
      txCount: 1,
      totalMinor: item.amountMinor,
    });
  }
}

export function buildSalesAuditReport(
  state: ErpState,
  orgId: string,
  filter: AuditFilter,
  options: { language: Language; canViewFullAccount?: boolean },
): SalesAuditReport {
  const { language, canViewFullAccount = false } = options;
  const bounds = getPeriodBounds(filter.mode, filter);
  const prevBounds = getPreviousPeriodBounds(filter.mode, filter);
  const bankMap = new Map(state.banks.filter((b) => b.orgId === orgId).map((b) => [b.id, b]));
  const productMap = new Map(state.products.filter((p) => p.orgId === orgId).map((p) => [p.id, p]));
  const journalIds = new Set(state.journals.filter((j) => j.orgId === orgId).map((j) => j.id));

  const returnsByInvoiceId = new Map<string, number>();
  let periodReturnsStandaloneMinor = 0;
  for (const ret of state.salesReturns ?? []) {
    if (ret.orgId !== orgId) continue;
    if (isInDateRange(ret.createdAt, bounds)) {
      periodReturnsStandaloneMinor += Math.round(ret.refundTotalMinor);
    }
    returnsByInvoiceId.set(
      ret.originalInvoiceId,
      (returnsByInvoiceId.get(ret.originalInvoiceId) ?? 0) + Math.round(ret.refundTotalMinor),
    );
  }

  const orgSales = state.sales.filter((s) => s.orgId === orgId);
  const rows: SalesAuditRow[] = [];
  const discrepancies: AuditDiscrepancy[] = [];
  const breakdownMap = new Map<string, PaymentAppBreakdownItem>();

  let grossSalesMinor = 0;
  let discountMinor = 0;
  let returnsMinor = 0;
  let cancelledMinor = 0;
  let cashMinor = 0;
  let bankMinor = 0;
  let creditMinor = 0;
  let prevNetSalesMinor = 0;

  for (const inv of orgSales) {
    const inCurr = isInDateRange(inv.createdAt, bounds);
    const inPrev = isInDateRange(inv.createdAt, prevBounds);
    if (!inCurr && !inPrev) continue;

    if (inPrev) {
      const prevRet = (state.salesReturns ?? [])
        .filter((r) => r.orgId === orgId && r.originalInvoiceId === inv.id && isInDateRange(r.createdAt, prevBounds))
        .reduce((acc, r) => acc + Math.round(r.refundTotalMinor), 0);
      prevNetSalesMinor += Math.round(inv.totalMinor) - prevRet;
    }

    if (!inCurr) continue;

    const splits = getSaleSplits(inv, bankMap, language, canViewFullAccount);
    const methodDisplay = resolveSaleMethodDisplay(splits, inv.paymentMethod);
    const returnedMinor = returnsByInvoiceId.get(inv.id) ?? 0;
    const isCancelled = inv.contractSnapshot?.status === 'cancelled';
    const status: SalesAuditRow['status'] = isCancelled
      ? 'cancelled'
      : returnedMinor >= inv.totalMinor && inv.totalMinor > 0
        ? 'returned'
        : returnedMinor > 0
          ? 'partially_returned'
          : 'completed';

    const detailedLines = inv.lines.map((l) => {
      const p = productMap.get(l.productId);
      return {
        productId: l.productId,
        productName: l.productName || p?.tradeNameAr || p?.tradeNameEn || l.productId,
        barcode: p?.barcode || '',
        sku: p?.sku || '',
        qty: l.qty,
        unitPriceMinor: Math.round(l.unitPriceMinor),
        lineTotalMinor: Math.round(l.lineTotalMinor),
      };
    });

    const bankSplits = splits.filter((s) => s.paymentMethod === 'bank');
    const uniqueBankLabels = Array.from(new Set(bankSplits.map((s) => s.bankLabel)));
    const primaryBankSplit = bankSplits[0];

    const row: SalesAuditRow = {
      invoiceId: inv.id,
      receiptNo: inv.receiptNo,
      createdAt: inv.createdAt,
      dateKey: toLocalDateKey(inv.createdAt),
      employee: inv.createdBy || '—',
      customerName: inv.customerName || (language === 'ar' ? 'عميل نقدي' : 'Walk-in'),
      invoiceType: inv.invoiceType ?? 'cash',
      productSummary: detailedLines.map((l) => `${l.productName} ×${l.qty}`).join('، '),
      productCodes: detailedLines.map((l) => l.barcode || l.sku).filter(Boolean).join(', '),
      totalQty: detailedLines.reduce((acc, l) => acc + l.qty, 0),
      grossMinor: Math.round(inv.subtotalMinor ?? inv.totalMinor + (inv.discountMinor ?? 0)),
      discountMinor: Math.round(inv.discountMinor ?? 0),
      netMinor: Math.round(inv.totalMinor),
      returnedMinor,
      paymentMethodDisplay: methodDisplay,
      bankLabel:
        uniqueBankLabels.length > 0
          ? uniqueBankLabels.join(' + ')
          : methodDisplay === 'cash'
            ? language === 'ar'
              ? 'نقدي (كاش)'
              : 'Cash'
            : language === 'ar'
              ? 'آجل / ذمم'
              : 'Credit',
      accountHolderName:
        bankSplits.length === 1 ? primaryBankSplit?.accountHolderName ?? null : null,
      accountNumberMasked:
        bankSplits.length === 1 ? primaryBankSplit?.accountNumberMasked ?? '—' : bankSplits.length > 1 ? (language === 'ar' ? 'متعدد' : 'Multiple') : '—',
      referenceNo:
        bankSplits
          .map((s) => s.referenceNo)
          .filter(Boolean)
          .join(', ') || null,
      paymentSplits: splits,
      status,
      journalEntryId: inv.journalEntryId,
      lines: detailedLines,
    };

    if (!filterSaleRow(row, filter)) continue;
    rows.push(row);

    grossSalesMinor += row.grossMinor;
    discountMinor += row.discountMinor;
    returnsMinor += returnedMinor;
    if (isCancelled) {
      cancelledMinor += row.netMinor;
    }

    // Discrepancy check 1: Missing GL Journal reference
    if (!inv.journalEntryId || !journalIds.has(inv.journalEntryId)) {
      discrepancies.push({
        id: `disc-je-${inv.id}`,
        sourceType: 'sale',
        docNo: inv.receiptNo,
        severity: 'critical',
        expectedMinor: row.netMinor,
        recordedMinor: 0,
        diffMinor: row.netMinor,
        reasonAr: 'لا يوجد قيد محاسبي مطابق في دفتر اليومية لهذه الفاتورة.',
        reasonEn: 'No matching posted journal entry found for this sales invoice.',
      });
    }

    // Discrepancy check 2: Sum of payment splits vs invoice expected payable amount
    // For medical contracts, patient payment entries cover patientContributionMinor while institution covers the rest.
    const expectedPaymentSum =
      inv.contractSnapshot && inv.payments && inv.payments.length > 0
        ? Math.round(inv.contractSnapshot.patientContributionMinor)
        : row.netMinor;
    const activeSplits = splits.filter((s) => s.status !== 'reversed' && s.status !== 'cancelled');
    const actualSplitSum = activeSplits.reduce((acc, s) => acc + s.amountMinor, 0);
    if (activeSplits.length > 0 && actualSplitSum !== expectedPaymentSum) {
      discrepancies.push({
        id: `disc-pay-${inv.id}`,
        sourceType: 'sale',
        docNo: inv.receiptNo,
        severity: 'warning',
        expectedMinor: expectedPaymentSum,
        recordedMinor: actualSplitSum,
        diffMinor: actualSplitSum - expectedPaymentSum,
        reasonAr: 'مجموع سجلات الدفع لا يطابق صافي المبلغ المستحق للفاتورة.',
        reasonEn: 'Sum of payment records does not match the invoice net payable total.',
      });
    }

    for (const s of activeSplits) {
      if (s.paymentMethod === 'cash') cashMinor += s.amountMinor;
      else if (s.paymentMethod === 'bank') bankMinor += s.amountMinor;
      else creditMinor += s.amountMinor;
      addPaymentBreakdown(breakdownMap, {
        method: s.paymentMethod,
        bankId: s.bankId,
        paymentAppType: s.paymentAppType,
        label: s.bankLabel,
        accountHolderName: s.accountHolderName,
        accountNumberMasked: s.accountNumberMasked,
        amountMinor: s.amountMinor,
      });
    }
    // Include medical institution receivable share in credit tracking if applicable
    if (inv.contractSnapshot && inv.contractSnapshot.institutionContributionMinor > 0) {
      const instShare = Math.round(inv.contractSnapshot.institutionContributionMinor);
      creditMinor += instShare;
      addPaymentBreakdown(breakdownMap, {
        method: 'credit',
        bankId: null,
        paymentAppType: null,
        label:
          language === 'ar'
            ? `مطالبة جهة طبية — ${inv.contractSnapshot.institutionNameAr}`
            : `Medical Claim — ${inv.contractSnapshot.institutionNameEn}`,
        accountHolderName: null,
        accountNumberMasked: '—',
        amountMinor: instShare,
      });
    }
  }

  // If unfiltered by employee/bank/product/status, include standalone returns dated in period
  if (
    !filter.employee?.trim() &&
    (!filter.paymentMethod || filter.paymentMethod === 'all') &&
    (!filter.bankId || filter.bankId === 'all') &&
    !filter.productQuery?.trim() &&
    !filter.transactionNo?.trim() &&
    (!filter.status || filter.status === 'all')
  ) {
    returnsMinor = Math.max(returnsMinor, periodReturnsStandaloneMinor);
  }

  const netSalesMinor = rows.reduce((acc, r) => acc + r.netMinor, 0) - returnsMinor - cancelledMinor;
  const customerOutstandingMinor = state.customers
    .filter((c) => c.orgId === orgId && c.balanceMinor > 0)
    .reduce((acc, c) => acc + Math.round(c.balanceMinor), 0);

  return {
    bounds,
    prevBounds,
    generatedAt: new Date().toISOString(),
    txCount: rows.length,
    grossSalesMinor,
    discountMinor,
    returnsMinor,
    cancelledMinor,
    netSalesMinor,
    cashMinor,
    bankMinor,
    creditMinor,
    customerOutstandingMinor,
    prevNetSalesMinor,
    deltaMinor: netSalesMinor - prevNetSalesMinor,
    deltaPct: computeDeltaPct(netSalesMinor, prevNetSalesMinor),
    paymentAppBreakdown: Array.from(breakdownMap.values()).sort((a, b) => b.totalMinor - a.totalMinor),
    discrepancies,
    rows: rows.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)),
  };
}

function getPurchasePaidAndRemaining(p: PurchaseInvoice): { paid: number; remaining: number } {
  const finalTotal = Math.round(p.totalMinor);
  if (typeof p.paidAmountMinor === 'number' && typeof p.remainingBalanceMinor === 'number') {
    return { paid: Math.round(p.paidAmountMinor), remaining: Math.round(p.remainingBalanceMinor) };
  }
  if (p.paymentMethod === 'credit') {
    return { paid: 0, remaining: finalTotal };
  }
  return { paid: finalTotal, remaining: 0 };
}

export function buildPurchasesAuditReport(
  state: ErpState,
  orgId: string,
  filter: AuditFilter,
  options: { language: Language; canViewFullAccount?: boolean },
): PurchasesAuditReport {
  const { language, canViewFullAccount = false } = options;
  const bounds = getPeriodBounds(filter.mode, filter);
  const prevBounds = getPreviousPeriodBounds(filter.mode, filter);
  const bankMap = new Map(state.banks.filter((b) => b.orgId === orgId).map((b) => [b.id, b]));
  const supplierMap = new Map(state.suppliers.filter((s) => s.orgId === orgId).map((s) => [s.id, s]));
  const productMap = new Map(state.products.filter((p) => p.orgId === orgId).map((p) => [p.id, p]));
  const journalIds = new Set(state.journals.filter((j) => j.orgId === orgId).map((j) => j.id));

  const returnsByPurchaseId = new Map<string, number>();
  for (const ret of state.purchaseReturns ?? []) {
    if (ret.orgId !== orgId) continue;
    returnsByPurchaseId.set(
      ret.originalPurchaseId,
      (returnsByPurchaseId.get(ret.originalPurchaseId) ?? 0) + Math.round(ret.refundTotalMinor),
    );
  }

  const rows: PurchasesAuditRow[] = [];
  const discrepancies: AuditDiscrepancy[] = [];
  const breakdownMap = new Map<string, PaymentAppBreakdownItem>();
  const supplierBreakdownMap = new Map<
    string,
    { supplierId: string; supplierName: string; txCount: number; totalMinor: number; paidMinor: number; remainingMinor: number }
  >();

  let grossPurchaseMinor = 0;
  let discountMinor = 0;
  let totalPurchaseMinor = 0;
  let paidMinor = 0;
  let outstandingMinor = 0;
  let returnsMinor = 0;
  let cashMinor = 0;
  let bankMinor = 0;
  let creditMinor = 0;
  let prevTotalPurchaseMinor = 0;

  for (const p of state.purchases) {
    if (p.orgId !== orgId) continue;
    const dateSource = p.purchaseDate || p.createdAt;
    const inCurr = isInDateRange(dateSource, bounds);
    const inPrev = isInDateRange(dateSource, prevBounds);
    if (!inCurr && !inPrev) continue;

    if (inPrev) {
      prevTotalPurchaseMinor += Math.round(p.totalMinor);
    }
    if (!inCurr) continue;

    const sup = supplierMap.get(p.supplierId);
    const prod = productMap.get(p.productId);
    const bank = p.bankId ? bankMap.get(p.bankId) : undefined;
    const { paid, remaining } = getPurchasePaidAndRemaining(p);
    const returned = returnsByPurchaseId.get(p.id) ?? 0;
    const disc = Math.round(p.discountMinor ?? 0);
    const gross = Math.round(p.qty * p.unitCostMinor);
    const finalMinor = Math.round(p.totalMinor);
    const paymentStatus: PurchasesAuditRow['paymentStatus'] =
      returned >= finalMinor && finalMinor > 0
        ? 'returned'
        : remaining <= 0
          ? 'paid'
          : paid > 0
            ? 'partial'
            : 'credit';

    const row: PurchasesAuditRow = {
      purchaseId: p.id,
      invoiceNo: p.invoiceNo,
      supplierInvoiceNo: p.supplierInvoiceNo ?? null,
      createdAt: p.createdAt,
      dateKey: toLocalDateKey(dateSource),
      supplierId: p.supplierId,
      supplierName: sup?.name || p.supplierId,
      productId: p.productId,
      productName: prod?.tradeNameAr || prod?.tradeNameEn || p.productId,
      productCode: prod?.barcode || prod?.sku || '',
      qty: p.qty,
      unitCostMinor: Math.round(p.unitCostMinor),
      grossMinor: gross,
      discountMinor: disc,
      finalMinor,
      paidMinor: paid,
      remainingMinor: remaining,
      returnedMinor: returned,
      paymentMethod: p.paymentMethod,
      bankId: p.bankId ?? null,
      bankLabel:
        p.paymentMethod === 'bank'
          ? formatBankAppLabel(bank, null, language)
          : p.paymentMethod === 'cash'
            ? language === 'ar'
              ? 'نقدي (كاش)'
              : 'Cash'
            : language === 'ar'
              ? 'آجل (مورد)'
              : 'Credit (AP)',
      accountHolderName: bank?.accountHolderName?.trim() || null,
      accountNumberMasked:
        p.paymentMethod === 'bank' ? maskAccountNumber(bank?.accountNumber, canViewFullAccount) : '—',
      referenceNo: p.referenceNo ?? null,
      employee: p.createdBy || '—',
      paymentStatus,
      journalEntryId: p.journalEntryId,
    };

    // Filters
    if (filter.employee && filter.employee !== 'all' && row.employee !== filter.employee) continue;
    if (filter.supplierId && filter.supplierId !== 'all' && row.supplierId !== filter.supplierId) continue;
    if (filter.paymentMethod && filter.paymentMethod !== 'all' && filter.paymentMethod !== 'mixed' && row.paymentMethod !== filter.paymentMethod) continue;
    if (filter.bankId && filter.bankId !== 'all' && row.bankId !== filter.bankId) continue;
    if (filter.status && filter.status !== 'all' && row.paymentStatus !== filter.status) continue;
    if (filter.transactionNo?.trim()) {
      const q = filter.transactionNo.trim().toLowerCase();
      const hit =
        row.invoiceNo.toLowerCase().includes(q) ||
        (row.supplierInvoiceNo ?? '').toLowerCase().includes(q) ||
        (row.referenceNo ?? '').toLowerCase().includes(q);
      if (!hit) continue;
    }
    if (filter.productQuery?.trim()) {
      const q = filter.productQuery.trim().toLowerCase();
      const hit = row.productName.toLowerCase().includes(q) || row.productCode.toLowerCase().includes(q);
      if (!hit) continue;
    }

    rows.push(row);
    grossPurchaseMinor += gross;
    discountMinor += disc;
    totalPurchaseMinor += finalMinor;
    paidMinor += paid;
    outstandingMinor += remaining;
    returnsMinor += returned;

    if (!p.journalEntryId || !journalIds.has(p.journalEntryId)) {
      discrepancies.push({
        id: `disc-pur-je-${p.id}`,
        sourceType: 'purchase',
        docNo: p.invoiceNo,
        severity: 'critical',
        expectedMinor: finalMinor,
        recordedMinor: 0,
        diffMinor: finalMinor,
        reasonAr: 'لا يوجد قيد محاسبي مطابق لفاتورة المشتريات في دفتر اليومية.',
        reasonEn: 'No matching posted journal entry found for this purchase invoice.',
      });
    }

    if (p.paymentMethod === 'cash') cashMinor += paid;
    else if (p.paymentMethod === 'bank') bankMinor += paid;
    creditMinor += remaining;

    if (paid > 0 && (p.paymentMethod === 'cash' || p.paymentMethod === 'bank')) {
      addPaymentBreakdown(breakdownMap, {
        method: p.paymentMethod,
        bankId: row.bankId,
        paymentAppType: p.paymentMethod === 'bank' ? (bank?.paymentAppType ?? 'bank') : null,
        label: row.bankLabel,
        accountHolderName: row.accountHolderName,
        accountNumberMasked: row.accountNumberMasked,
        amountMinor: paid,
      });
    }
    if (remaining > 0) {
      addPaymentBreakdown(breakdownMap, {
        method: 'credit',
        bankId: null,
        paymentAppType: null,
        label: language === 'ar' ? 'ذمم موردين (آجل)' : 'Supplier Payables (Credit)',
        accountHolderName: null,
        accountNumberMasked: '—',
        amountMinor: remaining,
      });
    }

    const sb = supplierBreakdownMap.get(row.supplierId);
    if (sb) {
      sb.txCount += 1;
      sb.totalMinor += finalMinor;
      sb.paidMinor += paid;
      sb.remainingMinor += remaining;
    } else {
      supplierBreakdownMap.set(row.supplierId, {
        supplierId: row.supplierId,
        supplierName: row.supplierName,
        txCount: 1,
        totalMinor: finalMinor,
        paidMinor: paid,
        remainingMinor: remaining,
      });
    }
  }

  return {
    bounds,
    prevBounds,
    generatedAt: new Date().toISOString(),
    txCount: rows.length,
    grossPurchaseMinor,
    discountMinor,
    totalPurchaseMinor,
    paidMinor,
    outstandingMinor,
    returnsMinor,
    cashMinor,
    bankMinor,
    creditMinor,
    prevTotalPurchaseMinor,
    deltaMinor: totalPurchaseMinor - prevTotalPurchaseMinor,
    deltaPct: computeDeltaPct(totalPurchaseMinor, prevTotalPurchaseMinor),
    supplierBreakdown: Array.from(supplierBreakdownMap.values()).sort((a, b) => b.totalMinor - a.totalMinor),
    paymentAppBreakdown: Array.from(breakdownMap.values()).sort((a, b) => b.totalMinor - a.totalMinor),
    discrepancies,
    rows: rows.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)),
  };
}

/**
 * Extracts every individual bank / payment-app transfer across sales (splitting mixed payments),
 * purchases, medical claim payments, and payment vouchers.
 */
export function buildBankTransfersReport(
  state: ErpState,
  orgId: string,
  filter: AuditFilter,
  options: { language: Language; canViewFullAccount?: boolean },
): BankTransferReportRow[] {
  const { language, canViewFullAccount = false } = options;
  const bounds = getPeriodBounds(filter.mode, filter);
  const bankMap = new Map(state.banks.filter((b) => b.orgId === orgId).map((b) => [b.id, b]));
  const supplierMap = new Map(state.suppliers.filter((s) => s.orgId === orgId).map((s) => [s.id, s]));
  const instMap = new Map((state.medicalInstitutions ?? []).filter((i) => i.orgId === orgId).map((i) => [i.id, i]));
  const rows: BankTransferReportRow[] = [];

  for (const inv of state.sales) {
    if (inv.orgId !== orgId || !isInDateRange(inv.createdAt, bounds)) continue;
    const splits = getSaleSplits(inv, bankMap, language, canViewFullAccount);
    splits.forEach((s, idx) => {
      if (s.paymentMethod !== 'bank') return;
      rows.push({
        id: `sale-${inv.id}-${idx}`,
        sourceType: 'sale',
        docNo: inv.receiptNo,
        direction: 'in',
        bankId: s.bankId,
        bankLabel: s.bankLabel,
        paymentAppType: s.paymentAppType,
        accountHolderName: s.accountHolderName,
        accountNumberMasked: s.accountNumberMasked,
        referenceNo: s.referenceNo,
        amountMinor: s.amountMinor,
        timestamp: inv.createdAt,
        employee: inv.createdBy || '—',
        counterparty: inv.customerName || (language === 'ar' ? 'عميل نقدي' : 'Walk-in'),
        status: s.status,
      });
    });
  }

  for (const p of state.purchases) {
    if (p.orgId !== orgId || p.paymentMethod !== 'bank') continue;
    const dateSrc = p.purchaseDate || p.createdAt;
    if (!isInDateRange(dateSrc, bounds)) continue;
    const { paid } = getPurchasePaidAndRemaining(p);
    if (paid <= 0) continue;
    const bank = p.bankId ? bankMap.get(p.bankId) : undefined;
    rows.push({
      id: `pur-${p.id}`,
      sourceType: 'purchase',
      docNo: p.invoiceNo,
      direction: 'out',
      bankId: p.bankId ?? null,
      bankLabel: formatBankAppLabel(bank, null, language),
      paymentAppType: bank?.paymentAppType ?? 'bank',
      accountHolderName: bank?.accountHolderName?.trim() || null,
      accountNumberMasked: maskAccountNumber(bank?.accountNumber, canViewFullAccount),
      referenceNo: p.referenceNo ?? null,
      amountMinor: paid,
      timestamp: p.createdAt,
      employee: p.createdBy || '—',
      counterparty: supplierMap.get(p.supplierId)?.name || p.supplierId,
      status: 'posted',
    });
  }

  for (const cp of (state.medicalClaimPayments ?? []) as MedicalClaimPayment[]) {
    if (cp.orgId !== orgId || cp.paymentMethod !== 'bank' || !isInDateRange(cp.recordedAt, bounds)) continue;
    const bank = cp.bankId ? bankMap.get(cp.bankId) : undefined;
    const inst = instMap.get(cp.institutionId);
    rows.push({
      id: `claim-${cp.id}`,
      sourceType: 'claim_payment',
      docNo: cp.receiptNo,
      direction: 'in',
      bankId: cp.bankId ?? null,
      bankLabel: formatBankAppLabel(bank, null, language),
      paymentAppType: bank?.paymentAppType ?? 'bank',
      accountHolderName: bank?.accountHolderName?.trim() || null,
      accountNumberMasked: maskAccountNumber(bank?.accountNumber, canViewFullAccount),
      referenceNo: cp.referenceNo ?? null,
      amountMinor: Math.round(cp.amountMinor),
      timestamp: cp.recordedAt,
      employee: cp.recordedBy || '—',
      counterparty: inst ? (language === 'ar' ? inst.nameAr : inst.nameEn) : cp.institutionId,
      status: 'posted',
    });
  }

  for (const v of (state.vouchers ?? []) as PaymentVoucher[]) {
    if (v.orgId !== orgId || v.paymentMethod !== 'bank' || !isInDateRange(v.createdAt, bounds)) continue;
    const bank = v.bankId ? bankMap.get(v.bankId) : undefined;
    rows.push({
      id: `vch-${v.id}`,
      sourceType: 'voucher',
      docNo: v.voucherNo,
      direction: v.type === 'customer_receipt' || v.type === 'cash_to_bank' ? 'in' : 'out',
      bankId: v.bankId ?? null,
      bankLabel: formatBankAppLabel(bank, null, language),
      paymentAppType: bank?.paymentAppType ?? 'bank',
      accountHolderName: bank?.accountHolderName?.trim() || null,
      accountNumberMasked: maskAccountNumber(bank?.accountNumber, canViewFullAccount),
      referenceNo: v.referenceNo ?? null,
      amountMinor: Math.round(v.amountMinor),
      timestamp: v.createdAt,
      employee: v.createdBy || '—',
      counterparty: v.counterpartyName,
      status: 'posted',
    });
  }

  return rows
    .filter((r) => {
      if (filter.bankId && filter.bankId !== 'all' && r.bankId !== filter.bankId) return false;
      if (filter.employee && filter.employee !== 'all' && r.employee !== filter.employee) return false;
      if (filter.transactionNo?.trim()) {
        const q = filter.transactionNo.trim().toLowerCase();
        if (!r.docNo.toLowerCase().includes(q) && !(r.referenceNo ?? '').toLowerCase().includes(q)) return false;
      }
      return true;
    })
    .sort((a, b) => (a.timestamp < b.timestamp ? 1 : -1));
}

/**
 * Neutralizes spreadsheet formula injection (CWE-1236) before CSV quoting.
 */
export function sanitizeCsvCell(value: string | number | null | undefined): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const needsPrefix = /^[=+\-@\t\r]/.test(raw);
  const safe = needsPrefix ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function buildSafeCsvContent(
  headers: string[],
  rows: Array<Array<string | number | null | undefined>>,
): string {
  const lines = [
    headers.map(sanitizeCsvCell).join(','),
    ...rows.map((r) => r.map(sanitizeCsvCell).join(',')),
  ];
  return `\uFEFF${lines.join('\r\n')}`;
}

export function downloadSafeExcelCsv(
  filename: string,
  headers: string[],
  rows: Array<Array<string | number | null | undefined>>,
): void {
  const csv = buildSafeCsvContent(headers, rows);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
