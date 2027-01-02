import { useEffect, useState } from 'react';
import { Activity, AlertTriangle, Barcode, Download, Eye, EyeOff, FileCheck2, GitBranch, HardDrive, KeyRound, Keyboard, Lock, Palette, Printer, RefreshCw, ShieldCheck, Trash2, Type, Upload, Users, X } from 'lucide-react';
import { BrandLogo } from '../BrandLogo';
import { AuditLogPanel } from './AuditLogPanel';
import { BarcodeScannerSettings } from './BarcodeScannerSettings';
import { CloudUpdatesCard } from './CloudUpdatesCard';
import { FontSizeSettingsCard } from './FontSizeSettingsCard';
import { LicensingSettingsCard } from './LicensingSettingsCard';
import { MedicalContractsSettingsPanel } from './MedicalContractsSettingsPanel';
import { PrinterSettings } from './PrinterSettings';
import { PrintDocumentFooter, PrintDocumentHeader } from './PrintDocumentFrame';
import { UserManagementPanel } from './UserManagementPanel';
import { StoredAdminAccount, verifyAdminPasswordForSensitiveAction } from '../../store/adminAuthStore';
import { DEFAULT_BRANDING, PharmacyBranding, resolveBrandName, SYSTEM_BRAND } from '../../store/brandingStore';
import { FontScalePreference, formatFontScalePercent } from '../../store/fontScaleStore';
import { loadHardwareSettings } from '../../store/hardwareStore';
import { APP_VERSION } from '../../store/updaterStore';
import { HardwareSettings } from '../../types/hardware';
import {
  formatMoneyMinor,
  generateCsvDownload,
  isNativeTauriRuntime,
  nativeAuthWipeAllData,
  nativeDbBackupSnapshot,
  nativeDbHealthCheck,
  nativeListPrinters,
} from '../../bridge/desktopBridge';
import {
  computeAccountBalanceMinor,
  isMultiBranchEnabled,
  restoreErpStateFromJson,
  runOutboxSync,
  runSystemIntegrityAudit,
  setMultiBranchMode,
  SystemIntegrityReport,
  wipeAllOperationalDataClean,
} from '../../store/erpStore';
import { PeriodAuditReportsPanel } from './PeriodAuditReportsPanel';
import { formatBankAppLabel, maskAccountNumber } from '../../store/auditReportsHelper';
import { canAccessAuditLog } from '../../store/permissions';
import { getPaymentMethodLabel } from '../../store/paymentsHelper';
import { ErpState, Language, PermissionId, Theme } from '../../types/erp';
import { LicenseStatusDto } from '../../types/licensing';

interface ReportsProps {
  state: ErpState;
  language: Language;
  orgId: string;
  branchId?: string;
  actor?: string;
  permissions?: Set<PermissionId>;
  isSystemAdmin?: boolean;
  branding?: PharmacyBranding;
  onUpdateState?: (next: ErpState) => void;
}

type ReportTab =
  | 'trial_balance'
  | 'income_statement'
  | 'balance_sheet'
  | 'inventory_valuation'
  | 'analytics'
  | 'sales_audit'
  | 'purchases_audit'
  | 'detailed_reports';

