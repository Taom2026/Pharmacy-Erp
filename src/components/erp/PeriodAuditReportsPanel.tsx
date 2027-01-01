import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpDown,
  ArrowUpRight,
  Building2,
  Calendar,
  Download,
  Eye,
  FileSpreadsheet,
  Filter,
  Landmark,
  Printer,
  RotateCcw,
  Search,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import { formatMoneyMinor } from '../../bridge/desktopBridge';
import {
  AuditFilter,
  AuditPeriodMode,
  BankTransferReportRow,
  buildBankTransfersReport,
  buildPurchasesAuditReport,
  buildSalesAuditReport,
  downloadSafeExcelCsv,
  formatBankAppLabel,
  formatLocalDateTime,
  getBankAppTypeLabel,
  PurchasesAuditRow,
  SalesAuditRow,
} from '../../store/auditReportsHelper';
import { PharmacyBranding } from '../../store/brandingStore';
import { recordAuditReportExport } from '../../store/erpStore';
import { ErpState, Language, PermissionId } from '../../types/erp';
import { FormField } from './FormField';
import { PrintDocumentFooter, PrintDocumentHeader } from './PrintDocumentFrame';

export type PeriodAuditPanelMode = 'sales_audit' | 'purchases_audit' | 'detailed_reports';

interface PeriodAuditReportsPanelProps {
  mode: PeriodAuditPanelMode;
  state: ErpState;
  language: Language;
  orgId: string;
  branchId?: string;
  actor?: string;
  permissions?: PermissionId[];
  isSystemAdmin?: boolean;
  branding?: PharmacyBranding;
  onUpdateState?: (next: ErpState) => void;
}

type SortDir = 'asc' | 'desc';

export function PeriodAuditReportsPanel({
  mode,
  state,
  language,
  orgId,
  branchId,
  actor,
  permissions = [],
  isSystemAdmin = false,
  branding,
  onUpdateState,
}: PeriodAuditReportsPanelProps) {
  const isAr = language === 'ar';
  const now = new Date();
  const canExport = isSystemAdmin || permissions.includes('reports.export');
  const canViewFullAccount =
    isSystemAdmin ||
    permissions.includes('banks.edit') ||
    permissions.includes('banks.delete') ||
    permissions.includes('accounting.view_statements');
  const canFilterEmployees = isSystemAdmin || permissions.includes('reports.view_employee_tx');

  const [periodMode, setPeriodMode] = useState<AuditPeriodMode>('monthly');
  const [year, setYear] = useState<number>(now.getFullYear());
  const [month, setMonth] = useState<number>(now.getMonth() + 1);
  const [fromDate, setFromDate] = useState<string>(
    `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`,
  );
  const [toDate, setToDate] = useState<string>(now.toISOString().slice(0, 10));
  const [employee, setEmployee] = useState<string>('all');
  const [supplierId, setSupplierId] = useState<string>('all');
  const [productQuery, setProductQuery] = useState<string>('');
  const [paymentMethod, setPaymentMethod] = useState<'all' | 'cash' | 'bank' | 'credit' | 'mixed'>('all');
  const [bankId, setBankId] = useState<string>('all');
  const [transactionNo, setTransactionNo] = useState<string>('');
  const [status, setStatus] = useState<string>('all');
  const [detailTab, setDetailTab] = useState<'sales' | 'purchases' | 'transfers'>('sales');
  const [sortCol, setSortCol] = useState<string>('date');
  const [sortDir, setSortDir] = useState<SortDir>('desc');
  const [selectedSale, setSelectedSale] = useState<SalesAuditRow | null>(null);
  const [selectedPurchase, setSelectedPurchase] = useState<PurchasesAuditRow | null>(null);
  const [selectedTransfer, setSelectedTransfer] = useState<BankTransferReportRow | null>(null);

  const filter: AuditFilter = useMemo(
    () => ({
      mode: periodMode,
      year,
      month,
      fromDate,
      toDate,
      employee: canFilterEmployees ? employee : 'all',
      supplierId,
      productQuery,
      paymentMethod,
      bankId,
      transactionNo,
      status,
    }),
    [
      periodMode,
      year,
      month,
      fromDate,
      toDate,
      canFilterEmployees,
      employee,
      supplierId,
      productQuery,
      paymentMethod,
      bankId,
      transactionNo,
      status,
    ],
  );

  const salesReport = useMemo(
    () => buildSalesAuditReport(state, orgId, filter, { language, canViewFullAccount }),
    [state, orgId, filter, language, canViewFullAccount],
  );

  const purchasesReport = useMemo(
    () => buildPurchasesAuditReport(state, orgId, filter, { language, canViewFullAccount }),
    [state, orgId, filter, language, canViewFullAccount],
  );

  const transfers = useMemo(
    () => buildBankTransfersReport(state, orgId, filter, { language, canViewFullAccount }),
    [state, orgId, filter, language, canViewFullAccount],
  );

  const orgBanks = useMemo(() => state.banks.filter((b) => b.orgId === orgId), [state.banks, orgId]);
  const orgSuppliers = useMemo(() => state.suppliers.filter((s) => s.orgId === orgId), [state.suppliers, orgId]);
  const employeeOptions = useMemo(() => {
    const names = new Set<string>();
    state.sales.filter((s) => s.orgId === orgId).forEach((s) => s.createdBy && names.add(s.createdBy));
    state.purchases.filter((p) => p.orgId === orgId).forEach((p) => p.createdBy && names.add(p.createdBy));
    state.employees.filter((e) => e.orgId === orgId).forEach((e) => names.add(e.username));
    return Array.from(names).sort();
  }, [state.sales, state.purchases, state.employees, orgId]);

  const toggleSort = (col: string) => {
    if (sortCol === col) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortCol(col);
      setSortDir('desc');
    }
  };

  const sortedSalesRows = useMemo(() => {
    const list = [...salesReport.rows];
    const mult = sortDir === 'asc' ? 1 : -1;
    list.sort((a, b) => {
      switch (sortCol) {
        case 'docNo':
          return a.receiptNo.localeCompare(b.receiptNo) * mult;
        case 'amount':
          return (a.netMinor - b.netMinor) * mult;
        case 'employee':
          return a.employee.localeCompare(b.employee) * mult;
        case 'method':
          return a.bankLabel.localeCompare(b.bankLabel) * mult;
        default:
          return a.createdAt.localeCompare(b.createdAt) * mult;
      }
    });
    return list;
  }, [salesReport.rows, sortCol, sortDir]);

  const sortedPurchaseRows = useMemo(() => {
    const list = [...purchasesReport.rows];
    const mult = sortDir === 'asc' ? 1 : -1;
    list.sort((a, b) => {
      switch (sortCol) {
        case 'docNo':
          return a.invoiceNo.localeCompare(b.invoiceNo) * mult;
        case 'amount':
          return (a.finalMinor - b.finalMinor) * mult;
        case 'supplier':
          return a.supplierName.localeCompare(b.supplierName) * mult;
        case 'method':
          return a.bankLabel.localeCompare(b.bankLabel) * mult;
        default:
          return a.createdAt.localeCompare(b.createdAt) * mult;
      }
    });
    return list;
  }, [purchasesReport.rows, sortCol, sortDir]);

  const resetFilters = () => {
    setEmployee('all');
    setSupplierId('all');
    setProductQuery('');
    setPaymentMethod('all');
    setBankId('all');
    setTransactionNo('');
    setStatus('all');
  };

  const logExport = async (title: string, format: 'csv' | 'pdf_print', periodLabel: string) => {
    if (!onUpdateState || !branchId || !actor) return;
    try {
      const next = await recordAuditReportExport(state, {
        orgId,
        branchId,
        actor,
        reportTitle: title,
        format,
        periodLabel,
      });
      onUpdateState(next);
    } catch {
      // Non-blocking audit log notification
    }
  };

  const activeReportView =
    mode === 'detailed_reports' ? detailTab : mode === 'sales_audit' ? 'sales' : 'purchases';

  const periodLabel = isAr ? salesReport.bounds.labelAr : salesReport.bounds.labelEn;
  const generatedLabel = formatLocalDateTime(salesReport.generatedAt, language);

  const handleExportCsv = async () => {
    if (!canExport) return;
    if (activeReportView === 'sales') {
      downloadSafeExcelCsv(
        `sales_audit_${salesReport.bounds.fromDate}_${salesReport.bounds.toDate}.csv`,
        [
          isAr ? 'رقم الفاتورة' : 'Invoice No',
          isAr ? 'التاريخ والوقت' : 'Date & Time',
          isAr ? 'الأصناف' : 'Products',
          isAr ? 'الأكواد' : 'Barcode/SKU',
          isAr ? 'الكمية' : 'Qty',
          isAr ? 'الإجمالي قبل الخصم' : 'Gross SDG',
          isAr ? 'الخصم' : 'Discount SDG',
          isAr ? 'الصافي النهائي' : 'Final Net SDG',
          isAr ? 'المرتجع' : 'Returned SDG',
          isAr ? 'طريقة الدفع' : 'Payment Method',
          isAr ? 'البنك / تطبيق الدفع' : 'Bank / Payment App',
          isAr ? 'صاحب الحساب' : 'Account Holder',
          isAr ? 'رقم الحساب' : 'Account Number',
          isAr ? 'المرجع' : 'Reference No',
          isAr ? 'الموظف' : 'Employee',
          isAr ? 'الحالة' : 'Status',
        ],
        sortedSalesRows.map((r) => [
          r.receiptNo,
          formatLocalDateTime(r.createdAt, language),
          r.productSummary,
          r.productCodes,
          r.totalQty,
          (r.grossMinor / 100).toFixed(2),
          (r.discountMinor / 100).toFixed(2),
          (r.netMinor / 100).toFixed(2),
          (r.returnedMinor / 100).toFixed(2),
          r.paymentMethodDisplay,
          r.bankLabel,
          r.accountHolderName ?? '',
          r.accountNumberMasked,
          r.referenceNo ?? '',
          r.employee,
          r.status,
        ]),
      );
      await logExport('Sales Audit Report', 'csv', periodLabel);
    } else if (activeReportView === 'purchases') {
      downloadSafeExcelCsv(
        `purchases_audit_${purchasesReport.bounds.fromDate}_${purchasesReport.bounds.toDate}.csv`,
        [
          isAr ? 'رقم الفاتورة' : 'Invoice No',
          isAr ? 'فاتورة المورد' : 'Supplier Invoice',
          isAr ? 'التاريخ' : 'Date',
          isAr ? 'المورد' : 'Supplier',
          isAr ? 'الدواء' : 'Product',
          isAr ? 'الكود' : 'Code',
          isAr ? 'الكمية' : 'Qty',
          isAr ? 'تكلفة الوحدة' : 'Unit Cost SDG',
          isAr ? 'الإجمالي' : 'Gross SDG',
          isAr ? 'الخصم' : 'Discount SDG',
          isAr ? 'النهائي' : 'Final SDG',
          isAr ? 'المدفوع' : 'Paid SDG',
          isAr ? 'المتبقي' : 'Outstanding SDG',
          isAr ? 'طريقة الدفع' : 'Method',
          isAr ? 'البنك / تطبيق الدفع' : 'Bank / Payment App',
          isAr ? 'صاحب الحساب' : 'Account Holder',
          isAr ? 'الموظف' : 'Employee',
          isAr ? 'حالة الدفع' : 'Payment Status',
        ],
        sortedPurchaseRows.map((r) => [
          r.invoiceNo,
          r.supplierInvoiceNo ?? '',
          r.dateKey,
          r.supplierName,
          r.productName,
          r.productCode,
          r.qty,
          (r.unitCostMinor / 100).toFixed(2),
          (r.grossMinor / 100).toFixed(2),
          (r.discountMinor / 100).toFixed(2),
          (r.finalMinor / 100).toFixed(2),
          (r.paidMinor / 100).toFixed(2),
          (r.remainingMinor / 100).toFixed(2),
          r.paymentMethod,
          r.bankLabel,
          r.accountHolderName ?? '',
          r.employee,
          r.paymentStatus,
        ]),
      );
      await logExport('Purchases Audit Report', 'csv', periodLabel);
    } else {
      downloadSafeExcelCsv(
        `bank_transfers_${salesReport.bounds.fromDate}_${salesReport.bounds.toDate}.csv`,
        [
          isAr ? 'المرجع/المستند' : 'Document No',
          isAr ? 'المصدر' : 'Source',
          isAr ? 'الاتجاه' : 'Direction',
          isAr ? 'البنك / تطبيق الدفع' : 'Bank / Payment App',
          isAr ? 'صاحب الحساب' : 'Account Holder',
          isAr ? 'رقم الحساب' : 'Account Number',
          isAr ? 'رقم التحويل' : 'Transfer Ref',
          isAr ? 'المبلغ (SDG)' : 'Amount SDG',
          isAr ? 'الطرف المقابل' : 'Counterparty',
          isAr ? 'الموظف' : 'Employee',
          isAr ? 'التوقيت' : 'Timestamp',
        ],
        transfers.map((t) => [
          t.docNo,
          t.sourceType,
          t.direction,
          t.bankLabel,
          t.accountHolderName ?? '',
          t.accountNumberMasked,
          t.referenceNo ?? '',
          (t.amountMinor / 100).toFixed(2),
          t.counterparty,
          t.employee,
          formatLocalDateTime(t.timestamp, language),
        ]),
      );
      await logExport('Bank Transfers Detailed Report', 'csv', periodLabel);
    }
  };

  const handlePrintPdf = async () => {
    if (!canExport) return;
    await logExport(
      activeReportView === 'sales'
        ? 'Sales Audit Report'
        : activeReportView === 'purchases'
          ? 'Purchases Audit Report'
          : 'Bank Transfers Report',
      'pdf_print',
      periodLabel,
    );
    window.print();
  };

  const paymentMethodBadge = (m: string) => {
    if (m === 'cash') {
      return (
        <span className="inline-flex px-2 py-0.5 rounded text-[10px] font-semibold bg-[#16A34A]/10 text-[#16A34A]">
          {isAr ? 'نقدي (كاش)' : 'Cash'}
        </span>
      );
    }
    if (m === 'mixed') {
      return (
        <span className="inline-flex px-2 py-0.5 rounded text-[10px] font-semibold bg-[#D97706]/10 text-[#D97706]">
          {isAr ? 'دفع مختلط' : 'Mixed'}
        </span>
      );
    }
    if (m === 'credit') {
      return (
        <span className="inline-flex px-2 py-0.5 rounded text-[10px] font-semibold bg-[#64748B]/15 text-[var(--text-secondary)]">
          {isAr ? 'آجل / ذمم' : 'Credit'}
        </span>
      );
    }
    return (
      <span className="inline-flex px-2 py-0.5 rounded text-[10px] font-semibold bg-[#0284C7]/10 text-[#0284C7]">
        {isAr ? 'تحويل بنكي' : 'Bank'}
      </span>
    );
  };

  const renderDeltaBadge = (deltaMinor: number, deltaPct: number | null, prevLabel: string) => {
    const positive = deltaMinor >= 0;
    return (
      <div className="flex items-center gap-1.5 text-[11px] mt-1.5">
        <span
          className={`inline-flex items-center gap-0.5 font-semibold font-mono tabular-nums ${
            positive ? 'text-[#16A34A]' : 'text-[#DC2626]'
          }`}
          dir="ltr"
        >
          {positive ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
          {positive ? '+' : ''}
          {deltaPct !== null ? `${deltaPct}%` : '—'}
        </span>
        <span className="text-[var(--text-muted)]">
          {isAr ? `مقارنة بـ ${prevLabel}` : `vs ${prevLabel}`}
        </span>
      </div>
    );
  };

  const transferNetMinor = transfers.reduce(
    (acc, t) => acc + (t.direction === 'in' ? t.amountMinor : -t.amountMinor),
    0,
  );
  const transferInMinor = transfers
    .filter((t) => t.direction === 'in')
    .reduce((acc, t) => acc + t.amountMinor, 0);
  const transferOutMinor = transfers
    .filter((t) => t.direction === 'out')
    .reduce((acc, t) => acc + t.amountMinor, 0);

  return (
    <section className="space-y-4">
      <PrintDocumentHeader
        printOnly
        branding={branding}
        org={state.organizations.find((o) => o.id === orgId)}
        language={language}
        documentTitle={
          activeReportView === 'sales'
            ? isAr
              ? 'تقرير تدقيق ومطابقة المبيعات'
              : 'Sales Audit & Reconciliation Report'
            : activeReportView === 'purchases'
              ? isAr
                ? 'تقرير تدقيق ومطابقة المشتريات'
                : 'Purchases Audit & Reconciliation Report'
              : isAr
                ? 'تقرير التحويلات البنكية وتطبيقات الدفع'
                : 'Bank & Payment App Transfers Report'
        }
        referenceNo={`${periodLabel} · ${generatedLabel}`}
      />

      {/* Period & Header Toolbar */}
      <div className="surface-panel rounded-lg p-4 space-y-4 no-print">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[var(--accent)]" />
              {mode === 'sales_audit'
                ? isAr
                  ? 'تدقيق ومطابقة المبيعات (للقراءة فقط)'
                  : 'Sales Audit & Reconciliation (Read-Only)'
                : mode === 'purchases_audit'
                  ? isAr
                    ? 'تدقيق ومطابقة المشتريات (للقراءة فقط)'
                    : 'Purchases Audit & Reconciliation (Read-Only)'
                  : isAr
                    ? 'التقارير المالية التفصيلية وتحويلات البنوك'
                    : 'Detailed Financial & Bank Transfer Reports'}
            </h2>
            <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
              {isAr
                ? `الفترة: ${periodLabel} · وقت التوليد: ${generatedLabel} · لا يقوم التدقيق بتعديل أي معاملات تاريخية.`
                : `Period: ${periodLabel} · Generated: ${generatedLabel} · Read-only audit; historical records are never modified.`}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canExport && (
              <>
                <button
                  type="button"
                  onClick={handleExportCsv}
                  className="h-8 px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface)] hover:bg-[var(--surface-subtle)] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-[#16A34A]" />
                  {isAr ? 'تصدير Excel (CSV)' : 'Export Excel (CSV)'}
                </button>
                <button
                  type="button"
                  onClick={handlePrintPdf}
                  className="h-8 px-3 rounded bg-[var(--accent)] text-white dark:text-[#0B1117] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  {isAr ? 'طباعة / حفظ PDF' : 'Print / Save PDF'}
                </button>
              </>
            )}
          </div>
        </div>

        {/* Sub-switcher inside Detailed Reports mode */}
        {mode === 'detailed_reports' && (
          <div className="flex flex-wrap gap-1.5 border-b border-[var(--border-hairline)] pb-3">
            {[
              { id: 'sales' as const, label: isAr ? 'المبيعات التفصيلية' : 'Detailed Sales' },
              { id: 'purchases' as const, label: isAr ? 'المشتريات التفصيلية' : 'Detailed Purchases' },
              {
                id: 'transfers' as const,
                label: isAr
                  ? `التحويلات البنكية والتطبيقات (${transfers.length})`
                  : `Bank & App Transfers (${transfers.length})`,
              },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setDetailTab(t.id)}
                className={`h-8 px-3 rounded text-xs font-semibold cursor-pointer ${
                  detailTab === t.id
                    ? 'bg-[var(--accent)] text-white dark:text-[#0B1117]'
                    : 'bg-[var(--surface-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        )}

        {/* Period Picker Row */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <FormField label={isAr ? 'نوع الفترة' : 'Period Type'} required>
            <div className="grid grid-cols-3 gap-1 bg-[var(--surface-subtle)] p-0.5 rounded border border-[var(--border-hairline)]">
              {(
                [
                  { id: 'monthly', ar: 'شهري', en: 'Month' },
                  { id: 'annual', ar: 'سنوي', en: 'Year' },
                  { id: 'custom', ar: 'مخصص', en: 'Custom' },
                ] as const
              ).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPeriodMode(p.id)}
                  className={`h-7 rounded text-[11px] font-semibold cursor-pointer ${
                    periodMode === p.id
                      ? 'bg-[var(--surface)] text-[var(--accent)] shadow-sm'
                      : 'text-[var(--text-muted)]'
                  }`}
                >
                  {isAr ? p.ar : p.en}
                </button>
              ))}
            </div>
          </FormField>

          {periodMode !== 'custom' ? (
            <FormField label={isAr ? 'السنة' : 'Year'} required>
              <input
                type="number"
                min={2020}
                max={2100}
                value={year}
                onChange={(e) => setYear(Number(e.target.value) || now.getFullYear())}
                className="h-9 w-full px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-xs font-mono"
                dir="ltr"
              />
            </FormField>
          ) : (
            <FormField label={isAr ? 'من تاريخ' : 'From Date'} required>
              <input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="h-9 w-full px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-xs font-mono"
                dir="ltr"
              />
            </FormField>
          )}

          {periodMode === 'monthly' && (
            <FormField label={isAr ? 'الشهر' : 'Month'} required>
              <select
                value={month}
                onChange={(e) => setMonth(Number(e.target.value))}
                className="h-9 w-full px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-xs"
              >
                {Array.from({ length: 12 }, (_, idx) => idx + 1).map((m) => (
                  <option key={m} value={m}>
                    {String(m).padStart(2, '0')} —{' '}
                    {new Date(2026, m - 1, 1).toLocaleString(isAr ? 'ar' : 'en', { month: 'long' })}
                  </option>
                ))}
              </select>
            </FormField>
          )}
          {periodMode === 'custom' && (
            <FormField label={isAr ? 'إلى تاريخ' : 'To Date'} required>
              <input
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="h-9 w-full px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-xs font-mono"
                dir="ltr"
              />
            </FormField>
          )}

          <FormField label={isAr ? 'طريقة الدفع' : 'Payment Method'}>
            <select
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value as AuditFilter['paymentMethod'] & string)}
              className="h-9 w-full px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-xs"
            >
              <option value="all">{isAr ? 'الكل' : 'All Methods'}</option>
              <option value="cash">{isAr ? 'نقدي (كاش)' : 'Cash'}</option>
              <option value="bank">{isAr ? 'تحويل بنكي / تطبيق' : 'Bank / Payment App'}</option>
              <option value="credit">{isAr ? 'آجل / ذمم' : 'Credit'}</option>
              {activeReportView === 'sales' && (
                <option value="mixed">{isAr ? 'دفع مختلط' : 'Mixed'}</option>
              )}
            </select>
          </FormField>

          <FormField label={isAr ? 'الحساب البنكي / التطبيق' : 'Bank / Payment App'}>
            <select
              value={bankId}
              onChange={(e) => setBankId(e.target.value)}
              className="h-9 w-full px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-xs"
            >
              <option value="all">{isAr ? 'كل الحسابات والتطبيقات' : 'All Accounts & Apps'}</option>
              {orgBanks.map((b) => (
                <option key={b.id} value={b.id}>
                  {formatBankAppLabel(b, null, language)}
                  {b.isActive === false ? (isAr ? ' (مؤرشف)' : ' (Archived)') : ''}
                </option>
              ))}
            </select>
          </FormField>
        </div>

        {/* Advanced Filter Row */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 pt-2 border-t border-[var(--border-hairline)]">
          {canFilterEmployees && (
            <FormField label={isAr ? 'الموظف / المستخدم' : 'Employee / User'}>
              <select
                value={employee}
                onChange={(e) => setEmployee(e.target.value)}
                className="h-9 w-full px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-xs"
              >
                <option value="all">{isAr ? 'كل الموظفين' : 'All Employees'}</option>
                {employeeOptions.map((emp) => (
                  <option key={emp} value={emp}>
                    {emp}
                  </option>
                ))}
              </select>
            </FormField>
          )}

          {activeReportView === 'purchases' && (
            <FormField label={isAr ? 'المورد' : 'Supplier'}>
              <select
                value={supplierId}
                onChange={(e) => setSupplierId(e.target.value)}
                className="h-9 w-full px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-xs"
              >
                <option value="all">{isAr ? 'كل الموردين' : 'All Suppliers'}</option>
                {orgSuppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </FormField>
          )}

          <FormField label={isAr ? 'رقم الفاتورة / المرجع' : 'Invoice / Ref No'}>
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute start-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                value={transactionNo}
                onChange={(e) => setTransactionNo(e.target.value)}
                placeholder={isAr ? 'مثال: RCP- أو REF' : 'e.g. RCP- or REF'}
                className="h-9 w-full ps-8 pe-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-xs font-mono"
                dir="ltr"
              />
            </div>
          </FormField>

          {activeReportView !== 'transfers' && (
            <FormField label={isAr ? 'بحث بالدواء / الباركود' : 'Medicine / Barcode'}>
              <input
                value={productQuery}
                onChange={(e) => setProductQuery(e.target.value)}
                placeholder={isAr ? 'اسم الدواء أو الباركود...' : 'Drug name or barcode...'}
                className="h-9 w-full px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-xs"
              />
            </FormField>
          )}

          <FormField label={isAr ? 'حالة المعاملة' : 'Status'}>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className="h-9 w-full px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-xs"
            >
              <option value="all">{isAr ? 'كل الحالات' : 'All Statuses'}</option>
              {activeReportView === 'sales' ? (
                <>
                  <option value="completed">{isAr ? 'مكتملة' : 'Completed'}</option>
                  <option value="partially_returned">{isAr ? 'مرتجع جزئي' : 'Partially Returned'}</option>
                  <option value="returned">{isAr ? 'مرتجع كامل' : 'Returned'}</option>
                  <option value="cancelled">{isAr ? 'ملغاة' : 'Cancelled'}</option>
                </>
              ) : (
                <>
                  <option value="paid">{isAr ? 'مدفوعة بالكامل' : 'Paid'}</option>
                  <option value="partial">{isAr ? 'مدفوعة جزئياً' : 'Partial'}</option>
                  <option value="credit">{isAr ? 'آجل غير مدفوع' : 'Credit'}</option>
                  <option value="returned">{isAr ? 'مرتجع' : 'Returned'}</option>
                </>
              )}
            </select>
          </FormField>

          <div className="flex items-end">
            <button
              type="button"
              onClick={resetFilters}
              className="h-9 px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface)] hover:bg-[var(--surface-subtle)] text-xs font-medium flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              {isAr ? 'إعادة ضبط الفلاتر' : 'Reset Filters'}
            </button>
          </div>
        </div>
      </div>

      {/* SALES AUDIT & DETAILED SALES */}
      {activeReportView === 'sales' && (
        <div className="space-y-4">
          {/* KPIs */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="surface-panel rounded-lg p-4">
              <div className="text-[11px] text-[var(--text-muted)]">
                {isAr ? 'عدد فواتير المبيعات' : 'Sales Invoices'}
              </div>
              <div className="mt-1 text-lg font-bold font-mono tabular-nums" dir="ltr">
                {salesReport.txCount}
              </div>
              <div className="text-[10px] text-[var(--text-muted)] mt-1">
                {isAr ? 'قبل الخصم:' : 'Gross:'} {formatMoneyMinor(salesReport.grossSalesMinor)}
              </div>
            </div>
            <div className="surface-panel rounded-lg p-4">
              <div className="text-[11px] text-[var(--text-muted)]">
                {isAr ? 'صافي المبيعات (SDG)' : 'Net Sales (SDG)'}
              </div>
              <div className="mt-1 text-lg font-bold font-mono tabular-nums text-[var(--accent)]" dir="ltr">
                {formatMoneyMinor(salesReport.netSalesMinor)}
              </div>
              {renderDeltaBadge(
                salesReport.deltaMinor,
                salesReport.deltaPct,
                isAr ? salesReport.prevBounds.labelAr : salesReport.prevBounds.labelEn,
              )}
            </div>
            <div className="surface-panel rounded-lg p-4">
              <div className="text-[11px] text-[var(--text-muted)]">
                {isAr ? 'الخصومات / المرتجعات' : 'Discounts / Returns'}
              </div>
              <div className="mt-1 text-sm font-bold font-mono tabular-nums text-[#D97706]" dir="ltr">
                {formatMoneyMinor(salesReport.discountMinor)}
              </div>
              <div className="text-[11px] font-mono tabular-nums text-[#DC2626] mt-0.5" dir="ltr">
                {isAr ? 'مرتجع:' : 'Ret:'} {formatMoneyMinor(salesReport.returnsMinor)}
              </div>
            </div>
            <div className="surface-panel rounded-lg p-4">
              <div className="text-[11px] text-[var(--text-muted)]">
                {isAr ? 'كاش / بنوك وتطبيقات / آجل' : 'Cash / Bank Apps / Credit'}
              </div>
              <div className="mt-1 space-y-0.5 text-[11px] font-mono tabular-nums" dir="ltr">
                <div className="text-[#16A34A]">{isAr ? 'كاش:' : 'Cash:'} {formatMoneyMinor(salesReport.cashMinor)}</div>
                <div className="text-[#0284C7]">{isAr ? 'بنوك:' : 'Bank:'} {formatMoneyMinor(salesReport.bankMinor)}</div>
                <div className="text-[var(--text-muted)]">{isAr ? 'آجل:' : 'Credit:'} {formatMoneyMinor(salesReport.creditMinor)}</div>
              </div>
            </div>
          </div>

          {/* Discrepancy Alert */}
          {salesReport.discrepancies.length > 0 && (
            <div className="rounded-lg border border-[#DC2626]/40 bg-[#DC2626]/5 p-4 space-y-2">
              <div className="flex items-center gap-2 text-xs font-bold text-[#DC2626]">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                {isAr
                  ? `تنبيه مطابقة: تم رصد ${salesReport.discrepancies.length} فرق بين الفواتير وسجلات الدفع أو القيود المحاسبية`
                  : `Reconciliation Alert: ${salesReport.discrepancies.length} discrepancy(ies) detected`}
              </div>
              <div className="space-y-1 text-[11px]">
                {salesReport.discrepancies.slice(0, 6).map((d) => (
                  <div key={d.id} className="flex flex-wrap justify-between gap-2 border-t border-[#DC2626]/15 pt-1">
                    <span>
                      <strong className="font-mono" dir="ltr">{d.docNo}</strong> — {isAr ? d.reasonAr : d.reasonEn}
                    </span>
                    <span className="font-mono font-semibold text-[#DC2626]" dir="ltr">
                      {isAr ? 'الفرق:' : 'Diff:'} {formatMoneyMinor(d.diffMinor)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Payment App Breakdown */}
          {salesReport.paymentAppBreakdown.length > 0 && (
            <div className="surface-panel rounded-lg p-4 space-y-3">
              <h3 className="text-xs font-bold flex items-center gap-1.5">
                <Landmark className="w-3.5 h-3.5 text-[var(--accent)]" />
                {isAr ? 'تفصيل التحصيل حسب البنك / تطبيق الدفع / الكاش' : 'Collection Breakdown by Bank / Payment App / Cash'}
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                {salesReport.paymentAppBreakdown.map((item) => (
                  <div
                    key={item.key}
                    className="rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] p-3 text-xs space-y-1"
                  >
                    <div className="font-semibold text-[var(--text-primary)]">{item.label}</div>
                    {item.paymentAppType && (
                      <div className="text-[10px] text-[var(--text-muted)]">
                        {getBankAppTypeLabel(item.paymentAppType, language)}
                      </div>
                    )}
                    {item.accountHolderName && (
                      <div className="text-[10px] text-[var(--text-secondary)]">
                        {isAr ? 'باسم:' : 'Holder:'} {item.accountHolderName}
                      </div>
                    )}
                    {item.method === 'bank' && (
                      <div className="text-[10px] font-mono text-[var(--text-muted)]" dir="ltr">
                        {isAr ? 'الحساب:' : 'Acct:'} {item.accountNumberMasked}
                      </div>
                    )}
                    <div className="flex items-center justify-between pt-1 border-t border-[var(--border-hairline)]">
                      <span className="text-[10px] text-[var(--text-muted)]">
                        {item.txCount} {isAr ? 'عملية' : 'tx'}
                      </span>
                      <span className="font-mono font-bold tabular-nums text-[var(--accent)]" dir="ltr">
                        {formatMoneyMinor(item.totalMinor)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Sales Table */}
          <div className="surface-panel rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold">
                {isAr
                  ? `سجل فواتير المبيعات (${sortedSalesRows.length})`
                  : `Sales Transactions (${sortedSalesRows.length})`}
              </span>
              <span className="font-mono text-[11px] text-[var(--text-muted)]" dir="ltr">
                {isAr ? 'أرصدة العملاء القائمة:' : 'Customer AR:'} {formatMoneyMinor(salesReport.customerOutstandingMinor)}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-b border-[var(--border-hairline)] text-[var(--text-muted)] bg-[var(--surface-subtle)]/50">
                    <th className="py-2.5 px-3 text-start">
                      <button type="button" onClick={() => toggleSort('docNo')} className="inline-flex items-center gap-1 font-medium cursor-pointer">
                        {isAr ? 'الفاتورة' : 'Invoice'} <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="py-2.5 px-3 text-start">
                      <button type="button" onClick={() => toggleSort('date')} className="inline-flex items-center gap-1 font-medium cursor-pointer">
                        {isAr ? 'التوقيت' : 'Timestamp'} <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="py-2.5 px-3 text-start font-medium">{isAr ? 'الأصناف / الكمية' : 'Items / Qty'}</th>
                    <th className="py-2.5 px-3 text-end">
                      <button type="button" onClick={() => toggleSort('amount')} className="inline-flex items-center gap-1 font-medium cursor-pointer">
                        {isAr ? 'الصافي' : 'Net SDG'} <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="py-2.5 px-3 text-start">
                      <button type="button" onClick={() => toggleSort('method')} className="inline-flex items-center gap-1 font-medium cursor-pointer">
                        {isAr ? 'الدفع / البنك أو التطبيق' : 'Payment / Bank App'} <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="py-2.5 px-3 text-start">
                      <button type="button" onClick={() => toggleSort('employee')} className="inline-flex items-center gap-1 font-medium cursor-pointer">
                        {isAr ? 'الموظف' : 'Employee'} <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="py-2.5 px-3 text-start font-medium">{isAr ? 'الحالة' : 'Status'}</th>
                    <th className="py-2.5 px-3 text-end font-medium no-print">{isAr ? 'تفاصيل' : 'View'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-hairline)]">
                  {sortedSalesRows.map((r) => (
                    <tr key={r.invoiceId} className="hover:bg-[var(--surface-subtle)]/60">
                      <td className="py-2.5 px-3 font-mono font-semibold whitespace-nowrap" dir="ltr">
                        <div>{r.receiptNo}</div>
                        <div className="text-[10px] font-sans font-normal text-[var(--text-muted)]">{r.customerName}</div>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[11px] whitespace-nowrap" dir="ltr">
                        {formatLocalDateTime(r.createdAt, language)}
                      </td>
                      <td className="py-2.5 px-3 max-w-[220px]">
                        <div className="truncate font-medium" title={r.productSummary}>{r.productSummary}</div>
                        <div className="text-[10px] text-[var(--text-muted)] font-mono" dir="ltr">
                          Qty: {r.totalQty} {r.productCodes ? `· ${r.productCodes}` : ''}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-end font-mono tabular-nums whitespace-nowrap" dir="ltr">
                        <div className="font-bold">{formatMoneyMinor(r.netMinor)}</div>
                        {r.discountMinor > 0 && (
                          <div className="text-[10px] text-[#D97706]">-{formatMoneyMinor(r.discountMinor)}</div>
                        )}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="flex flex-wrap items-center gap-1">{paymentMethodBadge(r.paymentMethodDisplay)}</div>
                        <div className="text-[10px] text-[var(--text-secondary)] mt-0.5">{r.bankLabel}</div>
                        {r.accountHolderName && (
                          <div className="text-[10px] text-[var(--text-muted)]">{r.accountHolderName}</div>
                        )}
                        {r.referenceNo && (
                          <div className="text-[10px] font-mono text-[var(--text-muted)]" dir="ltr">
                            Ref: {r.referenceNo}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[11px]">{r.employee}</td>
                      <td className="py-2.5 px-3 whitespace-nowrap text-[11px]">
                        {r.status === 'completed'
                          ? isAr ? 'مكتملة' : 'Completed'
                          : r.status === 'partially_returned'
                            ? isAr ? 'مرتجع جزئي' : 'Part. Return'
                            : r.status === 'returned'
                              ? isAr ? 'مرتجع' : 'Returned'
                              : isAr ? 'ملغاة' : 'Cancelled'}
                      </td>
                      <td className="py-2.5 px-3 text-end no-print">
                        <button
                          type="button"
                          onClick={() => setSelectedSale(r)}
                          className="h-7 px-2 rounded border border-[var(--border-hairline)] hover:bg-[var(--surface)] inline-flex items-center gap-1 text-[11px] cursor-pointer"
                        >
                          <Eye className="w-3 h-3" />
                          {isAr ? 'عرض' : 'Open'}
                        </button>
                      </td>
                    </tr>
                  ))}
                  {sortedSalesRows.length === 0 && (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-[var(--text-muted)]">
                        {isAr ? 'لا توجد فواتير مبيعات مطابقة للفترة والفلاتر المحددة.' : 'No sales transactions match the selected period and filters.'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* PURCHASES AUDIT & DETAILED PURCHASES */}
      {activeReportView === 'purchases' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="surface-panel rounded-lg p-4">
              <div className="text-[11px] text-[var(--text-muted)]">{isAr ? 'عدد بنود المشتريات' : 'Purchase Lines'}</div>
              <div className="mt-1 text-lg font-bold font-mono tabular-nums" dir="ltr">{purchasesReport.txCount}</div>
              <div className="text-[10px] text-[var(--text-muted)] mt-1">
                {isAr ? 'الخصم:' : 'Disc:'} {formatMoneyMinor(purchasesReport.discountMinor)}
              </div>
            </div>
            <div className="surface-panel rounded-lg p-4">
              <div className="text-[11px] text-[var(--text-muted)]">{isAr ? 'إجمالي المشتريات (SDG)' : 'Total Purchases (SDG)'}</div>
              <div className="mt-1 text-lg font-bold font-mono tabular-nums text-[var(--accent)]" dir="ltr">
                {formatMoneyMinor(purchasesReport.totalPurchaseMinor)}
              </div>
              {renderDeltaBadge(
                purchasesReport.deltaMinor,
                purchasesReport.deltaPct,
                isAr ? purchasesReport.prevBounds.labelAr : purchasesReport.prevBounds.labelEn,
              )}
            </div>
            <div className="surface-panel rounded-lg p-4">
              <div className="text-[11px] text-[var(--text-muted)]">{isAr ? 'المدفوع / المتبقي للموردين' : 'Paid / Outstanding AP'}</div>
              <div className="mt-1 text-xs font-bold font-mono tabular-nums text-[#16A34A]" dir="ltr">
                {isAr ? 'مدفوع:' : 'Paid:'} {formatMoneyMinor(purchasesReport.paidMinor)}
              </div>
              <div className="text-xs font-bold font-mono tabular-nums text-[#DC2626] mt-0.5" dir="ltr">
                {isAr ? 'متبقي:' : 'Due:'} {formatMoneyMinor(purchasesReport.outstandingMinor)}
              </div>
            </div>
            <div className="surface-panel rounded-lg p-4">
              <div className="text-[11px] text-[var(--text-muted)]">{isAr ? 'كاش / بنكي / مرتجع' : 'Cash / Bank / Returns'}</div>
              <div className="mt-1 space-y-0.5 text-[11px] font-mono tabular-nums" dir="ltr">
                <div className="text-[#16A34A]">{isAr ? 'كاش:' : 'Cash:'} {formatMoneyMinor(purchasesReport.cashMinor)}</div>
                <div className="text-[#0284C7]">{isAr ? 'بنوك:' : 'Bank:'} {formatMoneyMinor(purchasesReport.bankMinor)}</div>
                <div className="text-[#D97706]">{isAr ? 'مرتجع:' : 'Ret:'} {formatMoneyMinor(purchasesReport.returnsMinor)}</div>
              </div>
            </div>
          </div>

          {purchasesReport.discrepancies.length > 0 && (
            <div className="rounded-lg border border-[#DC2626]/40 bg-[#DC2626]/5 p-4 space-y-1.5 text-xs">
              <div className="flex items-center gap-2 font-bold text-[#DC2626]">
                <AlertTriangle className="w-4 h-4" />
                {isAr
                  ? `تم رصد ${purchasesReport.discrepancies.length} عدم مطابقة في قيود المشتريات`
                  : `${purchasesReport.discrepancies.length} purchase journal discrepancy(ies) found`}
              </div>
              {purchasesReport.discrepancies.slice(0, 5).map((d) => (
                <div key={d.id} className="text-[11px]">
                  <strong className="font-mono" dir="ltr">{d.docNo}</strong> — {isAr ? d.reasonAr : d.reasonEn}
                </div>
              ))}
            </div>
          )}

          {purchasesReport.supplierBreakdown.length > 0 && (
            <div className="surface-panel rounded-lg p-4 space-y-2.5">
              <h3 className="text-xs font-bold flex items-center gap-1.5">
                <Building2 className="w-3.5 h-3.5 text-[var(--accent)]" />
                {isAr ? 'ملخص المشتريات حسب المورد' : 'Purchases Summary by Supplier'}
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {purchasesReport.supplierBreakdown.map((sb) => (
                  <div key={sb.supplierId} className="rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] p-3 text-xs space-y-1">
                    <div className="font-semibold">{sb.supplierName}</div>
                    <div className="flex justify-between text-[11px] font-mono tabular-nums" dir="ltr">
                      <span>{sb.txCount} lines</span>
                      <span className="font-bold">{formatMoneyMinor(sb.totalMinor)}</span>
                    </div>
                    <div className="flex justify-between text-[10px] font-mono text-[var(--text-muted)]" dir="ltr">
                      <span className="text-[#16A34A]">Paid: {formatMoneyMinor(sb.paidMinor)}</span>
                      <span className="text-[#DC2626]">Due: {formatMoneyMinor(sb.remainingMinor)}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="surface-panel rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-xs font-semibold">
              {isAr ? `سجل فواتير المشتريات (${sortedPurchaseRows.length})` : `Purchase Records (${sortedPurchaseRows.length})`}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-b border-[var(--border-hairline)] text-[var(--text-muted)] bg-[var(--surface-subtle)]/50">
                    <th className="py-2.5 px-3 text-start">
                      <button type="button" onClick={() => toggleSort('docNo')} className="inline-flex items-center gap-1 font-medium cursor-pointer">
                        {isAr ? 'الفاتورة' : 'Invoice'} <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="py-2.5 px-3 text-start">
                      <button type="button" onClick={() => toggleSort('supplier')} className="inline-flex items-center gap-1 font-medium cursor-pointer">
                        {isAr ? 'المورد' : 'Supplier'} <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="py-2.5 px-3 text-start font-medium">{isAr ? 'الدواء / الكمية' : 'Product / Qty'}</th>
                    <th className="py-2.5 px-3 text-end">
                      <button type="button" onClick={() => toggleSort('amount')} className="inline-flex items-center gap-1 font-medium cursor-pointer">
                        {isAr ? 'الإجمالي' : 'Final SDG'} <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="py-2.5 px-3 text-start">
                      <button type="button" onClick={() => toggleSort('method')} className="inline-flex items-center gap-1 font-medium cursor-pointer">
                        {isAr ? 'الدفع / البنك' : 'Method / Bank'} <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="py-2.5 px-3 text-start font-medium">{isAr ? 'الحالة' : 'Status'}</th>
                    <th className="py-2.5 px-3 text-end font-medium no-print">{isAr ? 'تفاصيل' : 'View'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-hairline)]">
                  {sortedPurchaseRows.map((r) => (
                    <tr key={r.purchaseId} className="hover:bg-[var(--surface-subtle)]/60">
                      <td className="py-2.5 px-3 font-mono whitespace-nowrap" dir="ltr">
                        <div className="font-semibold">{r.invoiceNo}</div>
                        <div className="text-[10px] text-[var(--text-muted)]">{r.dateKey}</div>
                      </td>
                      <td className="py-2.5 px-3 font-medium">{r.supplierName}</td>
                      <td className="py-2.5 px-3">
                        <div className="font-medium">{r.productName}</div>
                        <div className="text-[10px] font-mono text-[var(--text-muted)]" dir="ltr">
                          {r.qty} × {formatMoneyMinor(r.unitCostMinor)} {r.productCode ? `· ${r.productCode}` : ''}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-end font-mono tabular-nums whitespace-nowrap" dir="ltr">
                        <div className="font-bold">{formatMoneyMinor(r.finalMinor)}</div>
                        {r.remainingMinor > 0 && (
                          <div className="text-[10px] text-[#DC2626]">
                            {isAr ? 'متبقي:' : 'Due:'} {formatMoneyMinor(r.remainingMinor)}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3">
                        <div>{paymentMethodBadge(r.paymentMethod)}</div>
                        <div className="text-[10px] text-[var(--text-secondary)] mt-0.5">{r.bankLabel}</div>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap text-[11px]">
                        {r.paymentStatus === 'paid'
                          ? isAr ? 'مدفوعة' : 'Paid'
                          : r.paymentStatus === 'partial'
                            ? isAr ? 'جزئية' : 'Partial'
                            : r.paymentStatus === 'returned'
                              ? isAr ? 'مرتجع' : 'Returned'
                              : isAr ? 'آجل' : 'Credit'}
                      </td>
                      <td className="py-2.5 px-3 text-end no-print">
                        <button
                          type="button"
                          onClick={() => setSelectedPurchase(r)}
                          className="h-7 px-2 rounded border border-[var(--border-hairline)] hover:bg-[var(--surface)] inline-flex items-center gap-1 text-[11px] cursor-pointer"
                        >
                          <Eye className="w-3 h-3" />
                          {isAr ? 'عرض' : 'Open'}
                        </button>
                      </td>
                    </tr>
                  ))}
                  {sortedPurchaseRows.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-[var(--text-muted)]">
                        {isAr ? 'لا توجد مشتريات مطابقة للفترة والفلاتر المحددة.' : 'No purchase transactions match the selected filters.'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* INDIVIDUAL BANK / PAYMENT APP TRANSFERS */}
      {activeReportView === 'transfers' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="surface-panel rounded-lg p-4">
              <div className="text-[11px] text-[var(--text-muted)]">{isAr ? 'إجمالي الوارد البنكي' : 'Total Bank Inflows'}</div>
              <div className="mt-1 text-lg font-bold font-mono tabular-nums text-[#16A34A]" dir="ltr">
                +{formatMoneyMinor(transferInMinor)}
              </div>
            </div>
            <div className="surface-panel rounded-lg p-4">
              <div className="text-[11px] text-[var(--text-muted)]">{isAr ? 'إجمالي الصادر البنكي' : 'Total Bank Outflows'}</div>
              <div className="mt-1 text-lg font-bold font-mono tabular-nums text-[#DC2626]" dir="ltr">
                -{formatMoneyMinor(transferOutMinor)}
              </div>
            </div>
            <div className="surface-panel rounded-lg p-4">
              <div className="text-[11px] text-[var(--text-muted)]">{isAr ? 'صافي حركة التحويلات' : 'Net Transfers Flow'}</div>
              <div className="mt-1 text-lg font-bold font-mono tabular-nums text-[var(--accent)]" dir="ltr">
                {formatMoneyMinor(transferNetMinor)}
              </div>
            </div>
          </div>

          <div className="surface-panel rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-xs font-semibold flex items-center gap-2">
              <Landmark className="w-3.5 h-3.5 text-[var(--accent)]" />
              {isAr
                ? `جميع التحويلات البنكية وتطبيقات الدفع منفصلة (${transfers.length})`
                : `Individual Bank & Payment App Transfers (${transfers.length})`}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-b border-[var(--border-hairline)] text-[var(--text-muted)] bg-[var(--surface-subtle)]/50">
                    <th className="py-2.5 px-3 text-start font-medium">{isAr ? 'المستند / الاتجاه' : 'Document / Flow'}</th>
                    <th className="py-2.5 px-3 text-start font-medium">{isAr ? 'البنك / تطبيق الدفع' : 'Bank / Payment App'}</th>
                    <th className="py-2.5 px-3 text-start font-medium">{isAr ? 'صاحب الحساب / رقم الحساب' : 'Holder / Account'}</th>
                    <th className="py-2.5 px-3 text-start font-medium">{isAr ? 'المرجع' : 'Ref No'}</th>
                    <th className="py-2.5 px-3 text-end font-medium">{isAr ? 'المبلغ (SDG)' : 'Amount'}</th>
                    <th className="py-2.5 px-3 text-start font-medium">{isAr ? 'الموظف / التوقيت' : 'Employee / Time'}</th>
                    <th className="py-2.5 px-3 text-end font-medium no-print">{isAr ? 'عرض' : 'View'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-hairline)]">
                  {transfers.map((t) => (
                    <tr key={t.id} className="hover:bg-[var(--surface-subtle)]/60">
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <div className="font-mono font-semibold flex items-center gap-1" dir="ltr">
                          {t.direction === 'in' ? (
                            <ArrowDownLeft className="w-3.5 h-3.5 text-[#16A34A]" />
                          ) : (
                            <ArrowUpRight className="w-3.5 h-3.5 text-[#DC2626]" />
                          )}
                          {t.docNo}
                        </div>
                        <div className="text-[10px] text-[var(--text-muted)]">{t.counterparty}</div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-semibold">{t.bankLabel}</div>
                        <div className="text-[10px] text-[var(--text-muted)]">
                          {getBankAppTypeLabel(t.paymentAppType ?? 'bank', language)}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="text-[11px]">{t.accountHolderName || '—'}</div>
                        <div className="text-[10px] font-mono text-[var(--text-muted)]" dir="ltr">
                          {t.accountNumberMasked}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[11px]" dir="ltr">{t.referenceNo || '—'}</td>
                      <td
                        className={`py-2.5 px-3 text-end font-mono font-bold tabular-nums whitespace-nowrap ${
                          t.direction === 'in' ? 'text-[#16A34A]' : 'text-[#DC2626]'
                        }`}
                        dir="ltr"
                      >
                        {t.direction === 'in' ? '+' : '-'}
                        {formatMoneyMinor(t.amountMinor)}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <div className="font-mono text-[11px]">{t.employee}</div>
                        <div className="text-[10px] font-mono text-[var(--text-muted)]" dir="ltr">
                          {formatLocalDateTime(t.timestamp, language)}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-end no-print">
                        <button
                          type="button"
                          onClick={() => setSelectedTransfer(t)}
                          className="h-7 px-2 rounded border border-[var(--border-hairline)] hover:bg-[var(--surface)] inline-flex items-center gap-1 text-[11px] cursor-pointer"
                        >
                          <Eye className="w-3 h-3" />
                        </button>
                      </td>
                    </tr>
                  ))}
                  {transfers.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-[var(--text-muted)]">
                        {isAr ? 'لا توجد تحويلات بنكية مسجلة في هذه الفترة.' : 'No bank transfers recorded in this period.'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      <PrintDocumentFooter printOnly branding={branding} language={language} />

      {/* Sale Detail Modal */}
      {selectedSale && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 no-print">
          <div className="surface-panel rounded-xl max-w-2xl w-full max-h-[85vh] overflow-y-auto p-5 space-y-4">
            <div className="flex items-start justify-between border-b border-[var(--border-hairline)] pb-3">
              <div>
                <h3 className="text-sm font-bold font-mono" dir="ltr">{selectedSale.receiptNo}</h3>
                <p className="text-[11px] text-[var(--text-muted)]">
                  {formatLocalDateTime(selectedSale.createdAt, language)} · {selectedSale.employee} · {selectedSale.customerName}
                </p>
              </div>
              <button type="button" onClick={() => setSelectedSale(null)} className="p-1 rounded hover:bg-[var(--surface-subtle)] cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <h4 className="text-xs font-bold mb-2">{isAr ? 'تفاصيل الأصناف' : 'Line Items'}</h4>
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-b border-[var(--border-hairline)] text-[var(--text-muted)]">
                    <th className="py-1.5 text-start">{isAr ? 'الصنف' : 'Product'}</th>
                    <th className="py-1.5 text-start">{isAr ? 'الكود' : 'Code'}</th>
                    <th className="py-1.5 text-end">{isAr ? 'الكمية' : 'Qty'}</th>
                    <th className="py-1.5 text-end">{isAr ? 'السعر' : 'Unit'}</th>
                    <th className="py-1.5 text-end">{isAr ? 'الإجمالي' : 'Total'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-hairline)]">
                  {selectedSale.lines.map((l, idx) => (
                    <tr key={`${l.productId}-${idx}`}>
                      <td className="py-1.5 font-medium">{l.productName}</td>
                      <td className="py-1.5 font-mono text-[11px]" dir="ltr">{l.barcode || l.sku || '—'}</td>
                      <td className="py-1.5 text-end font-mono">{l.qty}</td>
                      <td className="py-1.5 text-end font-mono" dir="ltr">{formatMoneyMinor(l.unitPriceMinor)}</td>
                      <td className="py-1.5 text-end font-mono font-semibold" dir="ltr">{formatMoneyMinor(l.lineTotalMinor)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div>
              <h4 className="text-xs font-bold mb-2">{isAr ? 'سجلات الدفع والتطبيقات البنكية' : 'Payment Entries & Bank Apps'}</h4>
              <div className="space-y-2">
                {selectedSale.paymentSplits.map((s, idx) => (
                  <div key={idx} className="rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] p-2.5 text-xs flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="font-semibold">{s.bankLabel}</div>
                      {s.accountHolderName && (
                        <div className="text-[10px] text-[var(--text-secondary)]">
                          {isAr ? 'صاحب الحساب:' : 'Holder:'} {s.accountHolderName}
                        </div>
                      )}
                      {s.paymentMethod === 'bank' && (
                        <div className="text-[10px] font-mono text-[var(--text-muted)]" dir="ltr">
                          Acct: {s.accountNumberMasked} {s.referenceNo ? `· Ref: ${s.referenceNo}` : ''}
                        </div>
                      )}
                    </div>
                    <div className="font-mono font-bold tabular-nums text-[var(--accent)]" dir="ltr">
                      {formatMoneyMinor(s.amountMinor)}
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <div className="flex justify-between items-center pt-2 border-t border-[var(--border-hairline)] text-xs">
              <span className="font-mono text-[var(--text-muted)]" dir="ltr">JE: {selectedSale.journalEntryId || '—'}</span>
              <span className="font-mono font-bold text-sm" dir="ltr">
                {isAr ? 'الصافي:' : 'Net:'} {formatMoneyMinor(selectedSale.netMinor)}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Purchase Detail Modal */}
      {selectedPurchase && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 no-print">
          <div className="surface-panel rounded-xl max-w-lg w-full p-5 space-y-3 text-xs">
            <div className="flex items-start justify-between border-b border-[var(--border-hairline)] pb-2.5">
              <div>
                <h3 className="text-sm font-bold font-mono" dir="ltr">{selectedPurchase.invoiceNo}</h3>
                <p className="text-[11px] text-[var(--text-muted)]">{selectedPurchase.supplierName} · {selectedPurchase.dateKey}</p>
              </div>
              <button type="button" onClick={() => setSelectedPurchase(null)} className="p-1 rounded hover:bg-[var(--surface-subtle)] cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div><span className="text-[var(--text-muted)]">{isAr ? 'الدواء:' : 'Product:'}</span> <strong>{selectedPurchase.productName}</strong></div>
              <div><span className="text-[var(--text-muted)]">{isAr ? 'الكود:' : 'Code:'}</span> <span className="font-mono" dir="ltr">{selectedPurchase.productCode || '—'}</span></div>
              <div><span className="text-[var(--text-muted)]">{isAr ? 'الكمية:' : 'Qty:'}</span> <span className="font-mono">{selectedPurchase.qty}</span></div>
              <div><span className="text-[var(--text-muted)]">{isAr ? 'سعر الوحدة:' : 'Unit Cost:'}</span> <span className="font-mono" dir="ltr">{formatMoneyMinor(selectedPurchase.unitCostMinor)}</span></div>
              <div><span className="text-[var(--text-muted)]">{isAr ? 'الإجمالي:' : 'Final:'}</span> <strong className="font-mono" dir="ltr">{formatMoneyMinor(selectedPurchase.finalMinor)}</strong></div>
              <div><span className="text-[var(--text-muted)]">{isAr ? 'المدفوع / المتبقي:' : 'Paid / Due:'}</span> <span className="font-mono" dir="ltr">{formatMoneyMinor(selectedPurchase.paidMinor)} / {formatMoneyMinor(selectedPurchase.remainingMinor)}</span></div>
              <div><span className="text-[var(--text-muted)]">{isAr ? 'البنك / التطبيق:' : 'Bank / App:'}</span> <strong>{selectedPurchase.bankLabel}</strong></div>
              <div><span className="text-[var(--text-muted)]">{isAr ? 'الموظف:' : 'Employee:'}</span> <span className="font-mono">{selectedPurchase.employee}</span></div>
            </div>
            <div className="pt-2 border-t border-[var(--border-hairline)] flex justify-between font-mono text-[10px] text-[var(--text-muted)]" dir="ltr">
              <span>Ref: {selectedPurchase.referenceNo || selectedPurchase.supplierInvoiceNo || '—'}</span>
              <span>JE: {selectedPurchase.journalEntryId || '—'}</span>
            </div>
          </div>
        </div>
      )}

      {/* Bank Transfer Detail Modal */}
      {selectedTransfer && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 no-print">
          <div className="surface-panel rounded-xl max-w-md w-full p-5 space-y-3 text-xs">
            <div className="flex items-start justify-between border-b border-[var(--border-hairline)] pb-2.5">
              <div>
                <h3 className="text-sm font-bold font-mono" dir="ltr">{selectedTransfer.docNo}</h3>
                <p className="text-[11px] text-[var(--text-muted)]">{selectedTransfer.bankLabel}</p>
              </div>
              <button type="button" onClick={() => setSelectedTransfer(null)} className="p-1 rounded hover:bg-[var(--surface-subtle)] cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-1.5">
              <div><span className="text-[var(--text-muted)]">{isAr ? 'صاحب الحساب:' : 'Account Holder:'}</span> <strong>{selectedTransfer.accountHolderName || '—'}</strong></div>
              <div><span className="text-[var(--text-muted)]">{isAr ? 'رقم الحساب:' : 'Account No:'}</span> <span className="font-mono" dir="ltr">{selectedTransfer.accountNumberMasked}</span></div>
              <div><span className="text-[var(--text-muted)]">{isAr ? 'رقم المرجع:' : 'Reference:'}</span> <span className="font-mono" dir="ltr">{selectedTransfer.referenceNo || '—'}</span></div>
              <div><span className="text-[var(--text-muted)]">{isAr ? 'الطرف المقابل:' : 'Counterparty:'}</span> {selectedTransfer.counterparty}</div>
              <div><span className="text-[var(--text-muted)]">{isAr ? 'الموظف:' : 'Employee:'}</span> <span className="font-mono">{selectedTransfer.employee}</span></div>
              <div><span className="text-[var(--text-muted)]">{isAr ? 'التوقيت:' : 'Timestamp:'}</span> <span className="font-mono" dir="ltr">{formatLocalDateTime(selectedTransfer.timestamp, language)}</span></div>
            </div>
            <div className="pt-2 border-t border-[var(--border-hairline)] flex justify-between items-center">
              <span className="text-[var(--text-muted)]">{selectedTransfer.direction === 'in' ? (isAr ? 'وارد' : 'Inflow') : (isAr ? 'صادر' : 'Outflow')}</span>
              <span className={`font-mono font-bold text-base ${selectedTransfer.direction === 'in' ? 'text-[#16A34A]' : 'text-[#DC2626]'}`} dir="ltr">
                {formatMoneyMinor(selectedTransfer.amountMinor)}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Unused icon import safeguard */}
      <span className="hidden"><Calendar className="w-0 h-0" /><Download className="w-0 h-0" /><Filter className="w-0 h-0" /></span>
    </section>
  );
}