export function ReportsView({
  state,
  language,
  orgId,
  branchId,
  actor,
  permissions,
  isSystemAdmin = false,
  branding,
  onUpdateState,
}: ReportsProps) {
  const isAr = language === 'ar';
  const permArray = permissions ? Array.from(permissions) : [];
  const canAuditPeriod = isSystemAdmin || (permissions ? permissions.has('reports.audit_period') : false);
  const canViewDetailed =
    canAuditPeriod || (permissions ? permissions.has('reports.view_employee_tx') : false);
  const canViewFullAccount =
    isSystemAdmin ||
    (permissions
      ? permissions.has('banks.edit') ||
        permissions.has('banks.delete') ||
        permissions.has('accounting.view_statements')
      : false);
  const [activeTab, setActiveTab] = useState<ReportTab>('trial_balance');
  const accounts = state.accounts.filter((a) => a.orgId === orgId);

  // 1. Trial Balance
  const trialRows = accounts.map((acc) => {
    const bal = computeAccountBalanceMinor(state, acc.id);
    return { acc, debitMinor: bal.debitMinor, creditMinor: bal.creditMinor };
  });
  const sumDebit = trialRows.reduce((s, r) => s + r.debitMinor, 0);
  const sumCredit = trialRows.reduce((s, r) => s + r.creditMinor, 0);
  const balanced = sumDebit === sumCredit;

  // 2. Income Statement (P&L)
  const revenueAccounts = accounts.filter((a) => a.type === 'revenue');
  const cogsAccounts = accounts.filter((a) => a.code === '5010');
  const opexAccounts = accounts.filter((a) => a.type === 'expense' && a.code !== '5010');

  const sumNet = (list: typeof accounts) =>
    list.reduce((sum, acc) => sum + computeAccountBalanceMinor(state, acc.id).netMinor, 0);

  const revenueMinor = sumNet(revenueAccounts);
  const cogsMinor = sumNet(cogsAccounts);
  const grossProfitMinor = revenueMinor - cogsMinor;
  const opexMinor = sumNet(opexAccounts);
  const netProfitMinor = grossProfitMinor - opexMinor;
  const grossMarginPct = revenueMinor > 0 ? ((grossProfitMinor / revenueMinor) * 100).toFixed(1) : '0.0';
  const netMarginPct = revenueMinor > 0 ? ((netProfitMinor / revenueMinor) * 100).toFixed(1) : '0.0';

  const pnlRows = [
    {
      section: isAr ? 'الإيرادات (4010)' : 'Sales Revenue (4010)',
      amountMinor: revenueMinor,
      strong: false,
    },
    {
      section: isAr ? 'تكلفة البضاعة المباعة (5010)' : 'Cost of Goods Sold (5010)',
      amountMinor: -cogsMinor,
      strong: false,
    },
    {
      section: isAr ? `مجمل الربح (هامش ${grossMarginPct}%)` : `Gross Profit (${grossMarginPct}% margin)`,
      amountMinor: grossProfitMinor,
      strong: true,
    },
    {
      section: isAr ? 'المصروفات التشغيلية وفروقات الصندوق (5100+)' : 'Operating Expenses & Cash Variance (5100+)',
      amountMinor: -opexMinor,
      strong: false,
    },
    {
      section: isAr ? `صافي الربح (هامش ${netMarginPct}%)` : `Net Profit (${netMarginPct}% margin)`,
      amountMinor: netProfitMinor,
      strong: true,
    },
  ];

  // 3. Inventory Valuation & Near-Expiry Risk
  const todayMs = new Date().setHours(0, 0, 0, 0);
  const productMap = new Map(state.products.filter((p) => p.orgId === orgId).map((p) => [p.id, p]));
  const branchMap = new Map(state.branches.filter((b) => b.orgId === orgId).map((b) => [b.id, b]));
  const valRows = state.batches
    .filter((b) => b.orgId === orgId && b.qty > 0)
    .map((b) => {
      const prod = productMap.get(b.productId);
      const branch = branchMap.get(b.branchId);
      const expiryMs = new Date(`${b.expiryDate}T00:00:00`).getTime();
      const daysLeft = Number.isFinite(expiryMs) ? Math.ceil((expiryMs - todayMs) / 86_400_000) : 9999;
      const costValueMinor = b.qty * b.unitCostMinor;
      const retailPriceMinor = prod?.salePriceMinor ?? b.unitCostMinor;
      const retailValueMinor = b.qty * retailPriceMinor;
      const risk: 'expired' | 'near_expiry' | 'healthy' =
        daysLeft < 0 ? 'expired' : daysLeft <= 90 ? 'near_expiry' : 'healthy';
      return {
        batch: b,
        productName: prod ? (isAr ? prod.tradeNameAr : prod.tradeNameEn) : b.productId,
        branchCode: branch?.code ?? b.branchId,
        daysLeft,
        costValueMinor,
        retailValueMinor,
        risk,
      };
    })
    .sort((a, b) => a.daysLeft - b.daysLeft);

  const totalUnits = valRows.reduce((s, r) => s + r.batch.qty, 0);
  const totalCostMinor = valRows.reduce((s, r) => s + r.costValueMinor, 0);
  const totalRetailMinor = valRows.reduce((s, r) => s + r.retailValueMinor, 0);
  const expiringRows = valRows.filter((r) => r.risk === 'expired' || r.risk === 'near_expiry');
  const expiringCostMinor = expiringRows.reduce((s, r) => s + r.costValueMinor, 0);

  // 4. Balance Sheet (Assets = Liabilities + Equity + Net Profit)
  const assetAccounts = accounts.filter((a) => a.type === 'asset');
  const liabilityAccounts = accounts.filter((a) => a.type === 'liability');
  const equityAccounts = accounts.filter((a) => a.type === 'equity');
  const totalAssetsMinor = sumNet(assetAccounts);
  const totalLiabilitiesMinor = sumNet(liabilityAccounts);
  const totalBaseEquityMinor = sumNet(equityAccounts);
  const totalEquityWithProfitMinor = totalBaseEquityMinor + netProfitMinor;
  const bsBalanced = totalAssetsMinor === totalLiabilitiesMinor + totalEquityWithProfitMinor;

  // 5. Sales & Branch Analytics
  const orgSales = state.sales.filter((s) => s.orgId === orgId);
  const orgBranches = state.branches.filter((b) => b.orgId === orgId);
  const branchSalesTotals = orgBranches.map((br) => {
    const list = orgSales.filter((s) => s.branchId === br.id);
    return {
      branch: br,
      count: list.length,
      totalMinor: list.reduce((s, inv) => s + inv.totalMinor, 0),
    };
  });
  const maxBranchSales = Math.max(1, ...branchSalesTotals.map((x) => x.totalMinor));
  const totalSalesAllMinor = orgSales.reduce((s, inv) => s + inv.totalMinor, 0);
  const methodAgg: Record<'cash' | 'bank' | 'credit', { count: number; totalMinor: number }> = {
    cash: { count: 0, totalMinor: 0 },
    bank: { count: 0, totalMinor: 0 },
    credit: { count: 0, totalMinor: 0 },
  };
  const bankAggMap = new Map<string, { bankName: string; holderName?: string; acctMasked: string; count: number; totalMinor: number }>();
  for (const inv of orgSales) {
    const activeEntries = (inv.payments ?? []).filter((p) => p.status !== 'reversed');
    if (activeEntries.length > 0) {
      const seenMethods = new Set<'cash' | 'bank' | 'credit'>();
      for (const p of activeEntries) {
        methodAgg[p.paymentMethod].totalMinor += p.amountMinor;
        if (!seenMethods.has(p.paymentMethod)) {
          methodAgg[p.paymentMethod].count += 1;
          seenMethods.add(p.paymentMethod);
        }
        if (p.paymentMethod === 'bank') {
          const key = p.bankId ?? 'unspecified';
          const bankObj = p.bankId ? state.banks.find((b) => b.id === p.bankId) : undefined;
          const bankName = formatBankAppLabel(bankObj, p.bankNameSnapshot, language);
          const prev = bankAggMap.get(key) ?? {
            bankName,
            holderName: bankObj?.accountHolderName,
            acctMasked: maskAccountNumber(bankObj?.accountNumber, canViewFullAccount),
            count: 0,
            totalMinor: 0,
          };
          prev.count += 1;
          prev.totalMinor += p.amountMinor;
          bankAggMap.set(key, prev);
        }
      }
    } else {
      const amt = inv.contractSnapshot ? inv.contractSnapshot.patientContributionMinor : inv.totalMinor;
      methodAgg[inv.paymentMethod].count += 1;
      methodAgg[inv.paymentMethod].totalMinor += amt;
      if (inv.paymentMethod === 'bank' && inv.bankId) {
        const bankObj = state.banks.find((b) => b.id === inv.bankId);
        const bankName = formatBankAppLabel(bankObj, null, language);
        const prev = bankAggMap.get(inv.bankId) ?? {
          bankName,
          holderName: bankObj?.accountHolderName,
          acctMasked: maskAccountNumber(bankObj?.accountNumber, canViewFullAccount),
          count: 0,
          totalMinor: 0,
        };
        prev.count += 1;
        prev.totalMinor += amt;
        bankAggMap.set(inv.bankId, prev);
      }
    }
  }
  const paymentBreakdown = (['cash', 'bank', 'credit'] as const).map((method) => ({
    method,
    count: methodAgg[method].count,
    totalMinor: methodAgg[method].totalMinor,
  }));
  const bankBreakdown = Array.from(bankAggMap.values()).sort((a, b) => b.totalMinor - a.totalMinor);
  const paymentTotalsAllMinor = paymentBreakdown.reduce((s, p) => s + p.totalMinor, 0) || totalSalesAllMinor;
  const topProductsMap = new Map<string, { name: string; qty: number; revenueMinor: number }>();
  for (const inv of orgSales) {
    for (const line of inv.lines) {
      const prev = topProductsMap.get(line.productId) ?? { name: line.productName, qty: 0, revenueMinor: 0 };
      prev.qty += line.qty;
      prev.revenueMinor += line.lineTotalMinor;
      topProductsMap.set(line.productId, prev);
    }
  }
  const topProducts = Array.from(topProductsMap.values()).sort((a, b) => b.revenueMinor - a.revenueMinor).slice(0, 8);

  const tabs: { id: ReportTab; label: string }[] = [
    ...(canAuditPeriod
      ? [
          { id: 'sales_audit' as const, label: isAr ? 'تدقيق المبيعات' : 'Sales Audit' },
          { id: 'purchases_audit' as const, label: isAr ? 'تدقيق المشتريات' : 'Purchases Audit' },
        ]
      : []),
    ...(canViewDetailed
      ? [{ id: 'detailed_reports' as const, label: isAr ? 'التقارير التفصيلية والتحويلات' : 'Detailed & Transfers' }]
      : []),
    { id: 'trial_balance', label: isAr ? 'ميزان المراجعة' : 'Trial Balance' },
    { id: 'income_statement', label: isAr ? 'قائمة الدخل (P&L)' : 'Income Statement (P&L)' },
    { id: 'balance_sheet', label: isAr ? 'الميزانية العمومية' : 'Balance Sheet' },
    { id: 'inventory_valuation', label: isAr ? 'تقييم المخزون والانتهاء' : 'Inventory Valuation' },
    { id: 'analytics', label: isAr ? 'تحليل المبيعات والفروع' : 'Sales Analytics' },
  ];

  return (
    <div className="space-y-4">
      <PrintDocumentHeader
        printOnly
        branding={branding}
        org={state.organizations.find((o) => o.id === orgId)}
        language={language}
        documentTitle={tabs.find((t) => t.id === activeTab)?.label ?? (isAr ? 'تقرير صيدلاني' : 'Pharmacy Report')}
      />
      <div className="no-print flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] pb-2">
        <div className="flex flex-wrap items-center gap-1">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`h-8 px-3 rounded text-xs font-medium cursor-pointer transition-colors ${
                activeTab === tab.id
                  ? 'bg-[var(--accent)] text-white dark:text-[#0B1117] font-semibold'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => window.print()}
          className="h-8 px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface)] text-xs font-medium flex items-center gap-1.5 cursor-pointer"
        >
          <Printer className="w-3.5 h-3.5" />
          {isAr ? 'طباعة التقرير' : 'Print'}
        </button>
      </div>

      {(activeTab === 'sales_audit' || activeTab === 'purchases_audit' || activeTab === 'detailed_reports') && (
        <PeriodAuditReportsPanel
          mode={activeTab}
          state={state}
          language={language}
          orgId={orgId}
          branchId={branchId}
          actor={actor}
          permissions={permArray}
          isSystemAdmin={isSystemAdmin}
          branding={branding}
          onUpdateState={onUpdateState}
        />
      )}

      {activeTab === 'trial_balance' && (
        <section className="surface-panel rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold">{isAr ? 'ميزان المراجعة (Trial Balance)' : 'Trial Balance'}</h2>
              <div className={`text-xs font-medium ${balanced ? 'text-[#16A34A]' : 'text-[#DC2626]'}`}>
                {balanced
                  ? isAr ? 'متوازن · إجمالي المدين يساوي إجمالي الدائن' : 'Balanced · Debits equal Credits'
                  : isAr ? 'غير متوازن' : 'Out of balance'}
              </div>
            </div>
            <button
              type="button"
              onClick={() =>
                generateCsvDownload(
                  'trial_balance.csv',
                  ['Account Code', 'Arabic Name', 'English Name', 'Debit SDG', 'Credit SDG'],
                  trialRows.map((r) => [
                    r.acc.code,
                    r.acc.nameAr,
                    r.acc.nameEn,
                    (r.debitMinor / 100).toFixed(2),
                    (r.creditMinor / 100).toFixed(2),
                  ])
                )
              }
              className="h-8 px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface)] text-xs font-medium flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              {isAr ? 'تصدير CSV' : 'Export CSV'}
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-[var(--border-hairline)] text-[var(--text-muted)]">
                  <th className="py-2.5 px-4 text-start font-medium">{isAr ? 'الحساب' : 'Account'}</th>
                  <th className="py-2.5 px-4 text-end font-medium">{isAr ? 'مدين (Debit)' : 'Debit'}</th>
                  <th className="py-2.5 px-4 text-end font-medium">{isAr ? 'دائن (Credit)' : 'Credit'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)]">
                {trialRows.map((r) => (
                  <tr key={r.acc.id}>
                    <td className="py-2.5 px-4 font-medium">
                      <span className="font-mono text-[var(--text-muted)] me-2" dir="ltr">{r.acc.code}</span>
                      {isAr ? r.acc.nameAr : r.acc.nameEn}
                    </td>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-end" dir="ltr">{formatMoneyMinor(r.debitMinor)}</td>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-end" dir="ltr">{formatMoneyMinor(r.creditMinor)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-[var(--border-strong)] bg-[var(--surface-subtle)] font-bold">
                  <td className="py-2.5 px-4">{isAr ? 'الإجمالي' : 'Totals'}</td>
                  <td className="py-2.5 px-4 font-mono tabular-nums text-end" dir="ltr">{formatMoneyMinor(sumDebit)}</td>
                  <td className="py-2.5 px-4 font-mono tabular-nums text-end" dir="ltr">{formatMoneyMinor(sumCredit)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>
      )}

      {activeTab === 'income_statement' && (
        <section className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="surface-panel rounded-lg p-4">
              <div className="text-[11px] text-[var(--text-muted)]">{isAr ? 'إجمالي الإيرادات' : 'Revenue'}</div>
              <div className="mt-1 text-base font-bold font-mono tabular-nums" dir="ltr">{formatMoneyMinor(revenueMinor)}</div>
            </div>
            <div className="surface-panel rounded-lg p-4">
              <div className="text-[11px] text-[var(--text-muted)]">{isAr ? 'تكلفة البضاعة المباعة' : 'COGS'}</div>
              <div className="mt-1 text-base font-bold font-mono tabular-nums" dir="ltr">{formatMoneyMinor(cogsMinor)}</div>
            </div>
            <div className="surface-panel rounded-lg p-4">
              <div className="text-[11px] text-[var(--text-muted)]">{isAr ? `مجمل الربح (${grossMarginPct}%)` : `Gross Profit (${grossMarginPct}%)`}</div>
              <div className="mt-1 text-base font-bold font-mono tabular-nums text-[var(--accent)]" dir="ltr">{formatMoneyMinor(grossProfitMinor)}</div>
            </div>
            <div className="surface-panel rounded-lg p-4">
              <div className="text-[11px] text-[var(--text-muted)]">{isAr ? `صافي الربح (${netMarginPct}%)` : `Net Profit (${netMarginPct}%)`}</div>
              <div className={`mt-1 text-base font-bold font-mono tabular-nums ${netProfitMinor >= 0 ? 'text-[#16A34A]' : 'text-[#DC2626]'}`} dir="ltr">
                {formatMoneyMinor(netProfitMinor)}
              </div>
            </div>
          </div>

          <div className="surface-panel rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold">{isAr ? 'قائمة الدخل والأرباح والخسائر (P&L)' : 'Income Statement (Profit & Loss)'}</h2>
                <div className="text-xs text-[var(--text-muted)]">
                  {isAr ? 'محسوبة مباشرة من قيود اليومية المرحّلة بعملة SDG.' : 'Derived live from posted double-entry journals in SDG.'}
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  generateCsvDownload(
                    'income_statement.csv',
                    ['Line Item', 'Amount SDG'],
                    pnlRows.map((r) => [r.section, (r.amountMinor / 100).toFixed(2)])
                  )
                }
                className="h-8 px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface)] text-xs font-medium flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                {isAr ? 'تصدير CSV' : 'Export CSV'}
              </button>
            </div>
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-[var(--border-hairline)] text-[var(--text-muted)]">
                  <th className="py-2.5 px-4 text-start font-medium">{isAr ? 'البند' : 'Line Item'}</th>
                  <th className="py-2.5 px-4 text-end font-medium">{isAr ? 'المبلغ (SDG)' : 'Amount (SDG)'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)]">
                {pnlRows.map((r) => (
                  <tr key={r.section} className={r.strong ? 'bg-[var(--surface-subtle)] font-bold' : ''}>
                    <td className="py-2.5 px-4">{r.section}</td>
                    <td
                      className={`py-2.5 px-4 font-mono tabular-nums text-end ${
                        r.strong
                          ? r.amountMinor >= 0
                            ? 'text-[#16A34A]'
                            : 'text-[#DC2626]'
                          : ''
                      }`}
                      dir="ltr"
                    >
                      {formatMoneyMinor(r.amountMinor)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {activeTab === 'inventory_valuation' && (
        <section className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="surface-panel rounded-lg p-4">
              <div className="text-[11px] text-[var(--text-muted)]">{isAr ? 'إجمالي الوحدات المتاحة' : 'Units in Stock'}</div>
              <div className="mt-1 text-base font-bold font-mono tabular-nums" dir="ltr">{totalUnits.toLocaleString()}</div>
            </div>
            <div className="surface-panel rounded-lg p-4">
              <div className="text-[11px] text-[var(--text-muted)]">{isAr ? 'قيمة التكلفة (SDG)' : 'Total Cost Value'}</div>
              <div className="mt-1 text-base font-bold font-mono tabular-nums" dir="ltr">{formatMoneyMinor(totalCostMinor)}</div>
            </div>
            <div className="surface-panel rounded-lg p-4">
              <div className="text-[11px] text-[var(--text-muted)]">{isAr ? 'القيمة البيعية المتوقعة' : 'Expected Retail Value'}</div>
              <div className="mt-1 text-base font-bold font-mono tabular-nums text-[var(--accent)]" dir="ltr">{formatMoneyMinor(totalRetailMinor)}</div>
            </div>
            <div className="surface-panel rounded-lg p-4">
              <div className="text-[11px] text-[var(--text-muted)]">
                {isAr ? `تنبيه صلاحية / منتهية ≤90 يوم (${expiringRows.length})` : `Expiry Alert / Expired ≤90d (${expiringRows.length})`}
              </div>
              <div className={`mt-1 text-base font-bold font-mono tabular-nums ${expiringCostMinor > 0 ? 'text-[#D97706]' : 'text-[#16A34A]'}`} dir="ltr">
                {formatMoneyMinor(expiringCostMinor)}
              </div>
            </div>
          </div>

          <div className="surface-panel rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold">{isAr ? 'تقييم التشغيلات ومخاطر الصلاحية (FEFO)' : 'Batch Valuation & Expiry Alert Risk'}</h2>
                <div className="text-xs text-[var(--text-muted)]">
                  {isAr ? 'مرتّب حسب الأقرب لانتهاء الصلاحية عبر جميع فروع المؤسسة.' : 'Sorted by earliest expiry date across all organization branches.'}
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  generateCsvDownload(
                    'inventory_valuation.csv',
                    ['Branch', 'Product', 'Lot', 'Expiry Date', 'Days Left', 'Qty', 'Cost Value SDG', 'Retail Value SDG', 'Risk'],
                    valRows.map((r) => [
                      r.branchCode,
                      r.productName,
                      r.batch.lotNumber,
                      r.batch.expiryDate,
                      String(r.daysLeft),
                      String(r.batch.qty),
                      (r.costValueMinor / 100).toFixed(2),
                      (r.retailValueMinor / 100).toFixed(2),
                      r.risk,
                    ])
                  )
                }
                className="h-8 px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface)] text-xs font-medium flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                {isAr ? 'تصدير CSV' : 'Export CSV'}
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-b border-[var(--border-hairline)] text-[var(--text-muted)]">
                    <th className="py-2.5 px-4 text-start font-medium">{isAr ? 'الفرع' : 'Branch'}</th>
                    <th className="py-2.5 px-4 text-start font-medium">{isAr ? 'الصنف / التشغيلة' : 'Medicine / Lot'}</th>
                    <th className="py-2.5 px-4 text-start font-medium">{isAr ? 'تاريخ الانتهاء' : 'Expiry'}</th>
                    <th className="py-2.5 px-4 text-end font-medium">{isAr ? 'الكمية' : 'Qty'}</th>
                    <th className="py-2.5 px-4 text-end font-medium">{isAr ? 'التكلفة' : 'Cost Value'}</th>
                    <th className="py-2.5 px-4 text-end font-medium">{isAr ? 'البيع المتوقع' : 'Retail Value'}</th>
                    <th className="py-2.5 px-4 text-start font-medium">{isAr ? 'الحالة' : 'Status'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-hairline)]">
                  {valRows.map((r) => (
                    <tr key={r.batch.id}>
                      <td className="py-2.5 px-4 font-mono text-[var(--text-muted)]" dir="ltr">{r.branchCode}</td>
                      <td className="py-2.5 px-4">
                        <div className="font-medium">{r.productName}</div>
                        <div className="font-mono text-[11px] text-[var(--text-muted)]" dir="ltr">{r.batch.lotNumber}</div>
                      </td>
                      <td className="py-2.5 px-4 font-mono whitespace-nowrap" dir="ltr">
                        {r.batch.expiryDate} ({r.daysLeft}d)
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-end" dir="ltr">{r.batch.qty}</td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-end" dir="ltr">{formatMoneyMinor(r.costValueMinor)}</td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-end" dir="ltr">{formatMoneyMinor(r.retailValueMinor)}</td>
                      <td
                        className={`py-2.5 px-4 font-medium whitespace-nowrap ${
                          r.risk === 'expired'
                            ? 'text-[#DC2626]'
                            : r.risk === 'near_expiry'
                              ? 'text-[#D97706]'
                              : 'text-[#16A34A]'
                        }`}
                      >
                        {r.risk === 'expired'
                          ? isAr ? 'منتهي الصلاحية' : 'Expired'
                          : r.risk === 'near_expiry'
                            ? isAr ? 'تنبيه صلاحية' : 'Expiry Alert'
                            : isAr ? 'سليم' : 'Healthy'}
                      </td>
                    </tr>
                  ))}
                  {valRows.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-6 px-4 text-center text-[var(--text-muted)]">
                        {isAr ? 'لا توجد تشغيلات متاحة في المخزون حالياً.' : 'No active stock batches found.'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}
      {activeTab === 'balance_sheet' && (
        <section className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="surface-panel rounded-lg p-4">
              <div className="text-[11px] text-[var(--text-muted)]">{isAr ? 'إجمالي الأصول' : 'Total Assets'}</div>
              <div className="mt-1 text-base font-bold font-mono tabular-nums" dir="ltr">{formatMoneyMinor(totalAssetsMinor)}</div>
            </div>
            <div className="surface-panel rounded-lg p-4">
              <div className="text-[11px] text-[var(--text-muted)]">{isAr ? 'إجمالي الالتزامات (AP)' : 'Total Liabilities'}</div>
              <div className="mt-1 text-base font-bold font-mono tabular-nums" dir="ltr">{formatMoneyMinor(totalLiabilitiesMinor)}</div>
            </div>
            <div className="surface-panel rounded-lg p-4">
              <div className="text-[11px] text-[var(--text-muted)]">{isAr ? 'حقوق الملكية + صافي الربح' : 'Equity + Retained Net Profit'}</div>
              <div className="mt-1 text-base font-bold font-mono tabular-nums text-[var(--accent)]" dir="ltr">{formatMoneyMinor(totalEquityWithProfitMinor)}</div>
            </div>
          </div>

          <div className="surface-panel rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold">{isAr ? 'الميزانية العمومية (Balance Sheet)' : 'Balance Sheet'}</h2>
                <div className={`text-xs font-medium ${bsBalanced ? 'text-[#16A34A]' : 'text-[#DC2626]'}`}>
                  {bsBalanced
                    ? isAr ? 'متوازنة · الأصول = الالتزامات + حقوق الملكية' : 'Balanced · Assets = Liabilities + Equity'
                    : isAr ? 'فرق في معادلة الميزانية' : 'Balance equation mismatch'}
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  generateCsvDownload(
                    'balance_sheet.csv',
                    ['Category', 'Code', 'Account', 'Amount SDG'],
                    [
                      ...assetAccounts.map((a) => ['Asset', a.code, a.nameEn, (computeAccountBalanceMinor(state, a.id).netMinor / 100).toFixed(2)]),
                      ...liabilityAccounts.map((a) => ['Liability', a.code, a.nameEn, (computeAccountBalanceMinor(state, a.id).netMinor / 100).toFixed(2)]),
                      ...equityAccounts.map((a) => ['Equity', a.code, a.nameEn, (computeAccountBalanceMinor(state, a.id).netMinor / 100).toFixed(2)]),
                      ['Equity', 'NET', 'Current Period Net Profit', (netProfitMinor / 100).toFixed(2)],
                    ]
                  )
                }
                className="h-8 px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface)] text-xs font-medium flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                {isAr ? 'تصدير CSV' : 'Export CSV'}
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-[var(--border-hairline)] text-xs">
              <div className="p-4 space-y-2">
                <div className="font-semibold text-sm border-b border-[var(--border-hairline)] pb-2">{isAr ? 'الأصول (Assets)' : 'Assets'}</div>
                {assetAccounts.map((a) => (
                  <div key={a.id} className="flex justify-between py-1">
                    <span><span className="font-mono text-[var(--text-muted)] me-2" dir="ltr">{a.code}</span>{isAr ? a.nameAr : a.nameEn}</span>
                    <span className="font-mono tabular-nums" dir="ltr">{formatMoneyMinor(computeAccountBalanceMinor(state, a.id).netMinor)}</span>
                  </div>
                ))}
                <div className="flex justify-between pt-2 border-t border-[var(--border-strong)] font-bold">
                  <span>{isAr ? 'إجمالي الأصول' : 'Total Assets'}</span>
                  <span className="font-mono tabular-nums" dir="ltr">{formatMoneyMinor(totalAssetsMinor)}</span>
                </div>
              </div>
              <div className="p-4 space-y-2">
                <div className="font-semibold text-sm border-b border-[var(--border-hairline)] pb-2">{isAr ? 'الالتزامات وحقوق الملكية' : 'Liabilities & Equity'}</div>
                {liabilityAccounts.map((a) => (
                  <div key={a.id} className="flex justify-between py-1">
                    <span><span className="font-mono text-[var(--text-muted)] me-2" dir="ltr">{a.code}</span>{isAr ? a.nameAr : a.nameEn}</span>
                    <span className="font-mono tabular-nums" dir="ltr">{formatMoneyMinor(computeAccountBalanceMinor(state, a.id).netMinor)}</span>
                  </div>
                ))}
                {equityAccounts.map((a) => (
                  <div key={a.id} className="flex justify-between py-1">
                    <span><span className="font-mono text-[var(--text-muted)] me-2" dir="ltr">{a.code}</span>{isAr ? a.nameAr : a.nameEn}</span>
                    <span className="font-mono tabular-nums" dir="ltr">{formatMoneyMinor(computeAccountBalanceMinor(state, a.id).netMinor)}</span>
                  </div>
                ))}
                <div className="flex justify-between py-1 text-[var(--accent)] font-medium">
                  <span>{isAr ? 'صافي أرباح الفترة الحالية' : 'Current Period Net Profit'}</span>
                  <span className="font-mono tabular-nums" dir="ltr">{formatMoneyMinor(netProfitMinor)}</span>
                </div>
                <div className="flex justify-between pt-2 border-t border-[var(--border-strong)] font-bold">
                  <span>{isAr ? 'إجمالي الالتزامات + الملكية' : 'Total Liabilities & Equity'}</span>
                  <span className="font-mono tabular-nums" dir="ltr">{formatMoneyMinor(totalLiabilitiesMinor + totalEquityWithProfitMinor)}</span>
                </div>
              </div>
            </div>
          </div>
        </section>
      )}
      {activeTab === 'analytics' && (
        <section className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="surface-panel rounded-lg p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold">{isAr ? 'أداء المبيعات حسب الفروع' : 'Branch Sales Comparison'}</h2>
                <button
                  type="button"
                  onClick={() =>
                    generateCsvDownload(
                      'branch_analytics.csv',
                      ['Branch Code', 'Name', 'Invoices', 'Total Sales SDG'],
                      branchSalesTotals.map((x) => [x.branch.code, x.branch.nameEn, x.count, (x.totalMinor / 100).toFixed(2)])
                    )
                  }
                  className="h-7 px-2.5 rounded border border-[var(--border-hairline)] text-xs flex items-center gap-1 cursor-pointer"
                >
                  <Download className="w-3 h-3" />CSV
                </button>
              </div>
              <div className="space-y-3 text-xs">
                {branchSalesTotals.map((row) => {
                  const pct = Math.round((row.totalMinor / maxBranchSales) * 100);
                  return (
                    <div key={row.branch.id} className="space-y-1">
                      <div className="flex justify-between">
                        <span className="font-medium">{row.branch.code} · {isAr ? row.branch.nameAr : row.branch.nameEn} ({row.count})</span>
                        <span className="font-mono tabular-nums font-semibold" dir="ltr">{formatMoneyMinor(row.totalMinor)}</span>
                      </div>
                      <div className="h-2 rounded-full bg-[var(--surface-subtle)] overflow-hidden">
                        <div className="h-full bg-[var(--accent)] rounded-full transition-all" style={{ width: `${row.totalMinor > 0 ? Math.max(4, pct) : 0}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="surface-panel rounded-lg p-5 space-y-3">
              <h2 className="text-sm font-semibold">{isAr ? 'توزيع طرق الدفع' : 'Payment Method Breakdown'}</h2>
              <div className="space-y-3 text-xs">
                {paymentBreakdown.map((pm) => {
                  const share = paymentTotalsAllMinor > 0 ? Math.round((pm.totalMinor / paymentTotalsAllMinor) * 100) : 0;
                  const label = getPaymentMethodLabel(pm.method, language);
                  return (
                    <div key={pm.method} className="space-y-1">
                      <div className="flex justify-between">
                        <span className="font-medium">{label} · {pm.count} ({share}%)</span>
                        <span className="font-mono tabular-nums font-semibold" dir="ltr">{formatMoneyMinor(pm.totalMinor)}</span>
                      </div>
                      <div className="h-2 rounded-full bg-[var(--surface-subtle)] overflow-hidden">
                        <div className="h-full bg-[#0284C7] dark:bg-[#38BDF8] rounded-full transition-all" style={{ width: `${share}%` }} />
                      </div>
                    </div>
                  );
                })}
                {bankBreakdown.length > 0 && (
                  <div className="pt-2.5 mt-2.5 border-t border-[var(--border-hairline)] space-y-2">
                    <div className="text-[11px] font-semibold text-[var(--text-secondary)]">
                      {isAr ? 'تفصيل مدفوعات "بنكي" حسب البنك' : 'Bank Breakdown'}
                    </div>
                    {bankBreakdown.map((bk) => (
                      <div key={`${bk.bankName}-${bk.acctMasked}`} className="flex justify-between items-start gap-2 text-[11px]">
                        <div>
                          <div className="font-medium">{bk.bankName} ({bk.count})</div>
                          {(bk.holderName || bk.acctMasked !== '—') && (
                            <div className="text-[10px] text-[var(--text-muted)] font-mono" dir="ltr">
                              {bk.holderName ? `${bk.holderName} · ` : ''}{bk.acctMasked}
                            </div>
                          )}
                        </div>
                        <span className="font-mono tabular-nums font-semibold" dir="ltr">{formatMoneyMinor(bk.totalMinor)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="surface-panel rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-sm font-semibold">
              {isAr ? 'الأدوية الأكثر مبيعاً' : 'Top-Selling Medicines'}
            </div>
            {topProducts.length === 0 ? (
              <div className="p-6 text-xs text-center text-[var(--text-muted)]">
                {isAr ? 'لا توجد مبيعات مسجلة بعد لعرض التحليل.' : 'No posted sales yet to analyze.'}
              </div>
            ) : (
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-b border-[var(--border-hairline)] text-[var(--text-muted)]">
                    <th className="py-2.5 px-4 text-start font-medium">{isAr ? 'الدواء / المستحضر' : 'Medicine'}</th>
                    <th className="py-2.5 px-4 text-end font-medium">{isAr ? 'الكمية المباعة' : 'Units Sold'}</th>
                    <th className="py-2.5 px-4 text-end font-medium">{isAr ? 'إجمالي الإيراد (SDG)' : 'Revenue (SDG)'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-hairline)]">
                  {topProducts.map((tp, i) => (
                    <tr key={i}>
                      <td className="py-2.5 px-4 font-medium">{tp.name}</td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-end" dir="ltr">{tp.qty}</td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-end font-semibold" dir="ltr">{formatMoneyMinor(tp.revenueMinor)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </section>
      )}
      <PrintDocumentFooter printOnly branding={branding} language={language} />
    </div>
  );
}

export function AuditLogsView({ state, language, orgId }: ReportsProps) {
  return <AuditLogPanel state={state} language={language} orgId={orgId} />;
}

export type SettingsSectionId = 'general' | 'appearance' | 'hardware' | 'contracts' | 'users' | 'security' | 'licensing';

interface SettingsProps {
  state: ErpState;
  language: Language;
  theme: Theme;
  isOnline: boolean;
  orgId: string;
  branchId: string;
  actor: string;
  currentUserId: string;
  isSystemAdmin: boolean;
  permissions: Set<PermissionId>;
  branding?: PharmacyBranding;
  initialSection?: SettingsSectionId;
  fontScalePref: FontScalePreference;
  adminDefaultFontScale: number;
  onChangeFontScale: (scale: number) => void;
  onSaveAdminDefaultFontScale: (scale: number) => void;
  onResetFontScaleToDefault: () => void;
  onOpenBranding?: () => void;
  onUpdateFound?: (version: string | null) => void;
  onToggleLanguage: () => void;
  onToggleTheme: () => void;
  onToggleOnline: () => void;
  onUpdateState: (next: ErpState) => void;
  onCurrentAdminUpdated?: (account: StoredAdminAccount) => void;
  onLicenseStatusChanged?: (status: LicenseStatusDto) => void;
  onOpenDocs: () => void;
}

export function SettingsView({
  state,
  language,
  theme,
  isOnline,
  orgId,
  branchId,
  actor,
  currentUserId,
  isSystemAdmin,
  permissions,
  branding,
  initialSection,
  fontScalePref,
  adminDefaultFontScale,
  onChangeFontScale,
  onSaveAdminDefaultFontScale,
  onResetFontScaleToDefault,
  onOpenBranding,
  onUpdateFound,
  onToggleLanguage,
  onToggleTheme,
  onToggleOnline,
  onUpdateState,
  onCurrentAdminUpdated,
  onLicenseStatusChanged,
  onOpenDocs,
}: SettingsProps) {
  const isAr = language === 'ar';
  const multiBranch = isMultiBranchEnabled(state);
  const canToggleModules = isSystemAdmin || permissions.has('settings.modules');
  const canManageUsers = isSystemAdmin || permissions.has('settings.users') || permissions.has('settings.roles');
  const canViewAudit = canAccessAuditLog(permissions, isSystemAdmin);
  const canViewContracts = isSystemAdmin || permissions.has('contracts.view') || permissions.has('contracts.manage_rules');

  const [section, setSection] = useState<SettingsSectionId>(initialSection ?? 'general');
  useEffect(() => {
    if (initialSection) {
      if (initialSection === 'security' && !canViewAudit && !isSystemAdmin) return;
      if (initialSection === 'users' && !canManageUsers) return;
      if (initialSection === 'contracts' && !canViewContracts) return;
      setSection(initialSection);
    }
  }, [initialSection, canViewAudit, canManageUsers, canViewContracts, isSystemAdmin]);
  const [hardwareSubTab, setHardwareSubTab] = useState<'printer' | 'scanner'>('printer');
  const [hardwareSettings, setHardwareSettings] = useState<HardwareSettings>(() => loadHardwareSettings());
  const [branchModeBusy, setBranchModeBusy] = useState(false);
  const [branchModeMsg, setBranchModeMsg] = useState<string | null>(null);
  const [restoreFeedback, setRestoreFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [diagReport, setDiagReport] = useState<SystemIntegrityReport | null>(null);
  const [nativeMsg, setNativeMsg] = useState<string | null>(null);
  const [printers, setPrinters] = useState<string[] | null>(null);
  const [showWipeModal, setShowWipeModal] = useState(false);
  const [wipePassword, setWipePassword] = useState('');
  const [showWipePassword, setShowWipePassword] = useState(false);
  const [wipeConfirmChecked, setWipeConfirmChecked] = useState(false);
  const [wipeBusy, setWipeBusy] = useState(false);
  const [wipeError, setWipeError] = useState<string | null>(null);
  const [wipeSuccess, setWipeSuccess] = useState<string | null>(null);
  const outbox = state.outbox.filter((e) => e.orgId === orgId);
  const pendingCount = outbox.filter((e) => e.status === 'pending' || e.status === 'retry_wait').length;

  useEffect(() => {
    if (!showWipeModal) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape' && !wipeBusy) {
        setShowWipeModal(false);
        setWipePassword('');
        setShowWipePassword(false);
        setWipeConfirmChecked(false);
        setWipeError(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showWipeModal, wipeBusy]);

  const openWipeModal = () => {
    if (!isSystemAdmin) return;
    setWipePassword('');
    setShowWipePassword(false);
    setWipeConfirmChecked(false);
    setWipeError(null);
    setShowWipeModal(true);
  };

  const closeWipeModal = () => {
    if (wipeBusy) return;
    setShowWipeModal(false);
    setWipePassword('');
    setShowWipePassword(false);
    setWipeConfirmChecked(false);
    setWipeError(null);
  };

  const handleConfirmWipeAllData = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSystemAdmin || wipeBusy) return;
    if (!wipePassword) {
      setWipeError(isAr ? 'يرجى إدخال كلمة مرور مدير النظام.' : 'Please enter the administrator password.');
      return;
    }
    if (!wipeConfirmChecked) {
      setWipeError(
        isAr
          ? 'يرجى تأكيد فهمك بأن هذا الإجراء سيحذف جميع البيانات نهائياً.'
          : 'Please confirm that you understand this action permanently deletes all data.',
      );
      return;
    }

    setWipeBusy(true);
    setWipeError(null);
    setWipeSuccess(null);
    try {
      if (isNativeTauriRuntime()) {
        const res = await nativeAuthWipeAllData({
          adminId: currentUserId,
          callerIsSystemAdmin: isSystemAdmin,
          adminPassword: wipePassword,
        });
        if (!res.ok) {
          setWipeError(
            isAr
              ? `تعذر تنفيذ الحذف في قاعدة البيانات: ${res.reason}`
              : `Database wipe failed: ${res.reason}`,
          );
          return;
        }
        if (!res.data.ok) {
          setWipeError(
            isAr
              ? (res.data.errorAr || 'فشل التحقق من كلمة مرور مدير النظام.')
              : (res.data.errorEn || 'Administrator password verification failed.'),
          );
          return;
        }
      } else {
        const check = await verifyAdminPasswordForSensitiveAction({
          adminId: currentUserId,
          password: wipePassword,
        });
        if (!check.ok) {
          setWipeError(isAr ? check.errorAr : check.errorEn);
          return;
        }
      }

      const cleanState = await wipeAllOperationalDataClean(actor);
      onUpdateState(cleanState);
      setShowWipeModal(false);
      setWipePassword('');
      setShowWipePassword(false);
      setWipeConfirmChecked(false);
      setRestoreFeedback(null);
      setDiagReport(null);
      setWipeSuccess(
        isAr
          ? 'تم حذف جميع البيانات التشغيلية بنجاح. تم الاحتفاظ بحساب مدير النظام والإعدادات والترخيص.'
          : 'All operational data has been permanently deleted. Administrator account, settings, and license remain intact.',
      );
    } catch {
      setWipeError(
        isAr
          ? 'حدث خطأ غير متوقع أثناء حذف البيانات. لم تكتمل العملية.'
          : 'An unexpected error occurred while deleting data. Operation was not completed.',
      );
    } finally {
      setWipeBusy(false);
    }
  };

  const handleToggleBranchMode = async (enabled: boolean) => {
    if (!canToggleModules || branchModeBusy) return;
    setBranchModeBusy(true);
    setBranchModeMsg(null);
    try {
      const next = await setMultiBranchMode(state, { orgId, branchId, actor, enabled });
      onUpdateState(next);
      setBranchModeMsg(
        enabled
          ? (isAr
              ? 'تم تفعيل وضع الفروع المتعددة. جميع السجلات الحالية محفوظة كما هي.'
              : 'Multi-Branch Mode activated. All existing records and branch links are preserved.')
          : (isAr
              ? 'تم التبديل إلى وضع الصيدلية الواحدة. ستعمل العمليات تلقائياً عبر الموقع الافتراضي مع الحفاظ على كل البيانات.'
              : 'Switched to Single Pharmacy Mode. Workflows use the default location internally with all data preserved.'),
      );
    } finally {
      setBranchModeBusy(false);
    }
  };

  const handleBackup = () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pharmacy_erp_backup_v${APP_VERSION}_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleRestoreFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const result = restoreErpStateFromJson(text);
      if (!result.ok) {
        setRestoreFeedback({
          ok: false,
          text: isAr ? `فشلت الاستعادة: ${result.error}` : `Restore failed: ${result.error}`,
        });
        return;
      }
      onUpdateState(result.state);
      setRestoreFeedback({
        ok: true,
        text: isAr
          ? `تمت استعادة النسخة الاحتياطية بنجاح (${file.name}).`
          : `Backup restored successfully (${file.name}).`,
      });
    } catch {
      setRestoreFeedback({
        ok: false,
        text: isAr ? 'تعذرت قراءة ملف النسخة الاحتياطية.' : 'Unable to read backup file.',
      });
    }
  };

  return (
    <div className="space-y-5">
      {/* Settings Section Tabs */}
      <div className="inline-flex flex-wrap rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] p-1 gap-1">
        <button
          type="button"
          onClick={() => setSection('general')}
          className={`h-9 px-3.5 rounded-md text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors ${
            section === 'general'
              ? 'bg-[var(--surface)] text-[var(--accent)] shadow-xs'
              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
          }`}
        >
          <GitBranch className="w-3.5 h-3.5" />
          <span>{isAr ? 'إعدادات النظام' : 'System Settings'}</span>
        </button>
        <button
          type="button"
          onClick={() => setSection('appearance')}
          className={`h-9 px-3.5 rounded-md text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors ${
            section === 'appearance'
              ? 'bg-[var(--surface)] text-[var(--accent)] shadow-xs'
              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
          }`}
        >
          <Type className="w-3.5 h-3.5" />
          <span>{isAr ? 'المظهر ← حجم الخط' : 'Appearance → Font Size'}</span>
        </button>
        <button
          type="button"
          onClick={() => setSection('hardware')}
          className={`h-9 px-3.5 rounded-md text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors ${
            section === 'hardware'
              ? 'bg-[var(--surface)] text-[var(--accent)] shadow-xs'
              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
          }`}
        >
          <Printer className="w-3.5 h-3.5" />
          <span>{isAr ? 'الأجهزة والطابعات' : 'Hardware'}</span>
        </button>
        {canViewContracts && (
          <button
            type="button"
            onClick={() => setSection('contracts')}
            className={`h-9 px-3.5 rounded-md text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors ${
              section === 'contracts'
                ? 'bg-[var(--surface)] text-[var(--accent)] shadow-xs'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <FileCheck2 className="w-3.5 h-3.5" />
            <span>{isAr ? 'التعاقدات الطبية' : 'Medical Contracts'}</span>
          </button>
        )}
        {canManageUsers && (
          <button
            type="button"
            onClick={() => setSection('users')}
            className={`h-9 px-3.5 rounded-md text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors ${
              section === 'users'
                ? 'bg-[var(--surface)] text-[var(--accent)] shadow-xs'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>{isAr ? 'إدارة المستخدمين والصلاحيات' : 'User Management'}</span>
          </button>
        )}
        {(canViewAudit || isSystemAdmin) && (
          <button
            type="button"
            onClick={() => setSection('security')}
            className={`h-9 px-3.5 rounded-md text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors ${
              section === 'security'
                ? 'bg-[var(--surface)] text-[var(--accent)] shadow-xs'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>{isAr ? 'الأمان ← سجل التدقيق' : 'Security → Audit Log'}</span>
          </button>
        )}
        <button
          type="button"
          onClick={() => setSection('licensing')}
          className={`h-9 px-3.5 rounded-md text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors ${
            section === 'licensing'
              ? 'bg-[var(--surface)] text-[var(--accent)] shadow-xs'
              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
          }`}
        >
          <KeyRound className="w-3.5 h-3.5" />
          <span>{isAr ? 'ترخيص الجهاز' : 'Device License'}</span>
        </button>
      </div>

      {/* APPEARANCE → FONT SIZE TAB */}
      {section === 'appearance' && (
        <FontSizeSettingsCard
          language={language}
          preference={fontScalePref}
          adminDefaultScale={adminDefaultFontScale}
          isSystemAdmin={isSystemAdmin}
          canManageDefault={isSystemAdmin || permissions.has('settings.manage')}
          onChangeScale={onChangeFontScale}
          onSaveAsAdminDefault={onSaveAdminDefaultFontScale}
          onResetToAdminDefault={onResetFontScaleToDefault}
        />
      )}

      {/* HARDWARE TAB (RECEIPT PRINTER & BARCODE SCANNER) */}
      {section === 'hardware' && (
        <div className="space-y-4">
          <div className="inline-flex rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] p-1 gap-1 text-xs">
            <button
              type="button"
              onClick={() => setHardwareSubTab('printer')}
              className={`h-8 px-3 rounded-md font-semibold flex items-center gap-1.5 cursor-pointer ${
                hardwareSubTab === 'printer'
                  ? 'bg-[var(--surface)] text-[var(--accent)] shadow-xs'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              <Printer className="w-3.5 h-3.5" />
              <span>{isAr ? 'طابعة الإيصالات (XP-851)' : 'Receipt Printer (XP-851)'}</span>
            </button>
            <button
              type="button"
              onClick={() => setHardwareSubTab('scanner')}
              className={`h-8 px-3 rounded-md font-semibold flex items-center gap-1.5 cursor-pointer ${
                hardwareSubTab === 'scanner'
                  ? 'bg-[var(--surface)] text-[var(--accent)] shadow-xs'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              <Barcode className="w-3.5 h-3.5" />
              <span>{isAr ? 'قارئ الباركود (USB HID)' : 'Barcode Scanner (USB HID)'}</span>
            </button>
          </div>

          {hardwareSubTab === 'printer' ? (
            <PrinterSettings
              language={language}
              org={state.organizations.find((o) => o.id === orgId)}
              branding={branding ?? DEFAULT_BRANDING}
              settings={hardwareSettings}
              onSaveSettings={setHardwareSettings}
            />
          ) : (
            <BarcodeScannerSettings
              language={language}
              products={state.products.filter((p) => p.orgId === orgId)}
              settings={hardwareSettings}
              onSaveSettings={setHardwareSettings}
            />
          )}
        </div>
      )}

      {/* MEDICAL CONTRACTS TAB */}
      {section === 'contracts' && canViewContracts && (
        <MedicalContractsSettingsPanel
          state={state}
          language={language}
          orgId={orgId}
          branchId={branchId}
          actor={actor}
          isSystemAdmin={isSystemAdmin}
          permissions={permissions}
          onUpdateState={onUpdateState}
        />
      )}

      {/* USERS & PERMISSIONS TAB */}
      {section === 'users' && canManageUsers && (
        <UserManagementPanel
          state={state}
          language={language}
          orgId={orgId}
          activeBranchId={branchId}
          actor={actor}
          currentUserId={currentUserId}
          isSystemAdmin={isSystemAdmin}
          callerPermissions={permissions}
          onUpdateState={onUpdateState}
          onCurrentAdminUpdated={onCurrentAdminUpdated}
        />
      )}

      {/* DEVICE LICENSING TAB */}
      {section === 'licensing' && (
        <LicensingSettingsCard
          language={language}
          onLicenseStatusChanged={onLicenseStatusChanged}
        />
      )}

      {/* SECURITY & AUDIT LOG TAB */}
      {section === 'security' && (canViewAudit || isSystemAdmin) && (
        <div className="space-y-4">
          <section className="surface-panel rounded-lg p-5 space-y-3">
            <div className="flex items-center gap-2 text-sm font-bold">
              <Lock className="w-4 h-4 text-[var(--accent)]" />
              <span>{isAr ? 'سياسات الأمان وحماية الحسابات' : 'Security & Access Safeguards'}</span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] p-3 space-y-1">
                <div className="font-semibold text-[var(--text-primary)]">
                  {isAr ? 'تشفير كلمات المرور' : 'Password Protection'}
                </div>
                <div className="text-[var(--text-secondary)]">
                  {isAr
                    ? 'PBKDF2-SHA256 مع ملح عشوائي لكل حساب وفرض تغيير كلمة المرور المؤقتة.'
                    : 'PBKDF2-SHA256 with unique random salt per account and forced first-login password change.'}
                </div>
              </div>
              <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] p-3 space-y-1">
                <div className="font-semibold text-[var(--text-primary)]">
                  {isAr ? 'الحماية من محاولات التخمين' : 'Login Lockout'}
                </div>
                <div className="text-[var(--text-secondary)]">
                  {isAr
                    ? 'قفل مؤقت لمدة 30 ثانية بعد 5 محاولات دخول فاشلة متتالية.'
                    : 'Automatic 30-second lockout after 5 consecutive failed sign-in attempts.'}
                </div>
              </div>
              <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] p-3 space-y-1">
                <div className="font-semibold text-[var(--text-primary)]">
                  {isAr ? 'حماية سجل التدقيق' : 'Immutable Audit Trail'}
                </div>
                <div className="text-[var(--text-secondary)]">
                  {isAr
                    ? 'سلسلة تجزئة مترابطة تكشف أي تعديل أو حذف؛ محمي بصلاحية مستقلة.'
                    : 'Hash-chained audit trail protected by a dedicated permission inside Settings → Security.'}
                </div>
              </div>
            </div>
          </section>

          {canViewAudit ? (
            <AuditLogsView state={state} language={language} orgId={orgId} />
          ) : (
            <div className="surface-panel rounded-lg p-6 text-xs text-[var(--text-muted)]">
              {isAr
                ? 'لا تملك صلاحية عرض سجل التدقيق الأمني.'
                : 'You do not have permission to view the Security Audit Log.'}
            </div>
          )}
        </div>
      )}

      {/* GENERAL & FEATURES TAB */}
      {section === 'general' && (
      <div className="space-y-6">
      {/* Operating Mode: Single Pharmacy vs Multi-Branch */}
      <section className="surface-panel rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1 max-w-2xl">
            <h2 className="text-base font-semibold flex items-center gap-2">
              <GitBranch className="w-4 h-4 text-[var(--accent)]" />
              <span>{isAr ? 'وضع التشغيل: إدارة الفروع (اختياري)' : 'Operating Mode: Branch Management (Optional)'}</span>
            </h2>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              {multiBranch
                ? (isAr
                    ? 'وضع الفروع المتعددة مفعّل حالياً: يظهر اختيار الفرع في الشريط العلوي وقسم الفروع في القائمة الجانبية.'
                    : 'Multi-Branch Mode is active: branch selector appears in the header and branch management is shown in navigation.')
                : (isAr
                    ? 'وضع الصيدلية الواحدة مفعّل (الافتراضي): يتم إخفاء اختيار الفروع وتُربط جميع العمليات تلقائياً بالموقع الافتراضي دون أي خطوات إضافية.'
                    : 'Single Pharmacy Mode is active (default): branch selectors and menus are hidden, and transactions use the default location internally.')}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={!canToggleModules || branchModeBusy}
              onClick={() => handleToggleBranchMode(false)}
              className={`h-9 px-3.5 rounded-md border text-xs font-semibold cursor-pointer transition-colors disabled:opacity-50 ${
                !multiBranch
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {isAr ? 'صيدلية واحدة' : 'Single Pharmacy'}
            </button>
            <button
              type="button"
              disabled={!canToggleModules || branchModeBusy}
              onClick={() => handleToggleBranchMode(true)}
              className={`h-9 px-3.5 rounded-md border text-xs font-semibold cursor-pointer transition-colors disabled:opacity-50 ${
                multiBranch
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {isAr ? 'فروع متعددة' : 'Multi-Branch'}
            </button>
          </div>
        </div>
        {!canToggleModules && (
          <div className="text-[11px] text-[var(--text-muted)]">
            {isAr ? 'يتطلب تغيير وضع التشغيل صلاحية مدير النظام.' : 'Changing operating mode requires administrator permission.'}
          </div>
        )}
        {branchModeMsg && (
          <div className="text-xs font-medium text-[#16A34A] dark:text-[#4ADE80]">
            {branchModeMsg}
          </div>
        )}
      </section>

      {/* Sync Center */}
      <section className="surface-panel rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">{isAr ? 'مركز المزامنة (Outbox)' : 'Synchronization Center (Outbox)'}</h2>
            <p className="text-xs text-[var(--text-secondary)]">
              {isAr
                ? 'تُحفظ كل عملية محلياً أولاً بمفتاح منع تكرار فريد حتى عند انقطاع الإنترنت.'
                : 'Every transaction commits locally with a unique idempotency key regardless of connectivity.'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {import.meta.env.DEV && (
              <button type="button" onClick={onToggleOnline} className="h-9 px-3 rounded border border-[var(--border-hairline)] text-xs font-medium cursor-pointer">
                {isOnline ? (isAr ? 'محاكاة انقطاع الإنترنت' : 'Simulate Offline') : isAr ? 'استعادة الاتصال' : 'Reconnect'}
              </button>
            )}
            <button
              type="button"
              onClick={() => onUpdateState(runOutboxSync(state, isOnline))}
              className="h-9 px-4 rounded-md bg-[var(--accent)] text-white dark:text-[#0B1117] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              {isAr ? `مزامنة الآن (${pendingCount})` : `Sync Now (${pendingCount})`}
            </button>
          </div>
        </div>

        <div className="border border-[var(--border-hairline)] rounded overflow-x-auto max-h-60 overflow-y-auto">
          {outbox.length === 0 ? (
            <div className="p-5 text-xs text-[var(--text-muted)] text-center">
              {isAr ? 'لا توجد أحداث معلقة في الطابور.' : 'No outbox events queued yet.'}
            </div>
          ) : (
            <table className="w-full text-xs border-collapse">
              <tbody className="divide-y divide-[var(--border-hairline)]">
                {outbox.map((evt) => (
                  <tr key={evt.eventId}>
                    <td className="py-2 px-3 font-mono" dir="ltr">{evt.eventType}</td>
                    <td className="py-2 px-3 text-[var(--text-secondary)]">{evt.summary}</td>
                    <td className={`py-2 px-3 font-mono text-end ${evt.status === 'synced' ? 'text-[#16A34A]' : 'text-[#D97706]'}`}>
                      {evt.status}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>

      {/* Preferences & Data */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <section className="surface-panel rounded-lg p-5 space-y-3">
          <h3 className="text-sm font-semibold">{isAr ? 'المظهر واللغة وهوية الصيدلية' : 'Appearance, Language & Branding'}</h3>
          {branding && (
            <div className="flex items-center justify-between gap-3 p-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)]">
              <div className="flex items-center gap-3 min-w-0">
                <BrandLogo
                  branding={branding}
                  size="md"
                  alt={resolveBrandName(branding, state.organizations.find((o) => o.id === orgId), language)}
                />
                <div className="min-w-0">
                  <div className="text-[11px] font-medium text-[var(--text-muted)]" dir="ltr">
                    {SYSTEM_BRAND.name}
                  </div>
                  <div className="text-xs font-semibold text-[var(--text-primary)] truncate">
                    {resolveBrandName(branding, state.organizations.find((o) => o.id === orgId), language)}
                  </div>
                </div>
              </div>
              {onOpenBranding ? (
                <button
                  type="button"
                  onClick={onOpenBranding}
                  className="h-8 px-3 rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white dark:text-[#0B1117] text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Palette className="w-3.5 h-3.5" />
                  <span>{isAr ? 'تخصيص المؤسسة' : 'Org Branding'}</span>
                </button>
              ) : (
                <span className="text-[11px] text-[var(--text-muted)] whitespace-nowrap shrink-0">
                  {isAr ? 'للمدير فقط' : 'Admin only'}
                </span>
              )}
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={onToggleLanguage} className="h-9 px-3 rounded border border-[var(--border-hairline)] text-xs font-medium cursor-pointer">
              {language === 'ar' ? 'Switch to English (LTR)' : 'التبديل إلى العربية (RTL)'}
            </button>
            <button type="button" onClick={onToggleTheme} className="h-9 px-3 rounded border border-[var(--border-hairline)] text-xs font-medium cursor-pointer">
              {theme === 'dark' ? (isAr ? 'الوضع الفاتح' : 'Light Mode') : isAr ? 'الوضع الداكن' : 'Dark Mode'}
            </button>
            <button
              type="button"
              onClick={() => setSection('appearance')}
              className="h-9 px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] hover:border-[var(--accent)] text-xs font-medium flex items-center gap-1.5 cursor-pointer"
            >
              <Type className="w-3.5 h-3.5 text-[var(--accent)]" />
              <span>{isAr ? 'حجم الخط:' : 'Font Size:'}</span>
              <span className="font-mono font-bold text-[var(--accent)] tabular-nums" dir="ltr">
                {formatFontScalePercent(fontScalePref.scale)}
              </span>
            </button>
          </div>
          <div className="pt-2 text-xs text-[var(--text-muted)] leading-relaxed">
            {isNativeTauriRuntime()
              ? isAr
                ? `الإصدار V${APP_VERSION} · إصدار إنتاجي رسمي مستقر (Production) · بيئة التشغيل: Windows Tauri v2 + SQLite WAL (الترحيل 0007).`
                : `V${APP_VERSION} · Official Stable Release (Production) · Runtime: Native Tauri v2 + SQLite WAL (Migration 0007).`
              : isAr
                ? `الإصدار V${APP_VERSION} · إصدار إنتاجي رسمي مستقر (Production) · تخزين محلي في المتصفح. ملفات Windows (src-tauri/ مع الترحيل 0007) جاهزة للبناء والتعبئة.`
                : `V${APP_VERSION} · Official Stable Release (Production) · Local browser storage. Native Windows files (src-tauri/ w/ migration 0007) are ready for desktop packaging.`}
          </div>
        </section>

        <section className="surface-panel rounded-lg p-5 space-y-3">
          <h3 className="text-sm font-semibold">{isAr ? 'النسخ الاحتياطي والاستعادة والوثائق' : 'Backup, Restore & Architecture Docs'}</h3>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={handleBackup} className="h-9 px-3 rounded border border-[var(--border-hairline)] text-xs font-medium flex items-center gap-1.5 cursor-pointer">
              <Download className="w-3.5 h-3.5" />
              {isAr ? 'تصدير نسخة JSON' : 'Export JSON Backup'}
            </button>
            <label className="h-9 px-3 rounded border border-[var(--border-hairline)] text-xs font-medium flex items-center gap-1.5 cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              {isAr ? 'استعادة نسخة JSON' : 'Restore JSON Backup'}
              <input
                type="file"
                accept=".json,application/json"
                onChange={handleRestoreFile}
                className="sr-only"
              />
            </label>
            <button type="button" onClick={onOpenDocs} className="h-9 px-3 rounded border border-[var(--border-hairline)] text-xs font-medium cursor-pointer">
              {isAr ? 'عرض وثائق المعمارية' : 'View Architecture Specs'}
            </button>
          </div>
          {restoreFeedback && (
            <div className={`text-xs font-medium ${restoreFeedback.ok ? 'text-[#16A34A]' : 'text-[#DC2626]'}`}>
              {restoreFeedback.text}
            </div>
          )}
        </section>
      </div>

      {/* Cloud Desktop Auto-Update Manager */}
      <CloudUpdatesCard
        language={language}
        isOnline={isOnline}
        onUpdateFound={onUpdateFound}
      />

      {/* System Diagnostics, Native SQLite & Printer Tools */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="surface-panel rounded-lg p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold flex items-center gap-2">
              <Activity className="w-4 h-4 text-[var(--accent)]" />
              {isAr ? 'تشخيص سلامة النظام وقاعدة البيانات' : 'System Integrity & DB Diagnostics'}
            </h3>
            <button
              type="button"
              onClick={async () => {
                const report = await runSystemIntegrityAudit(state, orgId);
                setDiagReport(report);
              }}
              className="h-8 px-3 rounded bg-[var(--accent)] text-white dark:text-[#0B1117] text-xs font-semibold cursor-pointer"
            >
              {isAr ? 'تشغيل الفحص الشامل' : 'Run Full Audit'}
            </button>
          </div>

          <div className="flex flex-wrap gap-2 text-xs">
            <button
              type="button"
              onClick={async () => {
                const res = await nativeDbHealthCheck();
                if (!res.ok) {
                  setNativeMsg(isAr ? 'وضع معاينة الويب: فحص SQLite الأصلي متاح داخل تطبيق Windows Tauri.' : 'Web Preview: Native SQLite health check runs inside Windows Tauri shell.');
                } else {
                  setNativeMsg(`SQLite: ${res.data.status} · WAL: ${res.data.wal_mode} · Migrations: ${res.data.applied_migrations}`);
                }
              }}
              className="h-8 px-3 rounded border border-[var(--border-hairline)] flex items-center gap-1.5 cursor-pointer"
            >
              <HardDrive className="w-3.5 h-3.5" />
              {isAr ? 'فحص SQLite الأصلي' : 'Native SQLite Check'}
            </button>
            <button
              type="button"
              onClick={async () => {
                const res = await nativeDbBackupSnapshot();
                if (!res.ok) {
                  setNativeMsg(isAr ? 'وضع معاينة الويب: النسخ الاحتياطي VACUUM INTO متاح داخل تطبيق Windows Tauri.' : 'Web Preview: VACUUM INTO snapshot backup runs inside Windows Tauri shell.');
                } else {
                  setNativeMsg(`Snapshot: ${res.data.file_name} (${(res.data.size_bytes / 1024).toFixed(1)} KB) · SHA-256: ${res.data.sha256.slice(0, 12)}…`);
                }
              }}
              className="h-8 px-3 rounded border border-[var(--border-hairline)] flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              {isAr ? 'لقطة SQLite الاحتياطية' : 'SQLite Snapshot'}
            </button>
            <button
              type="button"
              onClick={async () => {
                const res = await nativeListPrinters();
                if (!res.ok) {
                  setPrinters([]);
                  setNativeMsg(isAr ? 'وضع معاينة الويب: اكتشاف طابعات Windows يتم عبر PowerShell داخل تطبيق Tauri.' : 'Web Preview: Windows printer discovery runs inside the native Tauri shell.');
                } else {
                  setPrinters(res.data);
                  setNativeMsg(isAr ? `تم اكتشاف ${res.data.length} طابعة Windows.` : `Discovered ${res.data.length} Windows printer(s).`);
                }
              }}
              className="h-8 px-3 rounded border border-[var(--border-hairline)] flex items-center gap-1.5 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              {isAr ? 'اكتشاف الطابعات' : 'Discover Printers'}
            </button>
          </div>

          {nativeMsg && <div className="text-xs text-[var(--text-secondary)] font-mono">{nativeMsg}</div>}
          {printers && printers.length > 0 && (
            <ul className="text-xs font-mono text-[var(--text-primary)] list-disc ps-5 space-y-0.5" dir="ltr">
              {printers.map((pr) => <li key={pr}>{pr}</li>)}
            </ul>
          )}

          {diagReport && (
            <div className="border border-[var(--border-hairline)] rounded-md p-3 bg-[var(--surface-subtle)] text-xs space-y-1.5">
              <div className={`font-semibold ${diagReport.overallOk ? 'text-[#16A34A]' : 'text-[#DC2626]'}`}>
                {diagReport.overallOk
                  ? isAr ? 'النظام سليم ومتوازن 100%' : 'All Integrity Checks Passed'
                  : isAr ? 'تم اكتشاف ملاحظات تتطلب المراجعة' : 'Integrity Issues Detected'}
              </div>
              <div className="grid grid-cols-2 gap-x-4 gap-y-1 font-mono tabular-nums" dir="ltr">
                <span>Journals Balanced:</span>
                <span className={diagReport.unbalancedJournals.length === 0 ? 'text-[#16A34A]' : 'text-[#DC2626]'}>
                  {diagReport.orgJournalsCount - diagReport.unbalancedJournals.length}/{diagReport.orgJournalsCount}
                </span>
                <span>Trial Balance Diff:</span>
                <span className={diagReport.trialBalanceDiffMinor === 0 ? 'text-[#16A34A]' : 'text-[#DC2626]'}>
                  {formatMoneyMinor(diagReport.trialBalanceDiffMinor)}
                </span>
                <span>Audit Hash Chain:</span>
                <span className={diagReport.auditValid ? 'text-[#16A34A]' : 'text-[#DC2626]'}>
                  {diagReport.auditValid ? `OK (${diagReport.auditChecked})` : diagReport.auditReason}
                </span>
                <span>Negative Batches:</span>
                <span className={diagReport.negativeStockBatches.length === 0 ? 'text-[#16A34A]' : 'text-[#DC2626]'}>
                  {diagReport.negativeStockBatches.length}
                </span>
                <span>Duplicate Barcodes:</span>
                <span className={diagReport.duplicateBarcodes.length === 0 ? 'text-[#16A34A]' : 'text-[#DC2626]'}>
                  {diagReport.duplicateBarcodes.length}
                </span>
                <span>Storage Payload:</span>
                <span>{(diagReport.storageBytes / 1024).toFixed(1)} KB</span>
              </div>
            </div>
          )}
        </section>

        <section className="surface-panel rounded-lg p-5 space-y-3">
          <h3 className="text-sm font-semibold flex items-center gap-2">
            <Keyboard className="w-4 h-4 text-[var(--accent)]" />
            {isAr ? 'اختصارات لوحة المفاتيح' : 'Keyboard Shortcuts'}
          </h3>
          <div className="divide-y divide-[var(--border-hairline)] text-xs">
            {[
              { k: 'Ctrl + K', ar: 'لوحة الأوامر والبحث الشامل', en: 'Global Command Palette' },
              { k: 'Ctrl + B', ar: 'طي / توسيع القائمة الجانبية', en: 'Collapse / Expand Sidebar' },
              { k: 'Ctrl + Shift + L', ar: 'تبديل اللغة (عربي / English)', en: 'Toggle Language (AR/EN)' },
              { k: 'Ctrl + Shift + D', ar: 'تبديل المظهر (فاتح / داكن)', en: 'Toggle Theme (Light/Dark)' },
              { k: 'Enter (POS)', ar: 'إضافة سريعة عبر ماسح الباركود', en: 'Quick-add via barcode scanner' },
              { k: 'F9 (POS)', ar: 'ترحيل الفاتورة وإصدار الإيصال', en: 'Checkout & Issue Receipt' },
              { k: 'Esc', ar: 'إغلاق النوافذ المنبثقة', en: 'Close Active Dialog' },
            ].map((sc) => (
              <div key={sc.k} className="py-2 flex items-center justify-between gap-2">
                <span className="text-[var(--text-secondary)]">{isAr ? sc.ar : sc.en}</span>
                <kbd className="font-mono text-[11px] px-2 py-0.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]" dir="ltr">
                  {sc.k}
                </kbd>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Danger Zone: Full Data Wipe (System Administrator Only) */}
      {isSystemAdmin && (
        <section className="rounded-lg border border-[#DC2626]/35 bg-[#DC2626]/[0.04] dark:bg-[#EF4444]/[0.07] p-5 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1 max-w-2xl">
              <h3 className="text-sm font-bold text-[#B91C1C] dark:text-[#FCA5A5] flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{isAr ? 'منطقة الخطر — حذف جميع البيانات والتفاصيل' : 'Danger Zone — Delete All Data'}</span>
              </h3>
              <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                {isAr
                  ? 'يحذف هذا الإجراء نهائياً جميع الأدوية والمخزون والفواتير والمبيعات والمشتريات والعملاء والموردين والموظفين والحسابات البنكية والتعاقدات والقيود المالية. يبقى حساب مدير النظام والإعدادات والترخيص ودليل الحسابات الأساسي محفوظة. يتطلب إدخال كلمة مرور مدير النظام.'
                  : 'Permanently deletes all medicines, inventory batches, invoices, sales, purchases, customers, suppliers, employees, bank accounts, medical contracts, and journal entries. Your System Administrator account, settings, license, and chart of accounts remain intact. Requires administrator password verification.'}
              </p>
            </div>
            <button
              type="button"
              onClick={openWipeModal}
              className="h-9 px-4 rounded-md bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{isAr ? 'حذف جميع البيانات' : 'Delete All Data'}</span>
            </button>
          </div>
          {wipeSuccess && (
            <div className="rounded-md border border-[#16A34A]/30 bg-[#16A34A]/10 px-3 py-2 text-xs font-medium text-[#15803D] dark:text-[#4ADE80]">
              {wipeSuccess}
            </div>
          )}
        </section>
      )}
      </div>
      )}

      {/* Password-Protected Full Data Wipe Modal */}
      {showWipeModal && isSystemAdmin && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-[2px] p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="wipe-all-data-title"
          onClick={(ev) => {
            if (ev.target === ev.currentTarget) closeWipeModal();
          }}
        >
          <form
            onSubmit={handleConfirmWipeAllData}
            className="w-full max-w-lg rounded-xl border border-[#DC2626]/40 bg-[var(--surface)] shadow-2xl overflow-hidden"
          >
            <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-[var(--border-hairline)] bg-[#DC2626]/[0.06]">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-lg bg-[#DC2626]/15 text-[#DC2626] dark:text-[#FCA5A5] flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h3 id="wipe-all-data-title" className="text-sm font-bold text-[#B91C1C] dark:text-[#FCA5A5]">
                    {isAr ? 'تأكيد حذف جميع البيانات والتفاصيل' : 'Confirm Permanent Data Wipe'}
                  </h3>
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    {isAr ? 'لا يمكن التراجع عن هذا الإجراء بعد التنفيذ' : 'This action cannot be undone once executed'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={wipeBusy}
                onClick={closeWipeModal}
                aria-label={isAr ? 'إغلاق' : 'Close'}
                className="p-1.5 rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] cursor-pointer disabled:opacity-50"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] p-3 space-y-1.5 text-[var(--text-secondary)] leading-relaxed">
                <div className="font-semibold text-[var(--text-primary)]">
                  {isAr ? 'سيتم حذف البيانات التالية نهائياً:' : 'The following will be permanently deleted:'}
                </div>
                <p>
                  {isAr
                    ? 'الأدوية، التشغيلات، حركات المخزون، فواتير المبيعات والمشتريات والمرتجعات، العملاء، الموردون، الموظفون، الحسابات البنكية، التعاقدات والمطالبات الطبية، والقيود المالية.'
                    : 'Medicines, inventory batches, stock movements, sales/purchase invoices & returns, customers, suppliers, employees, bank accounts, medical contracts & claims, and journal entries.'}
                </p>
                <div className="pt-1 font-medium text-[#15803D] dark:text-[#4ADE80]">
                  {isAr
                    ? 'سيبقى محفوظاً: حساب مدير النظام، إعدادات التطبيق، حجم الخط، دليل الحسابات الأساسي، وترخيص الجهاز.'
                    : 'Preserved: System Admin account, settings, font size, base chart of accounts, and device license.'}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-hairline)] px-3 py-2.5">
                <span className="text-[var(--text-secondary)]">
                  {isAr ? 'ننصح بتحميل نسخة احتياطية قبل الحذف' : 'Recommended: save a backup before wiping'}
                </span>
                <button
                  type="button"
                  disabled={wipeBusy}
                  onClick={handleBackup}
                  className="h-8 px-3 rounded-md border border-[var(--border-hairline)] hover:border-[var(--accent)] text-xs font-medium flex items-center gap-1.5 cursor-pointer shrink-0 disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{isAr ? 'نسخة احتياطية JSON' : 'JSON Backup'}</span>
                </button>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="wipe-admin-password" className="block font-semibold text-[var(--text-primary)]">
                  {isAr ? 'كلمة مرور مدير النظام' : 'Administrator Password'}
                </label>
                <div className="relative">
                  <input
                    id="wipe-admin-password"
                    type={showWipePassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    autoFocus
                    value={wipePassword}
                    disabled={wipeBusy}
                    onChange={(ev) => {
                      setWipePassword(ev.target.value);
                      if (wipeError) setWipeError(null);
                    }}
                    placeholder={isAr ? 'أدخل كلمة مرور مدير النظام الحالية' : 'Enter current administrator password'}
                    className="w-full h-10 rounded-md border border-[var(--border-hairline)] bg-[var(--surface)] px-3 pe-10 text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[#DC2626]/40 focus:border-[#DC2626]"
                  />
                  <button
                    type="button"
                    tabIndex={-1}
                    onClick={() => setShowWipePassword((v) => !v)}
                    aria-label={showWipePassword ? (isAr ? 'إخفاء كلمة المرور' : 'Hide password') : (isAr ? 'إظهار كلمة المرور' : 'Show password')}
                    className="absolute inset-y-0 end-0 px-3 flex items-center text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    {showWipePassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <label className="flex items-start gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={wipeConfirmChecked}
                  disabled={wipeBusy}
                  onChange={(ev) => {
                    setWipeConfirmChecked(ev.target.checked);
                    if (wipeError) setWipeError(null);
                  }}
                  className="mt-0.5 h-4 w-4 rounded border-[var(--border-hairline)] accent-[#DC2626] cursor-pointer"
                />
                <span className="text-[var(--text-secondary)] leading-relaxed">
                  {isAr
                    ? 'أؤكد فهمي أن هذا الإجراء سيحذف جميع البيانات والتفاصيل نهائياً ولا يمكن التراجع عنه.'
                    : 'I understand this action permanently deletes all operational data and cannot be undone.'}
                </span>
              </label>

              {wipeError && (
                <div role="alert" className="rounded-md border border-[#DC2626]/35 bg-[#DC2626]/10 px-3 py-2 text-xs font-medium text-[#B91C1C] dark:text-[#FCA5A5]">
                  {wipeError}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-[var(--border-hairline)] bg-[var(--surface-subtle)]">
              <button
                type="button"
                disabled={wipeBusy}
                onClick={closeWipeModal}
                className="h-9 px-4 rounded-md border border-[var(--border-hairline)] text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer disabled:opacity-50"
              >
                {isAr ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={wipeBusy || !wipePassword || !wipeConfirmChecked}
                className="h-9 px-4 rounded-md bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>
                  {wipeBusy
                    ? (isAr ? 'جارٍ التحقق والحذف...' : 'Verifying & Deleting...')
                    : (isAr ? 'تأكيد الحذف النهائي' : 'Confirm Permanent Delete')}
                </span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
