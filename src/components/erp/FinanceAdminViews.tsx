import { useState } from 'react';
import { Archive, Download, FileText, Pencil, Plus, Printer, RotateCcw, Trash2, X } from 'lucide-react';
import { formatMoneyMinor, generateCsvDownload } from '../../bridge/desktopBridge';
import { ROLES } from '../../data/architectureData';
import { PharmacyBranding } from '../../store/brandingStore';
import {
  addBankAccount,
  addBranchLicensed,
  addCashVault,
  addCustomer,
  addEmployeeLicensed,
  addGlAccount,
  addOrganization,
  addPrescription,
  addSupplier,
  closeAndReconcileShift,
  collectCustomerPayment,
  computeAccountBalanceMinor,
  countBankAccountReferences,
  deleteOrDeactivateBankAccount,
  deleteOrDeactivateCashVault,
  deleteOrDeactivateSupplier,
  findAccountByCode,
  hasCashVaultTransactions,
  hasSupplierTransactions,
  isPrimaryCashVault,
  paySupplierBalance,
  postBalancedJournal,
  postCashBankTransfer,
  postExpenseVoucher,
  postPurchaseReturn,
  postSaleTransaction,
  resolveCashVaultDisplayName,
  reverseJournalEntry,
  toggleBankAccountStatus,
  toggleCashboxShift,
  updateBankAccount,
  updateCashVault,
  updateEmployeeSecurity,
  updateExchangeRate,
  updateSupplierDetails,
} from '../../store/erpStore';
import { formatBankAppLabel, getBankAppTypeLabel } from '../../store/auditReportsHelper';
import { getPaymentMethodLabel } from '../../store/paymentsHelper';
import { BankAccount, BankPaymentAppType, Cashbox, ErpModuleId, ErpState, Language, PermissionId, RoleId, Supplier } from '../../types/erp';
import { FormField } from './FormField';
import { NewStockEntryView } from './NewStockEntryView';
import { PrintDocumentFooter, PrintDocumentHeader } from './PrintDocumentFrame';

interface SharedProps {
  state: ErpState;
  language: Language;
  orgId: string;
  branchId: string;
  actor: string;
  branding?: PharmacyBranding;
  permissions?: Set<PermissionId>;
  isSystemAdmin?: boolean;
  onUpdateState: (next: ErpState) => void;
  onNavigate?: (mod: ErpModuleId) => void;
}

export function PurchasingView({
  state,
  language,
  orgId,
  branchId,
  actor,
  branding,
  permissions,
  isSystemAdmin,
  onUpdateState,
}: SharedProps) {
  const isAr = language === 'ar';
  const org = state.organizations.find((o) => o.id === orgId);
  const suppliers = state.suppliers.filter((s) => s.orgId === orgId);
  const products = state.products.filter((p) => p.orgId === orgId);
  const purchases = state.purchases.filter((p) => p.orgId === orgId);

  const [purQuery, setPurQuery] = useState('');
  const [printPurId, setPrintPurId] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  return (
    <div className="space-y-5">
      <NewStockEntryView
        state={state}
        language={language}
        orgId={orgId}
        branchId={branchId}
        actor={actor}
        org={org}
        branding={branding}
        permissions={permissions}
        isSystemAdmin={isSystemAdmin}
        onUpdateState={onUpdateState}
      />
      {msg && <div className="text-xs font-medium text-[var(--accent)] px-1">{msg}</div>}

      {(() => {
        const pq = purQuery.trim().toLowerCase();
        const visiblePurchases = pq
          ? purchases.filter((p) => {
              const sup = suppliers.find((s) => s.id === p.supplierId)?.name ?? '';
              return p.invoiceNo.toLowerCase().includes(pq) || p.lotNumber.toLowerCase().includes(pq) || sup.toLowerCase().includes(pq);
            })
          : purchases;
        const printed = printPurId ? purchases.find((x) => x.id === printPurId) : null;
        return (
          <>
            <section className="surface-panel rounded-lg overflow-hidden">
              <div className="px-4 py-3 border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] flex flex-wrap items-center justify-between gap-2 text-sm font-semibold">
                <span>{isAr ? `فواتير المشتريات المرحلة (${visiblePurchases.length})` : `Posted Purchase Invoices (${visiblePurchases.length})`}</span>
                <div className="flex items-center gap-2 text-xs font-normal">
                  <input
                    type="search"
                    value={purQuery}
                    onChange={(e) => setPurQuery(e.target.value)}
                    placeholder={isAr ? 'بحث بالفاتورة أو المورد أو التشغيلة...' : 'Filter invoice, supplier, lot...'}
                    className="h-8 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface)] w-48"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      generateCsvDownload(
                        'purchase_invoices.csv',
                        ['Invoice No', 'Supplier', 'Product', 'Lot', 'Expiry', 'Qty (Base)', 'Purchase Unit', 'Purchase Qty', 'Total SDG', 'Method'],
                        visiblePurchases.map((pur) => [
                          pur.invoiceNo,
                          suppliers.find((s) => s.id === pur.supplierId)?.name ?? pur.supplierId,
                          products.find((p) => p.id === pur.productId)?.tradeNameEn ?? pur.productId,
                          pur.lotNumber,
                          pur.expiryDate,
                          pur.qty,
                          pur.unitName ?? '',
                          pur.purchaseUnitQty ?? pur.qty,
                          (pur.totalMinor / 100).toFixed(2),
                          pur.paymentMethod,
                        ])
                      )
                    }
                    className="h-8 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface)] font-medium flex items-center gap-1 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    CSV
                  </button>
                </div>
              </div>
              {visiblePurchases.length === 0 ? (
                <div className="p-6 text-sm text-[var(--text-muted)]">{isAr ? 'لا توجد فواتير مشتريات مطابقة.' : 'No matching purchase invoices.'}</div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-[var(--border-hairline)] text-[var(--text-muted)]">
                        <th className="py-2.5 px-4 text-start font-medium">{isAr ? 'رقم الفاتورة' : 'Invoice No'}</th>
                        <th className="py-2.5 px-4 text-start font-medium">{isAr ? 'المورد' : 'Supplier'}</th>
                        <th className="py-2.5 px-4 text-start font-medium">{isAr ? 'التشغيلة' : 'Lot / Expiry'}</th>
                        <th className="py-2.5 px-4 text-end font-medium">{isAr ? 'الكمية' : 'Qty'}</th>
                        <th className="py-2.5 px-4 text-end font-medium">{isAr ? 'الإجمالي' : 'Total'}</th>
                        <th className="py-2.5 px-4 text-end font-medium">{isAr ? 'إجراء' : 'Action'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-hairline)]">
                      {visiblePurchases.map((pur) => {
                        const isReturned = (state.purchaseReturns ?? []).some((r) => r.originalPurchaseId === pur.id);
                        const supName = suppliers.find((s) => s.id === pur.supplierId)?.name ?? pur.supplierId;
                        return (
                          <tr key={pur.id}>
                            <td className="py-2.5 px-4 font-mono font-semibold" dir="ltr">{pur.invoiceNo}</td>
                            <td className="py-2.5 px-4">{supName}</td>
                            <td className="py-2.5 px-4 font-mono text-[var(--text-secondary)]" dir="ltr">{pur.lotNumber} · {pur.expiryDate}</td>
                            <td className="py-2.5 px-4 font-mono tabular-nums text-end">
                              <div>{pur.purchaseUnitQty && pur.unitName && (pur.conversionFactor ?? 1) > 1 ? `${pur.purchaseUnitQty} ${pur.unitName}` : pur.qty}</div>
                              {pur.purchaseUnitQty && pur.unitName && (pur.conversionFactor ?? 1) > 1 && (
                                <div className="text-[10px] text-[var(--text-muted)]">({pur.qty} {isAr ? 'وحدة صغرى' : 'base'})</div>
                              )}
                            </td>
                            <td className="py-2.5 px-4 font-mono tabular-nums text-end font-semibold" dir="ltr">{formatMoneyMinor(pur.totalMinor)}</td>
                            <td className="py-2.5 px-4 text-end whitespace-nowrap space-x-3 rtl:space-x-reverse">
                              <button
                                type="button"
                                onClick={() => setPrintPurId(pur.id)}
                                className="inline-flex items-center gap-1 text-[var(--accent)] hover:underline cursor-pointer"
                              >
                                <Printer className="w-3.5 h-3.5" />
                                {isAr ? 'عرض' : 'View'}
                              </button>
                              {isReturned ? (
                                <span className="text-[11px] font-mono text-[#D97706]">{isAr ? 'مرتجع للمورد' : 'returned'}</span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    const res = await postPurchaseReturn(state, {
                                      orgId,
                                      branchId,
                                      actor,
                                      purchaseId: pur.id,
                                      reason: isAr ? 'مرتجع مشتريات للمورد' : 'Supplier purchase return',
                                    });
                                    if (res.ok) {
                                      onUpdateState(res.state);
                                      setMsg(isAr ? 'تم إرجاع فاتورة المشتريات وخصم التشغيلة وترحيل القيد العكسي.' : 'Purchase returned, batch deducted, and GL reversed.');
                                    } else {
                                      setMsg(res.error);
                                    }
                                  }}
                                  className="text-[#DC2626] hover:underline cursor-pointer"
                                >
                                  {isAr ? 'إرجاع' : 'Return'}
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {printed && (
              <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4" role="dialog" aria-modal="true" onClick={() => setPrintPurId(null)}>
                <div className="surface-panel rounded-lg max-w-lg w-full p-6 space-y-4 text-xs" onClick={(e) => e.stopPropagation()}>
                  <PrintDocumentHeader
                    branding={branding}
                    org={org}
                    language={language}
                    documentTitle={isAr ? 'سند استلام فاتورة مشتريات' : 'Purchase Receiving Voucher'}
                    referenceNo={printed.invoiceNo}
                    printDate={printed.createdAt.slice(0, 10)}
                    subtitle={printed.supplierInvoiceNo ? (isAr ? `فاتورة المورد: ${printed.supplierInvoiceNo}` : `Supplier Ref: ${printed.supplierInvoiceNo}`) : undefined}
                  />
                  <div className="flex items-center justify-end no-print">
                    <button type="button" onClick={() => setPrintPurId(null)} className="h-7 w-7 rounded border border-[var(--border-hairline)] flex items-center justify-center cursor-pointer" aria-label={isAr ? 'إغلاق' : 'Close'}><X className="w-3.5 h-3.5" /></button>
                  </div>
                  <div className="space-y-2">
                    <div className="flex justify-between"><span className="text-[var(--text-muted)]">{isAr ? 'المورد:' : 'Supplier:'}</span><span className="font-semibold">{suppliers.find((s) => s.id === printed.supplierId)?.name}</span></div>
                    <div className="flex justify-between"><span className="text-[var(--text-muted)]">{isAr ? 'الصنف:' : 'Medicine:'}</span><span className="font-semibold">{(() => { const p = products.find((x) => x.id === printed.productId); return p ? (isAr ? p.tradeNameAr : p.tradeNameEn) : printed.productId; })()}</span></div>
                    <div className="flex justify-between"><span className="text-[var(--text-muted)]">{isAr ? 'التشغيلة / الصلاحية:' : 'Lot / Expiry:'}</span><span className="font-mono" dir="ltr">{printed.lotNumber} · {printed.expiryDate}</span></div>
                    <div className="flex justify-between">
                      <span className="text-[var(--text-muted)]">{isAr ? 'الكمية × التكلفة:' : 'Qty × Unit Cost:'}</span>
                      <span className="font-mono" dir="ltr">
                        {printed.purchaseUnitQty && printed.unitName && (printed.conversionFactor ?? 1) > 1
                          ? `${printed.purchaseUnitQty} ${printed.unitName} (${printed.qty} base) × ${formatMoneyMinor(printed.purchaseUnitCostMinor ?? printed.unitCostMinor)}`
                          : `${printed.qty} × ${formatMoneyMinor(printed.unitCostMinor)}`}
                      </span>
                    </div>
                    {(printed.discountMinor ?? 0) > 0 && (
                      <div className="flex justify-between"><span className="text-[var(--text-muted)]">{isAr ? 'الخصم:' : 'Discount:'}</span><span className="font-mono" dir="ltr">{formatMoneyMinor(printed.discountMinor ?? 0)}</span></div>
                    )}
                    {(printed.additionalCostsMinor ?? 0) > 0 && (
                      <div className="flex justify-between"><span className="text-[var(--text-muted)]">{isAr ? 'مصاريف إضافية:' : 'Additional Costs:'}</span><span className="font-mono" dir="ltr">{formatMoneyMinor(printed.additionalCostsMinor ?? 0)}</span></div>
                    )}
                    <div className="flex justify-between"><span className="text-[var(--text-muted)]">{isAr ? 'طريقة الدفع:' : 'Payment:'}</span><span>{getPaymentMethodLabel(printed.paymentMethod, language)}</span></div>
                    <div className="flex justify-between border-t border-[var(--border-hairline)] pt-2 text-sm font-bold"><span>{isAr ? 'الإجمالي' : 'Total'}</span><span className="font-mono" dir="ltr">{formatMoneyMinor(printed.totalMinor)}</span></div>
                  </div>
                  <PrintDocumentFooter branding={branding} language={language} />
                  <div className="flex justify-end gap-2 no-print">
                    <button type="button" onClick={() => window.print()} className="h-8 px-3 rounded border border-[var(--border-hairline)] flex items-center gap-1.5 cursor-pointer"><Printer className="w-3.5 h-3.5" />{isAr ? 'طباعة' : 'Print'}</button>
                    <button type="button" onClick={() => setPrintPurId(null)} className="h-8 px-4 rounded bg-[var(--accent)] text-white dark:text-[#0B1117] font-semibold cursor-pointer">{isAr ? 'إغلاق' : 'Close'}</button>
                  </div>
                </div>
              </div>
            )}
          </>
        );
      })()}
    </div>
  );
}

export function AccountingView({ state, language, orgId, branchId, actor, onUpdateState }: SharedProps) {
  const isAr = language === 'ar';
  const accounts = state.accounts.filter((a) => a.orgId === orgId);
  const journals = state.journals.filter((j) => j.orgId === orgId);
  const [tab, setTab] = useState<'ledger' | 'coa'>('ledger');
  const [debitAcc, setDebitAcc] = useState(accounts[0]?.id ?? '');
  const [creditAcc, setCreditAcc] = useState(accounts[1]?.id ?? '');
  const [amount, setAmount] = useState('');
  const [desc, setDesc] = useState('');
  const [jeQuery, setJeQuery] = useState('');
  const [jeSourceFilter, setJeSourceFilter] = useState('all');
  const [newAcc, setNewAcc] = useState<{ code: string; nameAr: string; nameEn: string; type: 'asset' | 'liability' | 'equity' | 'revenue' | 'expense' }>({
    code: '',
    nameAr: '',
    nameEn: '',
    type: 'expense',
  });
  const [err, setErr] = useState<string | null>(null);

  const handleManualJournal = async (e: React.FormEvent) => {
    e.preventDefault();
    const minor = Math.round(Number(amount) * 100);
    if (!desc.trim() || minor <= 0 || debitAcc === creditAcc) {
      setErr(isAr ? 'تأكد من الوصف والمبلغ واختلاف حسابي المدين والدائن.' : 'Provide description, positive amount, and distinct debit/credit accounts.');
      return;
    }
    const res = await postBalancedJournal(state, {
      orgId,
      branchId,
      actor,
      description: desc.trim(),
      sourceType: 'manual',
      lines: [
        { accountId: debitAcc, debitMinor: minor, creditMinor: 0 },
        { accountId: creditAcc, debitMinor: 0, creditMinor: minor },
      ],
    });
    if (!res.ok) { setErr(res.error); return; }
    onUpdateState(res.state);
    setAmount('');
    setDesc('');
    setErr(null);
  };

  const handleReverse = async (journalId: string) => {
    const res = await reverseJournalEntry(state, { journalId, orgId, branchId, actor });
    if (res.ok) onUpdateState(res.state);
  };

  const [expDesc, setExpDesc] = useState('');
  const [expAmount, setExpAmount] = useState('');
  const [expMethod, setExpMethod] = useState<'cash' | 'bank'>('cash');

  const handleQuickExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await postExpenseVoucher(state, {
      orgId,
      branchId,
      actor,
      category: expDesc,
      amountMinor: Math.round(Number(expAmount) * 100),
      method: expMethod,
    });
    if (!res.ok) {
      setErr(res.error);
      return;
    }
    onUpdateState(res.state);
    setExpDesc('');
    setExpAmount('');
    setErr(null);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1 p-1 w-fit rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-xs">
          <button type="button" onClick={() => setTab('ledger')} className={`h-8 px-3 rounded cursor-pointer font-medium ${tab === 'ledger' ? 'bg-[var(--surface)] text-[var(--accent)] font-semibold' : 'text-[var(--text-secondary)]'}`}>
            {isAr ? `دفتر القيود اليومية (${journals.length})` : `Journal Ledger (${journals.length})`}
          </button>
          <button type="button" onClick={() => setTab('coa')} className={`h-8 px-3 rounded cursor-pointer font-medium ${tab === 'coa' ? 'bg-[var(--surface)] text-[var(--accent)] font-semibold' : 'text-[var(--text-secondary)]'}`}>
            {isAr ? `شجرة الحسابات (${accounts.length})` : `Chart of Accounts (${accounts.length})`}
          </button>
        </div>
        <button
          type="button"
          onClick={() => {
            if (tab === 'ledger') {
              generateCsvDownload(
                'journal_ledger.csv',
                ['Entry No', 'Date', 'Source', 'Status', 'Description'],
                journals.map((j) => [j.entryNo, j.date, j.sourceType, j.status, j.description])
              );
            } else {
              generateCsvDownload(
                'chart_of_accounts.csv',
                ['Code', 'Arabic Name', 'English Name', 'Type', 'Net Balance SDG'],
                accounts.map((a) => [a.code, a.nameAr, a.nameEn, a.type, (computeAccountBalanceMinor(state, a.id).netMinor / 100).toFixed(2)])
              );
            }
          }}
          className="h-9 px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface)] text-xs font-medium flex items-center gap-1.5 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          {isAr ? 'تصدير CSV' : 'Export CSV'}
        </button>
      </div>

      {/* Quick Operating Expense Voucher (5100) */}
      <form onSubmit={handleQuickExpense} className="surface-panel rounded-lg p-4 flex flex-wrap items-end gap-3 text-xs">
        <div className="space-y-1 flex-1 min-w-[200px]">
          <label className="block text-[var(--text-muted)]">{isAr ? 'سند صرف مصروف تشغيلي (حـ/ 5100)' : 'Quick Expense Voucher (GL 5100)'}</label>
          <input required value={expDesc} onChange={(e) => setExpDesc(e.target.value)} placeholder={isAr ? 'إيجار، كهرباء، رواتب، صيانة...' : 'Rent, electricity, salaries, maintenance...'} className="w-full h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]" />
        </div>
        <div className="space-y-1 w-32">
          <label className="block text-[var(--text-muted)]">{isAr ? 'المبلغ (SDG)' : 'Amount (SDG)'}</label>
          <input required type="number" step="0.01" min="0.01" value={expAmount} onChange={(e) => setExpAmount(e.target.value)} className="w-full h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-mono" dir="ltr" />
        </div>
        <select value={expMethod} onChange={(e) => setExpMethod(e.target.value as 'cash' | 'bank')} className="h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]">
          <option value="cash">{isAr ? 'كاش (1010)' : 'Cash (1010)'}</option>
          <option value="bank">{isAr ? 'بنكي (1020)' : 'Bank (1020)'}</option>
        </select>
        <button type="submit" className="h-9 px-4 rounded-md bg-[var(--accent)] text-white dark:text-[#0B1117] font-semibold cursor-pointer">
          {isAr ? 'صرف المصروف' : 'Post Expense'}
        </button>
      </form>

      <form onSubmit={handleManualJournal} className="surface-panel rounded-lg p-4 grid grid-cols-1 md:grid-cols-12 gap-3 text-xs items-end">
        <div className="md:col-span-3 space-y-1">
          <label className="block text-[var(--text-muted)]">{isAr ? 'مدين (Debit)' : 'Debit Account'}</label>
          <select value={debitAcc} onChange={(e) => setDebitAcc(e.target.value)} className="w-full h-9 px-2 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]">
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.code} — {isAr ? a.nameAr : a.nameEn}</option>)}
          </select>
        </div>
        <div className="md:col-span-3 space-y-1">
          <label className="block text-[var(--text-muted)]">{isAr ? 'دائن (Credit)' : 'Credit Account'}</label>
          <select value={creditAcc} onChange={(e) => setCreditAcc(e.target.value)} className="w-full h-9 px-2 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]">
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.code} — {isAr ? a.nameAr : a.nameEn}</option>)}
          </select>
        </div>
        <div className="md:col-span-2 space-y-1">
          <label className="block text-[var(--text-muted)]">{isAr ? 'المبلغ (SDG)' : 'Amount (SDG)'}</label>
          <input type="number" step="0.01" min="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} className="w-full h-9 px-2 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-mono" dir="ltr" />
        </div>
        <div className="md:col-span-2 space-y-1">
          <label className="block text-[var(--text-muted)]">{isAr ? 'البيان' : 'Description'}</label>
          <input value={desc} onChange={(e) => setDesc(e.target.value)} className="w-full h-9 px-2 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]" />
        </div>
        <button type="submit" className="md:col-span-2 h-9 rounded-md bg-[var(--accent)] text-white dark:text-[#0B1117] font-semibold cursor-pointer">
          {isAr ? 'ترحيل قيد' : 'Post Entry'}
        </button>
        {err && <div className="md:col-span-12 text-[#DC2626] font-medium">{err}</div>}
      </form>

      {tab === 'ledger' ? (() => {
        const jq = jeQuery.trim().toLowerCase();
        const filteredJournals = journals.filter((je) => {
          const matchSrc = jeSourceFilter === 'all' || je.sourceType === jeSourceFilter;
          const matchQ = !jq || je.entryNo.toLowerCase().includes(jq) || je.description.toLowerCase().includes(jq);
          return matchSrc && matchQ;
        });
        return (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <input
                type="search"
                value={jeQuery}
                onChange={(e) => setJeQuery(e.target.value)}
                placeholder={isAr ? 'بحث برقم القيد أو البيان...' : 'Search entry no or description...'}
                className="h-8 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface)] flex-1 min-w-[180px] max-w-xs"
              />
              <select
                value={jeSourceFilter}
                onChange={(e) => setJeSourceFilter(e.target.value)}
                className="h-8 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface)] font-mono"
                dir="ltr"
              >
                <option value="all">{isAr ? 'جميع المصادر' : 'All Sources'}</option>
                {(['opening', 'sale', 'purchase', 'cash', 'bank', 'manual', 'reversal'] as const).map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
              <span className="text-[var(--text-muted)] font-mono">{filteredJournals.length} / {journals.length}</span>
            </div>
            {filteredJournals.map((je) => (
              <section key={je.id} className="surface-panel rounded-lg overflow-hidden">
                <div className="px-4 py-2.5 border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div>
                    <span className="font-mono font-semibold me-2" dir="ltr">{je.entryNo}</span>
                    <span className="font-mono text-[11px] text-[var(--text-muted)] me-2" dir="ltr">[{je.sourceType}]</span>
                    <span className="text-[var(--text-secondary)]">{je.description}</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className={`font-mono ${je.status === 'reversed' ? 'text-[#D97706]' : 'text-[#16A34A]'}`}>
                      {je.status}
                    </span>
                    {je.status === 'posted' && je.sourceType !== 'reversal' && (
                      <button type="button" onClick={() => handleReverse(je.id)} className="inline-flex items-center gap-1 text-[var(--accent)] hover:underline cursor-pointer">
                        <RotateCcw className="w-3 h-3" />
                        {isAr ? 'قيد عكسي' : 'Reverse'}
                      </button>
                    )}
                  </div>
                </div>
                <table className="w-full text-xs">
                  <tbody className="divide-y divide-[var(--border-hairline)]">
                    {je.lines.map((line, idx) => {
                      const acc = state.accounts.find((a) => a.id === line.accountId);
                      return (
                        <tr key={idx}>
                          <td className="py-2 px-4 font-mono text-[var(--text-muted)] w-20" dir="ltr">{acc?.code}</td>
                          <td className="py-2 px-4">{acc ? (isAr ? acc.nameAr : acc.nameEn) : line.accountId}</td>
                          <td className="py-2 px-4 font-mono tabular-nums text-end w-40" dir="ltr">{line.debitMinor > 0 ? formatMoneyMinor(line.debitMinor) : '—'}</td>
                          <td className="py-2 px-4 font-mono tabular-nums text-end w-40" dir="ltr">{line.creditMinor > 0 ? formatMoneyMinor(line.creditMinor) : '—'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </section>
            ))}
          </div>
        );
      })() : (
        <div className="space-y-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const res = await addGlAccount(state, { orgId, branchId, actor, ...newAcc });
              if (!res.ok) { setErr(res.error); return; }
              onUpdateState(res.state);
              setNewAcc({ code: '', nameAr: '', nameEn: '', type: 'expense' });
              setErr(null);
            }}
            className="surface-panel rounded-lg p-4 flex flex-wrap items-end gap-2 text-xs"
          >
            <input required value={newAcc.code} onChange={(e) => setNewAcc({ ...newAcc, code: e.target.value })} placeholder={isAr ? 'الرمز (مثلاً 5200)' : 'Code (e.g. 5200)'} className="h-9 px-2.5 w-32 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-mono" dir="ltr" />
            <input required value={newAcc.nameAr} onChange={(e) => setNewAcc({ ...newAcc, nameAr: e.target.value })} placeholder={isAr ? 'اسم الحساب بالعربية *' : 'Arabic Name *'} className="h-9 px-2.5 flex-1 min-w-[140px] rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]" />
            <input value={newAcc.nameEn} onChange={(e) => setNewAcc({ ...newAcc, nameEn: e.target.value })} placeholder={isAr ? 'الاسم الإنجليزي' : 'English Name'} className="h-9 px-2.5 flex-1 min-w-[140px] rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]" />
            <select value={newAcc.type} onChange={(e) => setNewAcc({ ...newAcc, type: e.target.value as typeof newAcc.type })} className="h-9 px-2 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]">
              <option value="asset">{isAr ? 'أصل (Asset)' : 'Asset'}</option>
              <option value="liability">{isAr ? 'التزام (Liability)' : 'Liability'}</option>
              <option value="equity">{isAr ? 'ملكية (Equity)' : 'Equity'}</option>
              <option value="revenue">{isAr ? 'إيراد (Revenue)' : 'Revenue'}</option>
              <option value="expense">{isAr ? 'مصروف (Expense)' : 'Expense'}</option>
            </select>
            <button type="submit" className="h-9 px-4 rounded bg-[var(--accent)] text-white dark:text-[#0B1117] font-semibold cursor-pointer">
              {isAr ? 'إضافة حساب' : 'Add Account'}
            </button>
          </form>

          <section className="surface-panel rounded-lg overflow-hidden">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-[var(--text-muted)]">
                  <th className="py-2.5 px-4 text-start font-medium">{isAr ? 'الرمز' : 'Code'}</th>
                  <th className="py-2.5 px-4 text-start font-medium">{isAr ? 'الحساب' : 'Account'}</th>
                  <th className="py-2.5 px-4 text-start font-medium">{isAr ? 'النوع' : 'Type'}</th>
                  <th className="py-2.5 px-4 text-end font-medium">{isAr ? 'الرصيد الصافي' : 'Net Balance'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)]">
                {accounts.map((acc) => {
                  const bal = computeAccountBalanceMinor(state, acc.id);
                  return (
                    <tr key={acc.id}>
                      <td className="py-2.5 px-4 font-mono" dir="ltr">{acc.code}</td>
                      <td className="py-2.5 px-4 font-medium">{isAr ? acc.nameAr : acc.nameEn}</td>
                      <td className="py-2.5 px-4 font-mono text-[var(--text-muted)]">{acc.type}</td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-end font-semibold" dir="ltr">{formatMoneyMinor(bal.netMinor)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
        </div>
      )}
    </div>
  );
}

export function CashboxesView({
  state,
  language,
  orgId,
  branchId,
  actor,
  permissions,
  isSystemAdmin,
  onUpdateState,
}: SharedProps) {
  const isAr = language === 'ar';
  const canManage = isSystemAdmin || !permissions || permissions.has('cashboxes.manage');
  const allBoxes = state.cashboxes.filter((c) => c.orgId === orgId);
  const [showArchived, setShowArchived] = useState(false);
  const boxes = showArchived ? allBoxes : allBoxes.filter((c) => c.isActive !== false);
  const orgAccounts = state.accounts.filter((a) => a.orgId === orgId && a.type === 'asset');

  const [countedMap, setCountedMap] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [newNameAr, setNewNameAr] = useState('');
  const [newNameEn, setNewNameEn] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newGlId, setNewGlId] = useState('');
  const [newOpening, setNewOpening] = useState('');

  const [editingVault, setEditingVault] = useState<Cashbox | null>(null);
  const [editNameAr, setEditNameAr] = useState('');
  const [editNameEn, setEditNameEn] = useState('');
  const [editDesc, setEditDesc] = useState('');

  const [confirmVault, setConfirmVault] = useState<Cashbox | null>(null);
  const history = (state.shiftHistory ?? []).filter((h) => h.orgId === orgId);
  const archivedCount = allBoxes.filter((c) => c.isActive === false).length;

  const openEdit = (cb: Cashbox) => {
    setEditingVault(cb);
    setEditNameAr(resolveCashVaultDisplayName(state, cb, 'ar'));
    setEditNameEn(resolveCashVaultDisplayName(state, cb, 'en'));
    setEditDesc(cb.description ?? '');
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold">{isAr ? 'الخزن النقدية' : 'Cash Vaults'}</h2>
          <p className="text-xs text-[var(--text-muted)]">
            {isAr
              ? 'إدارة الخزنة الرئيسية والخزن الفرعية مع تتبع الأرصدة المستقلة وحسابات الأستاذ العام.'
              : 'Manage the Main Cash Vault and secondary vaults with independent GL balances.'}
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs">
          {archivedCount > 0 && (
            <button
              type="button"
              onClick={() => setShowArchived((v) => !v)}
              className="h-9 px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface)] font-medium cursor-pointer"
            >
              {showArchived
                ? isAr ? 'إخفاء المؤرشفة' : 'Hide Archived'
                : isAr ? `إظهار المؤرشفة (${archivedCount})` : `Show Archived (${archivedCount})`}
            </button>
          )}
          {canManage && (
            <button
              type="button"
              onClick={() => setShowAddModal(true)}
              className="h-9 px-4 rounded-md bg-[var(--accent)] text-white dark:text-[#0B1117] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              {isAr ? 'إضافة خزنة جديدة' : 'Add New Cash Vault'}
            </button>
          )}
        </div>
      </div>

      {msg && (
        <div className={`text-xs font-medium px-3 py-2 rounded border ${msg.ok ? 'border-[#16A34A]/40 bg-[#16A34A]/5 text-[#16A34A]' : 'border-[#DC2626]/40 bg-[#DC2626]/5 text-[#DC2626]'}`}>
          {msg.text}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {boxes.map((cb) => {
          const bal = computeAccountBalanceMinor(state, cb.glAccountId);
          const isPrimary = isPrimaryCashVault(state, cb);
          const isInactive = cb.isActive === false;
          const glAcc = state.accounts.find((a) => a.id === cb.glAccountId);
          const displayName = resolveCashVaultDisplayName(state, cb, language);
          return (
            <div key={cb.id} className={`surface-panel rounded-lg p-5 space-y-3 ${isInactive ? 'opacity-70' : ''}`}>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
                <div className="flex items-center gap-2">
                  <span className={`font-semibold ${isPrimary ? 'text-[var(--accent)]' : 'text-[var(--text-secondary)]'}`}>
                    {isPrimary
                      ? isAr ? 'الخزنة الرئيسية' : 'Main Cash Vault'
                      : isAr ? 'خزنة نقدية' : 'Cash Vault'}
                  </span>
                  {glAcc && (
                    <span className="font-mono text-[11px]" dir="ltr">GL {glAcc.code}</span>
                  )}
                  {isInactive && (
                    <span className="text-[11px] font-semibold text-[#D97706]">
                      {isAr ? 'مؤرشفة' : 'Archived'}
                    </span>
                  )}
                </div>
                <span className={`font-mono ${cb.isShiftOpen ? 'text-[#16A34A]' : 'text-[#D97706]'}`}>
                  {cb.isShiftOpen ? (isAr ? 'وردية مفتوحة' : 'Shift Open') : (isAr ? 'وردية مغلقة' : 'Shift Closed')}
                </span>
              </div>

              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="text-base font-semibold truncate">{displayName}</h3>
                  {cb.description && (
                    <p className="text-[11px] text-[var(--text-muted)] mt-0.5">{cb.description}</p>
                  )}
                </div>
                {canManage && (
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEdit(cb)}
                      className="h-7 px-2 rounded border border-[var(--border-hairline)] hover:bg-[var(--surface-subtle)] inline-flex items-center gap-1 text-[11px] cursor-pointer"
                      title={isAr ? 'تعديل الخزنة' : 'Edit Vault'}
                    >
                      <Pencil className="w-3 h-3" />
                      {isAr ? 'تعديل' : 'Edit'}
                    </button>
                    {isInactive ? (
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await deleteOrDeactivateCashVault(state, {
                            orgId,
                            branchId,
                            actor,
                            vaultId: cb.id,
                            mode: 'reactivate',
                          });
                          if (!res.ok) {
                            setMsg({ ok: false, text: res.error });
                            return;
                          }
                          onUpdateState(res.state);
                          setMsg({ ok: true, text: isAr ? 'تمت إعادة تفعيل الخزنة.' : 'Cash vault reactivated.' });
                        }}
                        className="h-7 px-2 rounded border border-[#16A34A]/40 text-[#16A34A] inline-flex items-center gap-1 text-[11px] cursor-pointer"
                      >
                        {isAr ? 'تفعيل' : 'Restore'}
                      </button>
                    ) : !isPrimary ? (
                      <button
                        type="button"
                        onClick={() => setConfirmVault(cb)}
                        className="h-7 px-2 rounded border border-[var(--border-hairline)] text-[#DC2626] hover:bg-[#DC2626]/5 inline-flex items-center gap-1 text-[11px] cursor-pointer"
                        title={isAr ? 'حذف أو أرشفة' : 'Delete / Archive'}
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    ) : null}
                  </div>
                )}
              </div>

              <div className="text-2xl font-bold font-mono tabular-nums text-[var(--accent)]" dir="ltr">
                {formatMoneyMinor(bal.netMinor)}
              </div>

              {!isInactive && (
                cb.isShiftOpen ? (
                  <div className="flex items-center gap-2 pt-2 border-t border-[var(--border-hairline)] text-xs">
                    <input
                      type="number"
                      step="0.01"
                      placeholder={isAr ? 'الرصيد الفعلي المعدود (SDG)' : 'Counted Cash (SDG)'}
                      value={countedMap[cb.id] ?? ''}
                      onChange={(e) => setCountedMap({ ...countedMap, [cb.id]: e.target.value })}
                      className="h-9 px-2.5 flex-1 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-mono"
                      dir="ltr"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        const raw = (countedMap[cb.id] ?? '').trim();
                        const val = raw !== '' ? Number(raw) : bal.netMinor / 100;
                        if (!Number.isFinite(val) || val < 0) {
                          setMsg({ ok: false, text: isAr ? 'يرجى إدخال مبلغ فعلي صالح (صفر أو أكبر).' : 'Enter a valid non-negative counted cash amount.' });
                          return;
                        }
                        const res = await closeAndReconcileShift(state, {
                          orgId,
                          branchId,
                          cashboxId: cb.id,
                          countedMinor: Math.round(val * 100),
                          actor,
                        });
                        if (res.ok) {
                          onUpdateState(res.state);
                          setMsg({ ok: true, text: isAr ? 'تمت مطابقة الوردية وإغلاقها وترحيل أي فرق تلقائياً.' : 'Shift reconciled & closed; variance journal posted if non-zero.' });
                          setCountedMap({ ...countedMap, [cb.id]: '' });
                        } else {
                          setMsg({ ok: false, text: res.error });
                        }
                      }}
                      className="h-9 px-3 rounded bg-[var(--accent)] text-white dark:text-[#0B1117] font-semibold cursor-pointer whitespace-nowrap"
                    >
                      {isAr ? 'مطابقة وإغلاق' : 'Reconcile & Close'}
                    </button>
                  </div>
                ) : (
                  <div className="pt-2 border-t border-[var(--border-hairline)]">
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await toggleCashboxShift(state, { orgId, branchId, actor, cashboxId: cb.id, open: true });
                        if (res.ok) {
                          onUpdateState(res.state);
                          setMsg({ ok: true, text: isAr ? 'تم فتح وردية جديدة للخزنة.' : 'New vault shift opened.' });
                        } else {
                          setMsg({ ok: false, text: res.error });
                        }
                      }}
                      className="w-full h-9 rounded bg-[var(--accent)] text-white dark:text-[#0B1117] text-xs font-semibold cursor-pointer"
                    >
                      {isAr ? 'فتح وردية جديدة' : 'Open New Shift'}
                    </button>
                  </div>
                )
              )}
            </div>
          );
        })}
      </div>

      {history.length > 0 && (
        <section className="surface-panel rounded-lg overflow-hidden">
          <div className="px-4 py-2.5 border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-xs font-semibold">
            {isAr ? 'سجل مطابقة الورديات' : 'Shift Reconciliation Log'}
          </div>
          <table className="w-full text-xs border-collapse">
            <tbody className="divide-y divide-[var(--border-hairline)]">
              {history.map((h) => (
                <tr key={h.id}>
                  <td className="py-2 px-4 font-mono" dir="ltr">{h.closedAt.slice(0, 19).replace('T', ' ')}</td>
                  <td className="py-2 px-4 font-mono tabular-nums" dir="ltr">{formatMoneyMinor(h.expectedMinor)}</td>
                  <td className="py-2 px-4 font-mono tabular-nums" dir="ltr">{formatMoneyMinor(h.countedMinor)}</td>
                  <td className={`py-2 px-4 font-mono tabular-nums text-end font-semibold ${h.varianceMinor === 0 ? 'text-[#16A34A]' : 'text-[#D97706]'}`} dir="ltr">
                    Δ {formatMoneyMinor(h.varianceMinor)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4" role="dialog" aria-modal="true" onClick={() => setShowAddModal(false)}>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const openingMinor = newOpening.trim() ? Math.round(Number(newOpening) * 100) : 0;
              const res = await addCashVault(state, {
                orgId,
                branchId,
                actor,
                nameAr: newNameAr,
                nameEn: newNameEn || newNameAr,
                description: newDesc,
                glAccountId: newGlId || undefined,
                openingBalanceMinor: openingMinor,
              });
              if (!res.ok) {
                setMsg({ ok: false, text: res.error });
                return;
              }
              onUpdateState(res.state);
              setShowAddModal(false);
              setNewNameAr('');
              setNewNameEn('');
              setNewDesc('');
              setNewGlId('');
              setNewOpening('');
              setMsg({ ok: true, text: isAr ? 'تمت إضافة الخزنة الجديدة بنجاح.' : 'New cash vault created.' });
            }}
            className="surface-panel rounded-lg max-w-md w-full p-5 space-y-3 text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[var(--border-hairline)] pb-2.5">
              <h3 className="text-sm font-bold">{isAr ? 'إضافة خزنة جديدة' : 'Add New Cash Vault'}</h3>
              <button type="button" onClick={() => setShowAddModal(false)} className="h-7 w-7 rounded border border-[var(--border-hairline)] flex items-center justify-center cursor-pointer"><X className="w-3.5 h-3.5" /></button>
            </div>
            <div className="space-y-1">
              <label className="block text-[var(--text-muted)]">{isAr ? 'اسم الخزنة (عربي) *' : 'Vault Name (Arabic) *'}</label>
              <input required value={newNameAr} onChange={(e) => setNewNameAr(e.target.value)} placeholder={isAr ? 'مثال: خزنة الاحتياط / خزنة المساء' : 'e.g. Reserve Cash Vault'} className="w-full h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]" />
            </div>
            <div className="space-y-1">
              <label className="block text-[var(--text-muted)]">{isAr ? 'الاسم بالإنجليزية' : 'Vault Name (English)'}</label>
              <input value={newNameEn} onChange={(e) => setNewNameEn(e.target.value)} placeholder="Reserve Vault" className="w-full h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]" dir="ltr" />
            </div>
            <div className="space-y-1">
              <label className="block text-[var(--text-muted)]">{isAr ? 'وصف اختياري' : 'Description (optional)'}</label>
              <input value={newDesc} onChange={(e) => setNewDesc(e.target.value)} className="w-full h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]" />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="block text-[var(--text-muted)]">{isAr ? 'حساب الأستاذ العام (اختياري)' : 'GL Account (optional)'}</label>
                <select value={newGlId} onChange={(e) => setNewGlId(e.target.value)} className="w-full h-9 px-2 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]">
                  <option value="">{isAr ? 'إنشاء حساب مستقل تلقائياً' : 'Auto-create independent GL'}</option>
                  {orgAccounts.map((a) => (
                    <option key={a.id} value={a.id}>{a.code} — {isAr ? a.nameAr : a.nameEn}</option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="block text-[var(--text-muted)]">{isAr ? 'الرصيد الافتتاحي (SDG)' : 'Opening Balance (SDG)'}</label>
                <input type="number" min="0" step="0.01" value={newOpening} onChange={(e) => setNewOpening(e.target.value)} placeholder="0.00" className="w-full h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-mono" dir="ltr" />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowAddModal(false)} className="h-8 px-3 rounded border border-[var(--border-hairline)] cursor-pointer">{isAr ? 'إلغاء' : 'Cancel'}</button>
              <button type="submit" className="h-8 px-4 rounded bg-[var(--accent)] text-white dark:text-[#0B1117] font-semibold cursor-pointer">{isAr ? 'حفظ الخزنة' : 'Create Vault'}</button>
            </div>
          </form>
        </div>
      )}

      {editingVault && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4" role="dialog" aria-modal="true" onClick={() => setEditingVault(null)}>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const res = await updateCashVault(state, {
                orgId,
                branchId,
                actor,
                vaultId: editingVault.id,
                nameAr: editNameAr,
                nameEn: editNameEn,
                description: editDesc,
              });
              if (!res.ok) {
                setMsg({ ok: false, text: res.error });
                return;
              }
              onUpdateState(res.state);
              setEditingVault(null);
              setMsg({ ok: true, text: isAr ? 'تم تحديث بيانات الخزنة.' : 'Cash vault updated.' });
            }}
            className="surface-panel rounded-lg max-w-md w-full p-5 space-y-3 text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[var(--border-hairline)] pb-2.5">
              <h3 className="text-sm font-bold">{isAr ? 'تعديل بيانات الخزنة' : 'Edit Cash Vault'}</h3>
              <button type="button" onClick={() => setEditingVault(null)} className="h-7 w-7 rounded border border-[var(--border-hairline)] flex items-center justify-center cursor-pointer"><X className="w-3.5 h-3.5" /></button>
            </div>
            <div className="space-y-1">
              <label className="block text-[var(--text-muted)]">{isAr ? 'اسم الخزنة (عربي) *' : 'Vault Name (Arabic) *'}</label>
              <input required value={editNameAr} onChange={(e) => setEditNameAr(e.target.value)} className="w-full h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]" />
            </div>
            <div className="space-y-1">
              <label className="block text-[var(--text-muted)]">{isAr ? 'الاسم بالإنجليزية' : 'Vault Name (English)'}</label>
              <input value={editNameEn} onChange={(e) => setEditNameEn(e.target.value)} className="w-full h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]" dir="ltr" />
            </div>
            <div className="space-y-1">
              <label className="block text-[var(--text-muted)]">{isAr ? 'الوصف' : 'Description'}</label>
              <input value={editDesc} onChange={(e) => setEditDesc(e.target.value)} className="w-full h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditingVault(null)} className="h-8 px-3 rounded border border-[var(--border-hairline)] cursor-pointer">{isAr ? 'إلغاء' : 'Cancel'}</button>
              <button type="submit" className="h-8 px-4 rounded bg-[var(--accent)] text-white dark:text-[#0B1117] font-semibold cursor-pointer">{isAr ? 'حفظ التعديلات' : 'Save Changes'}</button>
            </div>
          </form>
        </div>
      )}

      {confirmVault && (() => {
        const linked = hasCashVaultTransactions(state, confirmVault.id);
        return (
          <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4" role="dialog" aria-modal="true" onClick={() => setConfirmVault(null)}>
            <div className="surface-panel rounded-lg max-w-md w-full p-5 space-y-3 text-xs" onClick={(e) => e.stopPropagation()}>
              <h3 className="text-sm font-bold text-[#DC2626]">
                {linked
                  ? isAr ? 'تعذر الحذف النهائي — أرشفة الخزنة' : 'Cannot Delete — Archive Vault'
                  : isAr ? 'تأكيد حذف الخزنة' : 'Confirm Delete Vault'}
              </h3>
              <p className="text-[var(--text-secondary)]">
                {linked
                  ? isAr
                    ? `الخزنة "${resolveCashVaultDisplayName(state, confirmVault, language)}" مرتبطة بحركات مالية أو ورديات سابقة. حفاظاً على السجلات المحاسبية لا يمكن حذفها نهائياً، ولكن يمكنك إيقافها وأرشفتها بأمان.`
                    : `Vault "${resolveCashVaultDisplayName(state, confirmVault, language)}" has recorded transactions or shift history. To preserve accounting integrity it cannot be permanently deleted, only archived.`
                  : isAr
                    ? `هل أنت متأكد من حذف الخزنة "${resolveCashVaultDisplayName(state, confirmVault, language)}"؟ لا توجد حركات مالية مرتبطة بها.`
                    : `Permanently delete unlinked vault "${resolveCashVaultDisplayName(state, confirmVault, language)}"?`}
              </p>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setConfirmVault(null)} className="h-8 px-3 rounded border border-[var(--border-hairline)] cursor-pointer">{isAr ? 'إلغاء' : 'Cancel'}</button>
                {linked ? (
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await deleteOrDeactivateCashVault(state, { orgId, branchId, actor, vaultId: confirmVault.id, mode: 'deactivate' });
                      if (!res.ok) { setMsg({ ok: false, text: res.error }); return; }
                      onUpdateState(res.state);
                      setConfirmVault(null);
                      setMsg({ ok: true, text: isAr ? 'تمت أرشفة الخزنة مع حفظ كامل سجلاتها.' : 'Cash vault archived with full history preserved.' });
                    }}
                    className="h-8 px-4 rounded bg-[#D97706] text-white font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Archive className="w-3.5 h-3.5" />
                    {isAr ? 'إيقاف / أرشفة' : 'Archive Vault'}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await deleteOrDeactivateCashVault(state, { orgId, branchId, actor, vaultId: confirmVault.id, mode: 'delete' });
                      if (!res.ok) { setMsg({ ok: false, text: res.error }); return; }
                      onUpdateState(res.state);
                      setConfirmVault(null);
                      setMsg({ ok: true, text: isAr ? 'تم حذف الخزنة بنجاح.' : 'Cash vault deleted.' });
                    }}
                    className="h-8 px-4 rounded bg-[#DC2626] text-white font-semibold cursor-pointer"
                  >
                    {isAr ? 'حذف نهائي' : 'Delete'}
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}

export function BanksView({
  state,
  language,
  orgId,
  branchId,
  actor,
  permissions,
  isSystemAdmin = false,
  onUpdateState,
}: SharedProps) {
  const isAr = language === 'ar';
  const permArray = permissions ? Array.from(permissions) : [];
  const canEdit = isSystemAdmin || !permissions || permissions.has('banks.edit');
  const canDeactivate = isSystemAdmin || !permissions || permissions.has('banks.deactivate');
  const canDelete = isSystemAdmin || !permissions || permissions.has('banks.delete');

  const banks = state.banks.filter((b) => b.orgId === orgId);
  const bankGl = findAccountByCode(state, orgId, '1020');
  const bankBal = computeAccountBalanceMinor(state, bankGl).netMinor;
  const rates = state.exchangeRates ?? [
    { currency: 'USD' as const, rateToSdg: 2550, updatedAt: '' },
    { currency: 'SAR' as const, rateToSdg: 680, updatedAt: '' },
  ];
  const [rateDraft, setRateDraft] = useState<Record<string, string>>({});
  const [trfDir, setTrfDir] = useState<'cash_to_bank' | 'bank_to_cash'>('cash_to_bank');
  const [trfBankId, setTrfBankId] = useState('');
  const [trfAmount, setTrfAmount] = useState('');
  const [trfRef, setTrfRef] = useState('');
  const [trfNote, setTrfNote] = useState('');

  // Add form state
  const [bankName, setBankName] = useState('');
  const [acctHolder, setAcctHolder] = useState('');
  const [acctNo, setAcctNo] = useState('');
  const [appType, setAppType] = useState<BankPaymentAppType>('bankak');
  const [acctDesc, setAcctDesc] = useState('');
  const [acctCur, setAcctCur] = useState<'SDG' | 'USD' | 'SAR'>('SDG');

  // Edit modal state
  const [editingBank, setEditingBank] = useState<BankAccount | null>(null);
  const [editDraft, setEditDraft] = useState<{
    bankName: string;
    accountHolderName: string;
    accountNumber: string;
    paymentAppType: BankPaymentAppType;
    description: string;
    currency: 'SDG' | 'USD' | 'SAR';
    isActive: boolean;
  }>({
    bankName: '',
    accountHolderName: '',
    accountNumber: '',
    paymentAppType: 'bank',
    description: '',
    currency: 'SDG',
    isActive: true,
  });

  // Delete / Archive confirmation modal
  const [confirmBank, setConfirmBank] = useState<BankAccount | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const treasuryVouchers = (state.vouchers ?? []).filter(
    (v) => v.orgId === orgId && (v.type === 'cash_to_bank' || v.type === 'bank_to_cash'),
  );
  const activeBanks = banks.filter((b) => b.isActive !== false);

  const openEdit = (b: BankAccount) => {
    setEditingBank(b);
    setEditDraft({
      bankName: b.bankName,
      accountHolderName: b.accountHolderName ?? '',
      accountNumber: b.accountNumber,
      paymentAppType: b.paymentAppType ?? 'bank',
      description: b.description ?? '',
      currency: b.currency,
      isActive: b.isActive !== false,
    });
    setMsg(null);
  };

  const confirmRefs = confirmBank ? countBankAccountReferences(state, orgId, confirmBank.id) : null;

  return (
    <div className="space-y-5">
      {/* Add Bank / Payment App Form */}
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const res = await addBankAccount(state, {
            orgId,
            branchId,
            actor,
            bankName,
            accountNumber: acctNo,
            accountHolderName: acctHolder,
            paymentAppType: appType,
            description: acctDesc,
            currency: acctCur,
          });
          if (!res.ok) {
            setMsg({ ok: false, text: res.error });
            return;
          }
          onUpdateState(res.state);
          setBankName('');
          setAcctHolder('');
          setAcctNo('');
          setAcctDesc('');
          setMsg({ ok: true, text: isAr ? 'تمت إضافة الحساب البنكي / تطبيق الدفع بنجاح.' : 'Bank account / payment app added.' });
        }}
        className="surface-panel rounded-lg p-5 space-y-4 text-xs"
      >
        <div className="border-b border-[var(--border-hairline)] pb-2">
          <h3 className="text-sm font-bold">{isAr ? 'إضافة حساب بنكي أو تطبيق دفع' : 'Add Bank Account or Payment App'}</h3>
          <p className="text-[11px] text-[var(--text-muted)]">
            {isAr
              ? 'أدخل اسم التطبيق (مثل بنكك أو أوكاش) واسم صاحب الحساب بدقة لتظهر في جميع التقارير المالية.'
              : 'Enter the exact app/bank name and account holder name so reports display accurate payment records.'}
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          <FormField id="bk-type" label={isAr ? 'نوع الحساب / تطبيق الدفع' : 'Payment App Type'} required>
            <select
              id="bk-type"
              value={appType}
              onChange={(e) => setAppType(e.target.value as BankPaymentAppType)}
              className="h-9 w-full px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]"
            >
              <option value="bankak">{isAr ? 'بنكك (Bankak)' : 'Bankak'}</option>
              <option value="ocash">{isAr ? 'أوكاش (O-Cash)' : 'O-Cash'}</option>
              <option value="bank">{isAr ? 'حساب بنكي تقليدي' : 'Bank Account'}</option>
              <option value="custom">{isAr ? 'تطبيق دفع آخر' : 'Custom Payment App'}</option>
            </select>
          </FormField>
          <FormField id="bk-name" label={isAr ? 'اسم البنك / التطبيق' : 'Bank / App Name'} required>
            <input
              id="bk-name"
              required
              value={bankName}
              onChange={(e) => setBankName(e.target.value)}
              placeholder={isAr ? 'مثال: بنكك — بنك الخرطوم' : 'e.g. Bankak — Bank of Khartoum'}
              className="h-9 w-full px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]"
            />
          </FormField>
          <FormField id="bk-holder" label={isAr ? 'اسم صاحب الحساب' : 'Account Holder Name'} hint={isAr ? 'يظهر في تقارير التدقيق والمطابقة' : 'Shown in reconciliation reports'}>
            <input
              id="bk-holder"
              value={acctHolder}
              onChange={(e) => setAcctHolder(e.target.value)}
              placeholder={isAr ? 'الاسم الرباعي أو اسم الصيدلية' : 'Registered account holder name'}
              className="h-9 w-full px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]"
            />
          </FormField>
          <FormField id="bk-no" label={isAr ? 'رقم الحساب / المعرّف' : 'Account No / Wallet ID'} required>
            <input
              id="bk-no"
              required
              value={acctNo}
              onChange={(e) => setAcctNo(e.target.value)}
              placeholder={isAr ? 'مثال: 0123456789' : 'e.g. 0123456789'}
              className="h-9 w-full px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-mono"
              dir="ltr"
            />
          </FormField>
          <FormField id="bk-cur" label={isAr ? 'العملة' : 'Currency'} required>
            <select
              id="bk-cur"
              value={acctCur}
              onChange={(e) => setAcctCur(e.target.value as 'SDG' | 'USD' | 'SAR')}
              className="h-9 w-full px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]"
            >
              <option value="SDG">SDG — {isAr ? 'جنيه سوداني' : 'Sudanese Pound'}</option>
              <option value="USD">USD</option>
              <option value="SAR">SAR</option>
            </select>
          </FormField>
          <FormField id="bk-desc" label={isAr ? 'ملاحظات / وصف الاستخدام' : 'Description / Notes'}>
            <input
              id="bk-desc"
              value={acctDesc}
              onChange={(e) => setAcctDesc(e.target.value)}
              placeholder={isAr ? 'مثال: حساب التحصيل الرئيسي للكاشير' : 'e.g. Main POS collection account'}
              className="h-9 w-full px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]"
            />
          </FormField>
        </div>
        <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--border-hairline)]">
          {msg ? (
            <span className={`font-medium ${msg.ok ? 'text-[#16A34A]' : 'text-[#DC2626]'}`}>{msg.text}</span>
          ) : (
            <span />
          )}
          <button type="submit" className="h-9 px-5 rounded bg-[var(--accent)] text-white dark:text-[#0B1117] font-semibold flex items-center gap-1.5 cursor-pointer">
            <Plus className="w-3.5 h-3.5" />
            {isAr ? 'إضافة الحساب' : 'Add Account'}
          </button>
        </div>
      </form>

      {/* Bank Accounts Table */}
      <section className="surface-panel rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] flex flex-wrap justify-between items-center gap-2 text-xs">
          <span className="font-semibold text-sm">
            {isAr ? `الحسابات البنكية وتطبيقات الدفع (${banks.length})` : `Bank Accounts & Payment Apps (${banks.length})`}
          </span>
          <span className="font-mono tabular-nums font-semibold" dir="ltr">
            GL 1020: {formatMoneyMinor(bankBal)}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)]/50 text-[var(--text-muted)]">
                <th className="py-2.5 px-4 text-start font-medium">{isAr ? 'البنك / التطبيق' : 'Bank / App'}</th>
                <th className="py-2.5 px-4 text-start font-medium">{isAr ? 'صاحب الحساب' : 'Account Holder'}</th>
                <th className="py-2.5 px-4 text-start font-medium">{isAr ? 'رقم الحساب' : 'Account No'}</th>
                <th className="py-2.5 px-4 text-start font-medium">{isAr ? 'العملة' : 'Currency'}</th>
                <th className="py-2.5 px-4 text-start font-medium">{isAr ? 'المعاملات المرتبطة' : 'Linked Tx'}</th>
                <th className="py-2.5 px-4 text-start font-medium">{isAr ? 'الحالة' : 'Status'}</th>
                <th className="py-2.5 px-4 text-end font-medium">{isAr ? 'إجراءات' : 'Actions'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-hairline)]">
              {banks.map((b) => {
                const active = b.isActive !== false;
                const refs = countBankAccountReferences(state, orgId, b.id);
                return (
                  <tr key={b.id} className={!active ? 'opacity-70 bg-[var(--surface-subtle)]/40' : ''}>
                    <td className="py-3 px-4">
                      <div className="font-semibold">{formatBankAppLabel(b, null, language)}</div>
                      <div className="text-[10px] text-[var(--text-muted)]">
                        {getBankAppTypeLabel(b.paymentAppType, language)}
                        {b.description ? ` · ${b.description}` : ''}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-[var(--text-secondary)]">{b.accountHolderName || '—'}</td>
                    <td className="py-3 px-4 font-mono text-[var(--text-secondary)]" dir="ltr">{b.accountNumber}</td>
                    <td className="py-3 px-4 font-mono">{b.currency}</td>
                    <td className="py-3 px-4 font-mono tabular-nums">{refs.total}</td>
                    <td className="py-3 px-4">
                      <span className={`font-semibold ${active ? 'text-[#16A34A]' : 'text-[var(--text-muted)]'}`}>
                        {active ? (isAr ? 'نشط' : 'Active') : (isAr ? 'مؤرشف / معطل' : 'Archived')}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-end whitespace-nowrap space-x-1.5 rtl:space-x-reverse">
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => openEdit(b)}
                          className="h-7 px-2 rounded border border-[var(--border-hairline)] hover:bg-[var(--surface-subtle)] inline-flex items-center gap-1 text-[11px] font-medium cursor-pointer"
                        >
                          <Pencil className="w-3 h-3" />
                          {isAr ? 'تعديل' : 'Edit'}
                        </button>
                      )}
                      {canDeactivate && (
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await toggleBankAccountStatus(state, {
                              orgId,
                              branchId,
                              actor,
                              bankId: b.id,
                              isActive: !active,
                              callerPermissions: permArray,
                              isSystemAdmin,
                            });
                            if (!res.ok) {
                              setMsg({ ok: false, text: res.error });
                              return;
                            }
                            onUpdateState(res.state);
                            setMsg({
                              ok: true,
                              text: active
                                ? isAr
                                  ? 'تم تعطيل/أرشفة الحساب ولن يظهر في المدفوعات الجديدة مع بقاء التاريخ محفوظاً.'
                                  : 'Bank account archived. Historical transactions preserved.'
                                : isAr
                                  ? 'تم إعادة تفعيل الحساب البنكي.'
                                  : 'Bank account reactivated.',
                            });
                          }}
                          className="h-7 px-2 rounded border border-[var(--border-hairline)] hover:bg-[var(--surface-subtle)] inline-flex items-center gap-1 text-[11px] font-medium cursor-pointer"
                        >
                          <Archive className="w-3 h-3" />
                          {active ? (isAr ? 'أرشفة' : 'Archive') : (isAr ? 'تفعيل' : 'Activate')}
                        </button>
                      )}
                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => { setConfirmBank(b); setMsg(null); }}
                          className="h-7 px-2 rounded border border-[#DC2626]/35 text-[#DC2626] hover:bg-[#DC2626]/10 inline-flex items-center gap-1 text-[11px] font-medium cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                          {isAr ? 'حذف' : 'Delete'}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Edit Bank Modal */}
      {editingBank && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const res = await updateBankAccount(state, {
                orgId,
                branchId,
                actor,
                bankId: editingBank.id,
                ...editDraft,
                callerPermissions: permArray,
                isSystemAdmin,
              });
              if (!res.ok) {
                setMsg({ ok: false, text: res.error });
                return;
              }
              onUpdateState(res.state);
              setEditingBank(null);
              setMsg({ ok: true, text: isAr ? 'تم تحديث بيانات الحساب البنكي وتسجيل العملية في سجل التدقيق.' : 'Bank account updated and logged.' });
            }}
            className="surface-panel rounded-xl max-w-lg w-full p-5 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between border-b border-[var(--border-hairline)] pb-2.5">
              <h3 className="text-sm font-bold">{isAr ? 'تعديل بيانات الحساب البنكي' : 'Edit Bank Account'}</h3>
              <button type="button" onClick={() => setEditingBank(null)} className="p-1 rounded hover:bg-[var(--surface-subtle)] cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <FormField label={isAr ? 'نوع الحساب / التطبيق' : 'Payment App Type'} required>
                <select
                  value={editDraft.paymentAppType}
                  onChange={(e) => setEditDraft({ ...editDraft, paymentAppType: e.target.value as BankPaymentAppType })}
                  className="h-9 w-full px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]"
                >
                  <option value="bankak">{isAr ? 'بنكك (Bankak)' : 'Bankak'}</option>
                  <option value="ocash">{isAr ? 'أوكاش (O-Cash)' : 'O-Cash'}</option>
                  <option value="bank">{isAr ? 'حساب بنكي' : 'Bank Account'}</option>
                  <option value="custom">{isAr ? 'تطبيق دفع آخر' : 'Custom App'}</option>
                </select>
              </FormField>
              <FormField label={isAr ? 'اسم البنك / التطبيق' : 'Bank / App Name'} required>
                <input
                  required
                  value={editDraft.bankName}
                  onChange={(e) => setEditDraft({ ...editDraft, bankName: e.target.value })}
                  className="h-9 w-full px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]"
                />
              </FormField>
              <FormField label={isAr ? 'اسم صاحب الحساب' : 'Account Holder Name'}>
                <input
                  value={editDraft.accountHolderName}
                  onChange={(e) => setEditDraft({ ...editDraft, accountHolderName: e.target.value })}
                  className="h-9 w-full px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]"
                />
              </FormField>
              <FormField label={isAr ? 'رقم الحساب / المعرّف' : 'Account Number'} required>
                <input
                  required
                  value={editDraft.accountNumber}
                  onChange={(e) => setEditDraft({ ...editDraft, accountNumber: e.target.value })}
                  className="h-9 w-full px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-mono"
                  dir="ltr"
                />
              </FormField>
              <FormField label={isAr ? 'العملة' : 'Currency'} required>
                <select
                  value={editDraft.currency}
                  onChange={(e) => setEditDraft({ ...editDraft, currency: e.target.value as 'SDG' | 'USD' | 'SAR' })}
                  className="h-9 w-full px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]"
                >
                  <option value="SDG">SDG</option>
                  <option value="USD">USD</option>
                  <option value="SAR">SAR</option>
                </select>
              </FormField>
              <FormField label={isAr ? 'الحالة' : 'Status'} required>
                <select
                  value={editDraft.isActive ? 'active' : 'inactive'}
                  onChange={(e) => setEditDraft({ ...editDraft, isActive: e.target.value === 'active' })}
                  className="h-9 w-full px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]"
                >
                  <option value="active">{isAr ? 'نشط' : 'Active'}</option>
                  <option value="inactive">{isAr ? 'مؤرشف / معطل' : 'Archived / Inactive'}</option>
                </select>
              </FormField>
              <FormField label={isAr ? 'وصف / ملاحظات' : 'Description / Notes'} className="sm:col-span-2">
                <input
                  value={editDraft.description}
                  onChange={(e) => setEditDraft({ ...editDraft, description: e.target.value })}
                  className="h-9 w-full px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]"
                />
              </FormField>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border-hairline)]">
              <button type="button" onClick={() => setEditingBank(null)} className="h-9 px-3 rounded border border-[var(--border-hairline)] cursor-pointer">
                {isAr ? 'إلغاء' : 'Cancel'}
              </button>
              <button type="submit" className="h-9 px-5 rounded bg-[var(--accent)] text-white dark:text-[#0B1117] font-semibold cursor-pointer">
                {isAr ? 'حفظ التعديلات' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Safe Delete / Archive Confirmation Modal */}
      {confirmBank && confirmRefs && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="surface-panel rounded-xl max-w-md w-full p-5 space-y-4 text-xs">
            <div className="flex items-start justify-between border-b border-[var(--border-hairline)] pb-2.5">
              <h3 className="text-sm font-bold text-[#DC2626]">
                {confirmRefs.total > 0
                  ? isAr ? 'تعذّر الحذف النهائي — الحساب مرتبط بمعاملات' : 'Cannot Permanently Delete — Linked Transactions'
                  : isAr ? 'تأكيد حذف الحساب البنكي نهائياً' : 'Confirm Permanent Deletion'}
              </h3>
              <button type="button" onClick={() => setConfirmBank(null)} className="p-1 rounded hover:bg-[var(--surface-subtle)] cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2 leading-relaxed">
              <p>
                <strong>{formatBankAppLabel(confirmBank, null, language)}</strong>{' '}
                (<span className="font-mono" dir="ltr">{confirmBank.accountNumber}</span>)
              </p>
              {confirmRefs.total > 0 ? (
                <div className="rounded border border-[#D97706]/40 bg-[#D97706]/10 p-3 text-[#92400E] dark:text-[#FBBF24]">
                  {isAr
                    ? `هذا الحساب مرتبط بـ ${confirmRefs.total} معاملة تاريخية (مبيعات: ${confirmRefs.sales}، مشتريات: ${confirmRefs.purchases}، مطالبات: ${confirmRefs.claims}، سندات: ${confirmRefs.vouchers}). للحفاظ على دقة التقارير والمحاسبة يمنع الحذف النهائي، ويمكنك أرشفته/تعطيله بأمان.`
                    : `Linked to ${confirmRefs.total} historical transaction(s). Permanent delete is blocked to protect accounting integrity; archive/deactivate instead.`}
                </div>
              ) : (
                <p className="text-[var(--text-secondary)]">
                  {isAr
                    ? 'لا توجد أي معاملات مرتبطة بهذا الحساب. سيتم حذفه نهائياً مع تسجيل العملية في سجل التدقيق.'
                    : 'No transactions reference this account. It will be permanently deleted and logged in the audit trail.'}
                </p>
              )}
            </div>
            <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-[var(--border-hairline)]">
              <button type="button" onClick={() => setConfirmBank(null)} className="h-9 px-3 rounded border border-[var(--border-hairline)] cursor-pointer">
                {isAr ? 'إلغاء' : 'Cancel'}
              </button>
              {confirmRefs.total > 0 ? (
                <button
                  type="button"
                  onClick={async () => {
                    const res = await deleteOrDeactivateBankAccount(state, {
                      orgId,
                      branchId,
                      actor,
                      bankId: confirmBank.id,
                      mode: 'deactivate',
                      callerPermissions: permArray,
                      isSystemAdmin,
                    });
                    if (!res.ok) {
                      setMsg({ ok: false, text: res.error });
                      setConfirmBank(null);
                      return;
                    }
                    onUpdateState(res.state);
                    setConfirmBank(null);
                    setMsg({ ok: true, text: isAr ? 'تمت أرشفة الحساب البنكي بنجاح مع الحفاظ على السجلات التاريخية.' : 'Bank account archived safely.' });
                  }}
                  className="h-9 px-4 rounded bg-[#D97706] text-white font-semibold cursor-pointer"
                >
                  {isAr ? 'تعطيل / أرشفة بأمان' : 'Archive Safely'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={async () => {
                    const res = await deleteOrDeactivateBankAccount(state, {
                      orgId,
                      branchId,
                      actor,
                      bankId: confirmBank.id,
                      mode: 'delete',
                      callerPermissions: permArray,
                      isSystemAdmin,
                    });
                    if (!res.ok) {
                      setMsg({ ok: false, text: res.error });
                      setConfirmBank(null);
                      return;
                    }
                    onUpdateState(res.state);
                    setConfirmBank(null);
                    setMsg({ ok: true, text: isAr ? 'تم حذف الحساب البنكي غير المرتبط نهائياً.' : 'Unlinked bank account permanently deleted.' });
                  }}
                  className="h-9 px-4 rounded bg-[#DC2626] text-white font-semibold cursor-pointer"
                >
                  {isAr ? 'تأكيد الحذف النهائي' : 'Confirm Delete'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Cash & Bank Transfer Form */}
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const res = await postCashBankTransfer(state, {
            orgId,
            branchId,
            actor,
            direction: trfDir,
            bankId: trfBankId || null,
            referenceNo: trfRef || null,
            amountMinor: Math.round(Number(trfAmount) * 100),
            note: trfNote,
          });
          if (!res.ok) {
            setMsg({ ok: false, text: res.error });
            return;
          }
          onUpdateState(res.state);
          setTrfAmount('');
          setTrfRef('');
          setTrfNote('');
          setMsg({ ok: true, text: isAr ? 'تم ترحيل التحويل بين كاش وبنك.' : 'Cash & Bank transfer journal posted.' });
        }}
        className="surface-panel rounded-lg p-5 space-y-3 text-xs"
      >
        <h3 className="text-sm font-semibold">{isAr ? 'تحويل مالي: كاش وبنك (إيداع / سحب)' : 'Cash & Bank Transfer'}</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
          <FormField label={isAr ? 'نوع التحويل' : 'Direction'} required>
            <select value={trfDir} onChange={(e) => setTrfDir(e.target.value as 'cash_to_bank' | 'bank_to_cash')} className="h-9 w-full px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]">
              <option value="cash_to_bank">{isAr ? 'إيداع: كاش ← بنك (1010 → 1020)' : 'Deposit: Cash → Bank'}</option>
              <option value="bank_to_cash">{isAr ? 'سحب: بنك ← كاش (1020 → 1010)' : 'Withdraw: Bank → Cash'}</option>
            </select>
          </FormField>
          <FormField label={isAr ? 'الحساب البنكي / التطبيق' : 'Bank Account / App'}>
            <select value={trfBankId} onChange={(e) => setTrfBankId(e.target.value)} className="h-9 w-full px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]">
              <option value="">{isAr ? 'اختياري' : 'Optional'}</option>
              {activeBanks.map((b) => (
                <option key={b.id} value={b.id}>{formatBankAppLabel(b, null, language)}</option>
              ))}
            </select>
          </FormField>
          <FormField label={isAr ? 'المبلغ (SDG)' : 'Amount (SDG)'} required>
            <input required type="number" step="0.01" min="0.01" value={trfAmount} onChange={(e) => setTrfAmount(e.target.value)} placeholder="0.00" className="h-9 w-full px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-mono" dir="ltr" />
          </FormField>
          <FormField label={isAr ? 'رقم الإيصال / المرجع' : 'Slip / Reference No'}>
            <input value={trfRef} onChange={(e) => setTrfRef(e.target.value)} placeholder={isAr ? 'رقم العملية البنكية' : 'Transaction ref'} className="h-9 w-full px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-mono" dir="ltr" />
          </FormField>
          <button type="submit" className="h-9 px-4 rounded bg-[var(--accent)] text-white dark:text-[#0B1117] font-semibold cursor-pointer">
            {isAr ? 'ترحيل التحويل' : 'Post Transfer'}
          </button>
        </div>
        <FormField label={isAr ? 'ملاحظات التحويل' : 'Transfer Notes'}>
          <input value={trfNote} onChange={(e) => setTrfNote(e.target.value)} placeholder={isAr ? 'تفاصيل إضافية عن التحويل' : 'Additional transfer details'} className="h-9 w-full px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]" />
        </FormField>
        {treasuryVouchers.length > 0 && (
          <div className="pt-2 border-t border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)]">
            {treasuryVouchers.slice(0, 5).map((v) => (
              <div key={v.id} className="py-1.5 flex justify-between gap-2 font-mono" dir="ltr">
                <span>{v.voucherNo} · {v.counterpartyName}{v.referenceNo ? ` · #${v.referenceNo}` : ''}</span>
                <span className="font-semibold">{formatMoneyMinor(v.amountMinor)}</span>
              </div>
            ))}
          </div>
        )}
      </form>

      <section className="surface-panel rounded-lg p-5 space-y-3">
        <h3 className="text-sm font-semibold">{isAr ? 'أسعار الصرف مقابل الجنيه السوداني (SDG)' : 'Exchange Rates vs SDG'}</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          {rates.map((r) => (
            <div key={r.currency} className="flex items-center justify-between gap-2 p-3 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]">
              <span className="font-mono font-semibold" dir="ltr">1 {r.currency} = {r.rateToSdg} SDG</span>
              <div className="flex items-center gap-1.5">
                <input
                  type="number"
                  min="1"
                  placeholder={String(r.rateToSdg)}
                  value={rateDraft[r.currency] ?? ''}
                  onChange={(e) => setRateDraft({ ...rateDraft, [r.currency]: e.target.value })}
                  className="h-8 w-24 px-2 rounded border border-[var(--border-hairline)] bg-[var(--surface)] font-mono"
                  dir="ltr"
                />
                <button
                  type="button"
                  onClick={async () => {
                    const num = Number(rateDraft[r.currency]);
                    if (!num || num <= 0) return;
                    onUpdateState(await updateExchangeRate(state, { orgId, branchId, actor, currency: r.currency, rateToSdg: num }));
                    setRateDraft({ ...rateDraft, [r.currency]: '' });
                  }}
                  className="h-8 px-2.5 rounded bg-[var(--accent)] text-white dark:text-[#0B1117] font-semibold cursor-pointer"
                >
                  {isAr ? 'تحديث' : 'Save'}
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

export function CustomersView({ state, language, orgId, branchId, actor, branding, onUpdateState }: SharedProps) {
  const isAr = language === 'ar';
  const org = state.organizations.find((o) => o.id === orgId);
  const customers = state.customers.filter((c) => c.orgId === orgId);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [insurance, setInsurance] = useState('');
  const [payDraft, setPayDraft] = useState<Record<string, string>>({});
  const [payMethod, setPayMethod] = useState<'cash' | 'bank'>('cash');
  const [stmtCustomerId, setStmtCustomerId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const receipts = (state.vouchers ?? []).filter((v) => v.orgId === orgId && v.type === 'customer_receipt');

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const next = await addCustomer(state, { orgId, branchId, actor, fullName: name, phone, insuranceProvider: insurance || 'نقدي', creditLimitMinor: 10000000 });
    onUpdateState(next);
    setName(''); setPhone(''); setInsurance('');
  };

  return (
    <div className="space-y-4">
      <form onSubmit={handleAdd} className="surface-panel rounded-lg p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end text-xs">
        <FormField id="cust-name" label={isAr ? 'اسم العميل' : 'Customer Name'} required>
          <input id="cust-name" required value={name} onChange={(e) => setName(e.target.value)} placeholder={isAr ? 'الاسم الكامل للعميل' : 'Full customer name'} className="h-9 w-full px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]" />
        </FormField>
        <FormField id="cust-phone" label={isAr ? 'رقم الهاتف' : 'Phone Number'}>
          <input id="cust-phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder={isAr ? 'مثال: 0912345678' : 'e.g. 0912345678'} className="h-9 w-full px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-mono" dir="ltr" />
        </FormField>
        <FormField id="cust-ins" label={isAr ? 'جهة التأمين / التعاقد' : 'Insurance Provider'}>
          <input id="cust-ins" value={insurance} onChange={(e) => setInsurance(e.target.value)} placeholder={isAr ? 'مثال: نقدي أو اسم الشركة' : 'e.g. Cash or company name'} className="h-9 w-full px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]" />
        </FormField>
        <button type="submit" className="h-9 px-4 rounded-md bg-[var(--accent)] text-white dark:text-[#0B1117] font-semibold cursor-pointer">{isAr ? 'إضافة عميل' : 'Add Customer'}</button>
      </form>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2">
          <select value={payMethod} onChange={(e) => setPayMethod(e.target.value as 'cash' | 'bank')} className="h-8 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface)]">
            <option value="cash">{isAr ? 'التحصيل عبر: كاش (1010)' : 'Collect via: Cash (1010)'}</option>
            <option value="bank">{isAr ? 'التحصيل عبر: بنكي (1020)' : 'Collect via: Bank (1020)'}</option>
          </select>
          <button
            type="button"
            onClick={() =>
              generateCsvDownload(
                'customers.csv',
                ['Name', 'Phone', 'Insurance', 'Balance SDG'],
                customers.map((c) => [c.fullName, c.phone, c.insuranceProvider, (c.balanceMinor / 100).toFixed(2)])
              )
            }
            className="h-8 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface)] font-medium flex items-center gap-1 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            CSV
          </button>
        </div>
        {feedback && <span className={feedback.ok ? 'text-[#16A34A] font-medium' : 'text-[#DC2626] font-medium'}>{feedback.text}</span>}
      </div>
      <section className="surface-panel rounded-lg overflow-hidden">
        <table className="w-full text-xs border-collapse">
          <thead>
            <tr className="border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-[var(--text-muted)]">
              <th className="py-2.5 px-4 text-start">{isAr ? 'الاسم' : 'Name'}</th>
              <th className="py-2.5 px-4 text-start">{isAr ? 'التأمين' : 'Insurance'}</th>
              <th className="py-2.5 px-4 text-end">{isAr ? 'الرصيد المستحق' : 'Balance'}</th>
              <th className="py-2.5 px-4 text-end">{isAr ? 'سند قبض' : 'Collect'}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-hairline)]">
            {customers.map((c) => (
              <tr key={c.id}>
                <td className="py-2.5 px-4 font-semibold">{c.fullName} <span className="text-[var(--text-muted)] font-mono font-normal ms-2" dir="ltr">{c.phone}</span></td>
                <td className="py-2.5 px-4 text-[var(--text-secondary)]">{c.insuranceProvider}</td>
                <td className="py-2.5 px-4 font-mono tabular-nums text-end font-semibold" dir="ltr">{formatMoneyMinor(c.balanceMinor)}</td>
                <td className="py-2.5 px-4 text-end whitespace-nowrap">
                  <div className="inline-flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setStmtCustomerId(c.id)}
                      className="inline-flex items-center gap-1 text-[var(--accent)] hover:underline cursor-pointer"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      {isAr ? 'كشف' : 'Statement'}
                    </button>
                    {c.balanceMinor > 0 && (
                      <>
                        <input
                          type="number"
                          step="0.01"
                          placeholder={(c.balanceMinor / 100).toFixed(2)}
                          value={payDraft[c.id] ?? ''}
                          onChange={(e) => setPayDraft({ ...payDraft, [c.id]: e.target.value })}
                          className="h-7 w-24 px-2 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-mono"
                          dir="ltr"
                        />
                        <button
                          type="button"
                          onClick={async () => {
                            const raw = payDraft[c.id];
                            const amtMinor = raw ? Math.round(Number(raw) * 100) : c.balanceMinor;
                            const res = await collectCustomerPayment(state, { orgId, branchId, actor, customerId: c.id, amountMinor: amtMinor, method: payMethod });
                            if (!res.ok) { setFeedback({ ok: false, text: res.error }); return; }
                            onUpdateState(res.state);
                            setPayDraft({ ...payDraft, [c.id]: '' });
                            setFeedback({ ok: true, text: isAr ? 'تم تحصيل الدفعة وترحيل سند القبض.' : 'Payment collected and AR receipt posted.' });
                          }}
                          className="h-7 px-2.5 rounded bg-[var(--accent)] text-white dark:text-[#0B1117] font-semibold cursor-pointer"
                        >
                          {isAr ? 'تحصيل' : 'Collect'}
                        </button>
                      </>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      {receipts.length > 0 && (
        <section className="surface-panel rounded-lg overflow-hidden">
          <div className="px-4 py-2 border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-xs font-semibold">
            {isAr ? 'سندات القبض الأخيرة' : 'Recent Collection Receipts'}
          </div>
          <div className="divide-y divide-[var(--border-hairline)] text-xs">
            {receipts.slice(0, 5).map((v) => (
              <div key={v.id} className="px-4 py-2 flex justify-between font-mono" dir="ltr">
                <span>{v.voucherNo} · {v.counterpartyName} ({v.paymentMethod})</span>
                <span className="font-semibold text-[#16A34A]">{formatMoneyMinor(v.amountMinor)}</span>
              </div>
            ))}
          </div>
        </section>
      )}
      {stmtCustomerId && (() => {
        const cust = customers.find((x) => x.id === stmtCustomerId);
        if (!cust) return null;
        const rows = [
          ...state.sales
            .filter((s) => s.orgId === orgId && s.customerId === cust.id)
            .map((s) => ({
              date: s.createdAt,
              ref: s.receiptNo,
              desc: `${isAr ? 'فاتورة بيع' : 'Sales Invoice'} (${s.paymentMethod})`,
              debitMinor: s.paymentMethod === 'credit' ? s.totalMinor : 0,
              creditMinor: 0,
            })),
          ...receipts
            .filter((v) => v.counterpartyName === cust.fullName)
            .map((v) => ({
              date: v.createdAt,
              ref: v.voucherNo,
              desc: `${isAr ? 'سند قبض' : 'Collection Receipt'} (${v.paymentMethod})`,
              debitMinor: 0,
              creditMinor: v.amountMinor,
            })),
        ].sort((a, b) => a.date.localeCompare(b.date));
        return (
          <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4" role="dialog" aria-modal="true" onClick={() => setStmtCustomerId(null)}>
            <div className="surface-panel rounded-lg max-w-2xl w-full max-h-[85vh] flex flex-col overflow-hidden text-xs" onClick={(e) => e.stopPropagation()}>
              <div className="px-5 py-3 border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] flex items-center justify-between gap-2 no-print">
                <div className="font-mono text-[var(--text-muted)]" dir="ltr">{isAr ? 'الرصيد الحالي:' : 'Current Balance:'} {formatMoneyMinor(cust.balanceMinor)}</div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => generateCsvDownload(`statement_${cust.fullName}.csv`, ['Date', 'Ref', 'Description', 'Debit SDG', 'Credit SDG'], rows.map((r) => [r.date, r.ref, r.desc, (r.debitMinor / 100).toFixed(2), (r.creditMinor / 100).toFixed(2)]))}
                    className="h-8 px-2.5 rounded border border-[var(--border-hairline)] flex items-center gap-1 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />CSV
                  </button>
                  <button type="button" onClick={() => window.print()} className="h-8 px-2.5 rounded border border-[var(--border-hairline)] flex items-center gap-1 cursor-pointer"><Printer className="w-3.5 h-3.5" />{isAr ? 'طباعة' : 'Print'}</button>
                  <button type="button" onClick={() => setStmtCustomerId(null)} className="h-8 w-8 rounded border border-[var(--border-hairline)] flex items-center justify-center cursor-pointer"><X className="w-3.5 h-3.5" /></button>
                </div>
              </div>
              <div className="overflow-y-auto p-5 space-y-3">
                <PrintDocumentHeader
                  branding={branding}
                  org={org}
                  language={language}
                  documentTitle={isAr ? 'كشف حساب شهري — عميل' : 'Monthly Customer Statement'}
                  subtitle={`${cust.fullName} · ${isAr ? 'الرصيد الحالي:' : 'Balance:'} ${formatMoneyMinor(cust.balanceMinor)}`}
                />
                {rows.length === 0 ? (
                  <div className="py-8 text-center text-[var(--text-muted)]">{isAr ? 'لا توجد حركات مسجلة لهذا العميل بعد.' : 'No transactions recorded for this customer yet.'}</div>
                ) : (
                  <table className="w-full border-collapse">
                    <thead>
                      <tr className="border-b border-[var(--border-hairline)] text-[var(--text-muted)]">
                        <th className="py-2 px-2 text-start">{isAr ? 'التاريخ' : 'Date'}</th>
                        <th className="py-2 px-2 text-start">{isAr ? 'المرجع' : 'Ref'}</th>
                        <th className="py-2 px-2 text-start">{isAr ? 'البيان' : 'Description'}</th>
                        <th className="py-2 px-2 text-end">{isAr ? 'مدين' : 'Debit'}</th>
                        <th className="py-2 px-2 text-end">{isAr ? 'دائن' : 'Credit'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-hairline)]">
                      {rows.map((r, i) => (
                        <tr key={i}>
                          <td className="py-2 px-2 font-mono text-[var(--text-muted)]" dir="ltr">{r.date.slice(0, 10)}</td>
                          <td className="py-2 px-2 font-mono" dir="ltr">{r.ref}</td>
                          <td className="py-2 px-2">{r.desc}</td>
                          <td className="py-2 px-2 font-mono tabular-nums text-end" dir="ltr">{r.debitMinor > 0 ? formatMoneyMinor(r.debitMinor) : '—'}</td>
                          <td className="py-2 px-2 font-mono tabular-nums text-end text-[#16A34A]" dir="ltr">{r.creditMinor > 0 ? formatMoneyMinor(r.creditMinor) : '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
                <PrintDocumentFooter branding={branding} language={language} />
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}

export function SuppliersView({
  state,
  language,
  orgId,
  branchId,
  actor,
  branding,
  permissions,
  isSystemAdmin,
  onUpdateState,
}: SharedProps) {
  const isAr = language === 'ar';
  const org = state.organizations.find((o) => o.id === orgId);
  const canEdit = isSystemAdmin || !permissions || permissions.has('suppliers.edit');
  const canDelete = isSystemAdmin || !permissions || permissions.has('suppliers.delete');
  const allSuppliers = state.suppliers.filter((s) => s.orgId === orgId);
  const [showArchived, setShowArchived] = useState(false);
  const suppliers = showArchived ? allSuppliers : allSuppliers.filter((s) => s.isActive !== false);
  const archivedCount = allSuppliers.filter((s) => s.isActive === false).length;

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [payDraft, setPayDraft] = useState<Record<string, string>>({});
  const [payMethod, setPayMethod] = useState<'cash' | 'bank'>('bank');
  const [stmtSupplierId, setStmtSupplierId] = useState<string | null>(null);
  const [editingSup, setEditingSup] = useState<Supplier | null>(null);
  const [editForm, setEditForm] = useState({
    name: '',
    contactPerson: '',
    phone: '',
    email: '',
    address: '',
    taxNo: '',
    creditDays: '30',
    notes: '',
  });
  const [confirmSup, setConfirmSup] = useState<Supplier | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const payments = (state.vouchers ?? []).filter((v) => v.orgId === orgId && v.type === 'supplier_payment');

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    onUpdateState(await addSupplier(state, { orgId, branchId, actor, name, phone, creditDays: 30 }));
    setName(''); setPhone('');
    setFeedback({ ok: true, text: isAr ? 'تمت إضافة المورد بنجاح.' : 'Supplier added.' });
  };

  const openEditSupplier = (s: Supplier) => {
    setEditingSup(s);
    setEditForm({
      name: s.name,
      contactPerson: s.contactPerson ?? '',
      phone: s.phone ?? '',
      email: s.email ?? '',
      address: s.address ?? '',
      taxNo: s.taxNo ?? '',
      creditDays: String(s.creditDays ?? 30),
      notes: s.notes ?? '',
    });
  };

  return (
    <div className="space-y-4">
      <form onSubmit={handleAdd} className="surface-panel rounded-lg p-4 grid grid-cols-1 sm:grid-cols-3 gap-3 items-end text-xs">
        <FormField id="sup-name" label={isAr ? 'اسم المورد / الشركة' : 'Supplier Name'} required>
          <input id="sup-name" required value={name} onChange={(e) => setName(e.target.value)} placeholder={isAr ? 'أدخل اسم المورد أو الموزع' : 'Enter supplier or distributor name'} className="h-9 w-full px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]" />
        </FormField>
        <FormField id="sup-phone" label={isAr ? 'رقم هاتف المورد' : 'Phone Number'}>
          <input id="sup-phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder={isAr ? 'مثال: 0912345678' : 'e.g. 0912345678'} className="h-9 w-full px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-mono" dir="ltr" />
        </FormField>
        <button type="submit" className="h-9 px-4 rounded-md bg-[var(--accent)] text-white dark:text-[#0B1117] font-semibold cursor-pointer">{isAr ? 'إضافة مورد' : 'Add Supplier'}</button>
      </form>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <select value={payMethod} onChange={(e) => setPayMethod(e.target.value as 'cash' | 'bank')} className="h-8 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface)]">
            <option value="bank">{isAr ? 'السداد عبر: بنكي (1020)' : 'Pay via: Bank (1020)'}</option>
            <option value="cash">{isAr ? 'السداد عبر: كاش (1010)' : 'Pay via: Cash (1010)'}</option>
          </select>
          {archivedCount > 0 && (
            <button
              type="button"
              onClick={() => setShowArchived((v) => !v)}
              className="h-8 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface)] font-medium cursor-pointer"
            >
              {showArchived
                ? isAr ? 'إخفاء المؤرشفين' : 'Hide Archived'
                : isAr ? `إظهار المؤرشفين (${archivedCount})` : `Show Archived (${archivedCount})`}
            </button>
          )}
          <button
            type="button"
            onClick={() =>
              generateCsvDownload(
                'suppliers.csv',
                ['Supplier', 'Phone', 'Credit Days', 'Payable Balance SDG', 'Status'],
                allSuppliers.map((s) => [s.name, s.phone, s.creditDays, (s.balanceMinor / 100).toFixed(2), s.isActive === false ? 'archived' : 'active'])
              )
            }
            className="h-8 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface)] font-medium flex items-center gap-1 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            CSV
          </button>
        </div>
        {feedback && <span className={feedback.ok ? 'text-[#16A34A] font-medium' : 'text-[#DC2626] font-medium'}>{feedback.text}</span>}
      </div>
      <section className="surface-panel rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-[var(--text-muted)]">
                <th className="py-2.5 px-4 text-start">{isAr ? 'المورد' : 'Supplier'}</th>
                <th className="py-2.5 px-4 text-start">{isAr ? 'الهاتف' : 'Phone'}</th>
                <th className="py-2.5 px-4 text-end">{isAr ? 'الرصيد الدائن (AP)' : 'Payable Balance'}</th>
                <th className="py-2.5 px-4 text-end">{isAr ? 'الإجراءات' : 'Actions'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-hairline)]">
              {suppliers.map((s) => {
                const isInactive = s.isActive === false;
                return (
                  <tr key={s.id} className={isInactive ? 'opacity-65' : ''}>
                    <td className="py-2.5 px-4">
                      <div className="font-semibold flex items-center gap-2">
                        <span>{s.name}</span>
                        {isInactive && <span className="text-[11px] font-semibold text-[#D97706]">{isAr ? 'مؤرشف' : 'Archived'}</span>}
                      </div>
                      {(s.contactPerson || s.address) && (
                        <div className="text-[11px] text-[var(--text-muted)]">
                          {[s.contactPerson, s.address].filter(Boolean).join(' · ')}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[var(--text-muted)]" dir="ltr">{s.phone}</td>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-end font-semibold" dir="ltr">{formatMoneyMinor(s.balanceMinor)}</td>
                    <td className="py-2.5 px-4 text-end whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setStmtSupplierId(s.id)}
                          className="inline-flex items-center gap-1 text-[var(--accent)] hover:underline cursor-pointer"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          {isAr ? 'كشف' : 'Statement'}
                        </button>
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => openEditSupplier(s)}
                            className="h-7 px-2 rounded border border-[var(--border-hairline)] hover:bg-[var(--surface-subtle)] inline-flex items-center gap-1 text-[11px] cursor-pointer"
                          >
                            <Pencil className="w-3 h-3" />
                            {isAr ? 'تعديل' : 'Edit'}
                          </button>
                        )}
                        {canDelete && (
                          isInactive ? (
                            <button
                              type="button"
                              onClick={async () => {
                                const res = await deleteOrDeactivateSupplier(state, { orgId, branchId, actor, supplierId: s.id, mode: 'reactivate' });
                                if (!res.ok) { setFeedback({ ok: false, text: res.error }); return; }
                                onUpdateState(res.state);
                                setFeedback({ ok: true, text: isAr ? 'تمت إعادة تفعيل المورد.' : 'Supplier reactivated.' });
                              }}
                              className="h-7 px-2 rounded border border-[#16A34A]/40 text-[#16A34A] text-[11px] cursor-pointer"
                            >
                              {isAr ? 'تفعيل' : 'Restore'}
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmSup(s)}
                              className="h-7 px-2 rounded border border-[var(--border-hairline)] text-[#DC2626] hover:bg-[#DC2626]/5 inline-flex items-center gap-1 text-[11px] cursor-pointer"
                              title={isAr ? 'حذف المورد' : 'Delete Supplier'}
                            >
                              <Trash2 className="w-3 h-3" />
                              {isAr ? 'حذف' : 'Delete'}
                            </button>
                          )
                        )}
                        {!isInactive && s.balanceMinor > 0 && (
                          <>
                            <input
                              type="number"
                              step="0.01"
                              placeholder={(s.balanceMinor / 100).toFixed(2)}
                              value={payDraft[s.id] ?? ''}
                              onChange={(e) => setPayDraft({ ...payDraft, [s.id]: e.target.value })}
                              className="h-7 w-24 px-2 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-mono"
                              dir="ltr"
                            />
                            <button
                              type="button"
                              onClick={async () => {
                                const raw = payDraft[s.id];
                                const amtMinor = raw ? Math.round(Number(raw) * 100) : s.balanceMinor;
                                const res = await paySupplierBalance(state, { orgId, branchId, actor, supplierId: s.id, amountMinor: amtMinor, method: payMethod });
                                if (!res.ok) { setFeedback({ ok: false, text: res.error }); return; }
                                onUpdateState(res.state);
                                setPayDraft({ ...payDraft, [s.id]: '' });
                                setFeedback({ ok: true, text: isAr ? 'تم سداد مستحقات المورد وترحيل سند الصرف.' : 'Supplier paid and AP voucher posted.' });
                              }}
                              className="h-7 px-2.5 rounded bg-[var(--accent)] text-white dark:text-[#0B1117] font-semibold cursor-pointer"
                            >
                              {isAr ? 'سداد' : 'Pay'}
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
      {payments.length > 0 && (
        <section className="surface-panel rounded-lg overflow-hidden">
          <div className="px-4 py-2 border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-xs font-semibold">
            {isAr ? 'سندات سداد الموردين الأخيرة' : 'Recent Supplier Payments'}
          </div>
          <div className="divide-y divide-[var(--border-hairline)] text-xs">
            {payments.slice(0, 5).map((v) => (
              <div key={v.id} className="px-4 py-2 flex justify-between font-mono" dir="ltr">
                <span>{v.voucherNo} · {v.counterpartyName} ({v.paymentMethod})</span>
                <span className="font-semibold text-[#DC2626]">{formatMoneyMinor(v.amountMinor)}</span>
              </div>
            ))}
          </div>
        </section>
      )}
      {editingSup && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4" role="dialog" aria-modal="true" onClick={() => setEditingSup(null)}>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const res = await updateSupplierDetails(state, {
                orgId,
                branchId,
                actor,
                supplierId: editingSup.id,
                name: editForm.name,
                contactPerson: editForm.contactPerson,
                phone: editForm.phone,
                email: editForm.email,
                address: editForm.address,
                taxNo: editForm.taxNo,
                creditDays: Number(editForm.creditDays) || 0,
                notes: editForm.notes,
              });
              if (!res.ok) { setFeedback({ ok: false, text: res.error }); return; }
              onUpdateState(res.state);
              setEditingSup(null);
              setFeedback({ ok: true, text: isAr ? 'تم تحديث بيانات المورد دون تعديل الفواتير التاريخية.' : 'Supplier details updated; historical invoices preserved.' });
            }}
            className="surface-panel rounded-lg max-w-lg w-full p-5 space-y-3 text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[var(--border-hairline)] pb-2.5">
              <h3 className="text-sm font-bold">{isAr ? 'تعديل بيانات المورد' : 'Edit Supplier Details'}</h3>
              <button type="button" onClick={() => setEditingSup(null)} className="h-7 w-7 rounded border border-[var(--border-hairline)] flex items-center justify-center cursor-pointer"><X className="w-3.5 h-3.5" /></button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1 sm:col-span-2">
                <label className="block text-[var(--text-muted)]">{isAr ? 'اسم المورد *' : 'Supplier Name *'}</label>
                <input required value={editForm.name} onChange={(e) => setEditForm({ ...editForm, name: e.target.value })} className="w-full h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]" />
              </div>
              <div className="space-y-1">
                <label className="block text-[var(--text-muted)]">{isAr ? 'الشخص المسؤول' : 'Contact Person'}</label>
                <input value={editForm.contactPerson} onChange={(e) => setEditForm({ ...editForm, contactPerson: e.target.value })} className="w-full h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]" />
              </div>
              <div className="space-y-1">
                <label className="block text-[var(--text-muted)]">{isAr ? 'رقم الهاتف' : 'Phone'}</label>
                <input value={editForm.phone} onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })} className="w-full h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-mono" dir="ltr" />
              </div>
              <div className="space-y-1">
                <label className="block text-[var(--text-muted)]">{isAr ? 'البريد الإلكتروني' : 'Email'}</label>
                <input type="email" value={editForm.email} onChange={(e) => setEditForm({ ...editForm, email: e.target.value })} className="w-full h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-mono" dir="ltr" />
              </div>
              <div className="space-y-1">
                <label className="block text-[var(--text-muted)]">{isAr ? 'أيام السداد (آجل)' : 'Credit Days'}</label>
                <input type="number" min="0" value={editForm.creditDays} onChange={(e) => setEditForm({ ...editForm, creditDays: e.target.value })} className="w-full h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-mono" dir="ltr" />
              </div>
              <div className="space-y-1">
                <label className="block text-[var(--text-muted)]">{isAr ? 'العنوان' : 'Address'}</label>
                <input value={editForm.address} onChange={(e) => setEditForm({ ...editForm, address: e.target.value })} className="w-full h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]" />
              </div>
              <div className="space-y-1">
                <label className="block text-[var(--text-muted)]">{isAr ? 'الرقم الضريبي' : 'Tax No'}</label>
                <input value={editForm.taxNo} onChange={(e) => setEditForm({ ...editForm, taxNo: e.target.value })} className="w-full h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-mono" dir="ltr" />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <label className="block text-[var(--text-muted)]">{isAr ? 'ملاحظات' : 'Notes'}</label>
                <input value={editForm.notes} onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })} className="w-full h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]" />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditingSup(null)} className="h-8 px-3 rounded border border-[var(--border-hairline)] cursor-pointer">{isAr ? 'إلغاء' : 'Cancel'}</button>
              <button type="submit" className="h-8 px-4 rounded bg-[var(--accent)] text-white dark:text-[#0B1117] font-semibold cursor-pointer">{isAr ? 'حفظ التعديلات' : 'Save Changes'}</button>
            </div>
          </form>
        </div>
      )}
      {confirmSup && (() => {
        const linked = hasSupplierTransactions(state, orgId, confirmSup.id);
        return (
          <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4" role="dialog" aria-modal="true" onClick={() => setConfirmSup(null)}>
            <div className="surface-panel rounded-lg max-w-md w-full p-5 space-y-3 text-xs" onClick={(e) => e.stopPropagation()}>
              <h3 className="text-sm font-bold text-[#DC2626]">
                {linked
                  ? isAr ? 'حذف المورد محظور — أرشفة آمنة' : 'Deletion Blocked — Archive Supplier'
                  : isAr ? 'تأكيد حذف المورد' : 'Confirm Delete Supplier'}
              </h3>
              <p className="text-[var(--text-secondary)]">
                {linked
                  ? isAr
                    ? `المورد "${confirmSup.name}" مرتبط بفواتير مشتريات أو سندات سداد أو رصيد مالي. حفاظاً على البيانات التاريخية لا يمكن حذفه نهائياً، يمكنك إيقافه / أرشفته وسيظل ظاهراً في التقارير السابقة.`
                    : `Supplier "${confirmSup.name}" is linked to purchase invoices, payments, or a balance. Permanent deletion is blocked; archive instead to keep historical reports intact.`
                  : isAr
                    ? `هل أنت متأكد من حذف المورد "${confirmSup.name}"؟ لا توجد حركات مالية مرتبطة به.`
                    : `Permanently delete unlinked supplier "${confirmSup.name}"?`}
              </p>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setConfirmSup(null)} className="h-8 px-3 rounded border border-[var(--border-hairline)] cursor-pointer">{isAr ? 'إلغاء' : 'Cancel'}</button>
                {linked ? (
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await deleteOrDeactivateSupplier(state, { orgId, branchId, actor, supplierId: confirmSup.id, mode: 'deactivate' });
                      if (!res.ok) { setFeedback({ ok: false, text: res.error }); return; }
                      onUpdateState(res.state);
                      setConfirmSup(null);
                      setFeedback({ ok: true, text: isAr ? 'تم إيقاف وأرشفة المورد مع حفظ جميع فواتيره السابقة.' : 'Supplier archived with all historical invoices intact.' });
                    }}
                    className="h-8 px-4 rounded bg-[#D97706] text-white font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Archive className="w-3.5 h-3.5" />
                    {isAr ? 'إيقاف / أرشفة' : 'Archive Supplier'}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await deleteOrDeactivateSupplier(state, { orgId, branchId, actor, supplierId: confirmSup.id, mode: 'delete' });
                      if (!res.ok) { setFeedback({ ok: false, text: res.error }); return; }
                      onUpdateState(res.state);
                      setConfirmSup(null);
                      setFeedback({ ok: true, text: isAr ? 'تم حذف المورد بنجاح.' : 'Supplier deleted.' });
                    }}
                    className="h-8 px-4 rounded bg-[#DC2626] text-white font-semibold cursor-pointer"
                  >
                    {isAr ? 'حذف نهائي' : 'Delete'}
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })()}
      {stmtSupplierId && (() => {
        const sup = allSuppliers.find((x) => x.id === stmtSupplierId);
        if (!sup) return null;
        const rows = [
          ...state.purchases
            .filter((p) => p.orgId === orgId && p.supplierId === sup.id)
            .map((p) => ({
              date: p.createdAt,
              ref: p.invoiceNo,
              desc: `${isAr ? 'فاتورة مشتريات' : 'Purchase Invoice'} (${getPaymentMethodLabel(p.paymentMethod, language)})`,
              debitMinor: 0,
              creditMinor: p.paymentMethod === 'credit' ? p.totalMinor : (p.remainingBalanceMinor ?? 0),
            })),
          ...(state.purchaseReturns ?? [])
            .filter((r) => r.orgId === orgId && r.supplierId === sup.id)
            .map((r) => ({
              date: r.createdAt,
              ref: r.returnNo,
              desc: isAr ? 'مرتجع مشتريات' : 'Purchase Return',
              debitMinor: r.refundTotalMinor,
              creditMinor: 0,
            })),
          ...payments
            .filter((v) => v.counterpartyName === sup.name)
            .map((v) => ({
              date: v.createdAt,
              ref: v.voucherNo,
              desc: `${isAr ? 'سند سداد' : 'Supplier Payment'} (${getPaymentMethodLabel(v.paymentMethod, language)})`,
              debitMinor: v.amountMinor,
              creditMinor: 0,
            })),
        ].sort((a, b) => a.date.localeCompare(b.date));
        return (
          <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4" role="dialog" aria-modal="true" onClick={() => setStmtSupplierId(null)}>
            <div className="surface-panel rounded-lg max-w-2xl w-full max-h-[85vh] flex flex-col overflow-hidden text-xs" onClick={(e) => e.stopPropagation()}>
              <div className="px-5 py-3 border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] flex items-center justify-between gap-2 no-print">
                <div className="font-mono text-[var(--text-muted)]" dir="ltr">{isAr ? 'الرصيد الدائن (AP):' : 'Payable Balance:'} {formatMoneyMinor(sup.balanceMinor)}</div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => generateCsvDownload(`statement_${sup.name}.csv`, ['Date', 'Ref', 'Description', 'Debit SDG', 'Credit SDG'], rows.map((r) => [r.date, r.ref, r.desc, (r.debitMinor / 100).toFixed(2), (r.creditMinor / 100).toFixed(2)]))}
                    className="h-8 px-2.5 rounded border border-[var(--border-hairline)] flex items-center gap-1 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />CSV
                  </button>
                  <button type="button" onClick={() => window.print()} className="h-8 px-2.5 rounded border border-[var(--border-hairline)] flex items-center gap-1 cursor-pointer"><Printer className="w-3.5 h-3.5" />{isAr ? 'طباعة' : 'Print'}</button>
                  <button type="button" onClick={() => setStmtSupplierId(null)} className="h-8 w-8 rounded border border-[var(--border-hairline)] flex items-center justify-center cursor-pointer"><X className="w-3.5 h-3.5" /></button>
                </div>
              </div>
              <div className="overflow-y-auto p-5 space-y-3">
                <PrintDocumentHeader
                  branding={branding}
                  org={org}
                  language={language}
                  documentTitle={isAr ? 'كشف حساب شهري — مورد' : 'Monthly Supplier Statement'}
                  subtitle={`${sup.name} · ${isAr ? 'الرصيد الدائن:' : 'Payable:'} ${formatMoneyMinor(sup.balanceMinor)}`}
                />
                {rows.length === 0 ? (
                  <div className="py-8 text-center text-[var(--text-muted)]">{isAr ? 'لا توجد حركات مسجلة لهذا المورد بعد.' : 'No transactions recorded for this supplier yet.'}</div>
                ) : (
                  <table className="w-full border-collapse">
                    <thead>
                      <tr className="border-b border-[var(--border-hairline)] text-[var(--text-muted)]">
                        <th className="py-2 px-2 text-start">{isAr ? 'التاريخ' : 'Date'}</th>
                        <th className="py-2 px-2 text-start">{isAr ? 'المرجع' : 'Ref'}</th>
                        <th className="py-2 px-2 text-start">{isAr ? 'البيان' : 'Description'}</th>
                        <th className="py-2 px-2 text-end">{isAr ? 'مدين (سداد/مرتجع)' : 'Debit'}</th>
                        <th className="py-2 px-2 text-end">{isAr ? 'دائن (شراء)' : 'Credit'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-hairline)]">
                      {rows.map((r, i) => (
                        <tr key={i}>
                          <td className="py-2 px-2 font-mono text-[var(--text-muted)]" dir="ltr">{r.date.slice(0, 10)}</td>
                          <td className="py-2 px-2 font-mono" dir="ltr">{r.ref}</td>
                          <td className="py-2 px-2">{r.desc}</td>
                          <td className="py-2 px-2 font-mono tabular-nums text-end text-[#16A34A]" dir="ltr">{r.debitMinor > 0 ? formatMoneyMinor(r.debitMinor) : '—'}</td>
                          <td className="py-2 px-2 font-mono tabular-nums text-end" dir="ltr">{r.creditMinor > 0 ? formatMoneyMinor(r.creditMinor) : '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
                <PrintDocumentFooter branding={branding} language={language} />
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}

export function PrescriptionsView({ state, language, orgId, branchId, actor, branding, onUpdateState }: SharedProps) {
  const isAr = language === 'ar';
  const org = state.organizations.find((o) => o.id === orgId);
  const rxs = state.prescriptions.filter((r) => r.orgId === orgId);
  const products = state.products.filter((p) => p.orgId === orgId);
  const [patient, setPatient] = useState('');
  const [doctor, setDoctor] = useState('');
  const [productId, setProductId] = useState(products[0]?.id ?? '');
  const [dosageNote, setDosageNote] = useState('');
  const [rxFilter, setRxFilter] = useState<'all' | 'pending' | 'dispensed'>('all');
  const [rxQuery, setRxQuery] = useState('');
  const [labelRxId, setLabelRxId] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!patient.trim()) return;
    onUpdateState(await addPrescription(state, { orgId, branchId, actor, patientName: patient, doctorName: doctor || '-', productId: productId || products[0]?.id || '', qty: 1, dosageNote: dosageNote.trim() || (isAr ? 'حسب إرشادات الطبيب' : 'As directed') }));
    setPatient(''); setDoctor(''); setDosageNote('');
  };

  const handleDispense = async (rxId: string, prodId: string, qty: number) => {
    const res = await postSaleTransaction(state, { orgId, branchId, actor, customerId: null, paymentMethod: 'cash', items: [{ productId: prodId, qty }], prescriptionId: rxId });
    if (!res.ok) { setErr(res.error); return; }
    setErr(null);
    onUpdateState(res.state);
  };

  const visibleRxs = rxs.filter((r) => {
    const matchStatus = rxFilter === 'all' || r.status === rxFilter;
    const rq = rxQuery.trim().toLowerCase();
    const matchQ = !rq || r.rxNo.toLowerCase().includes(rq) || r.patientName.toLowerCase().includes(rq) || r.doctorName.toLowerCase().includes(rq);
    return matchStatus && matchQ;
  });
  const printedRx = labelRxId ? rxs.find((x) => x.id === labelRxId) : null;

  return (
    <div className="space-y-4">
      <form onSubmit={handleAdd} className="surface-panel rounded-lg p-4 flex flex-wrap gap-3 text-xs">
        <input required value={patient} onChange={(e) => setPatient(e.target.value)} placeholder={isAr ? 'اسم المريض *' : 'Patient Name *'} className="h-9 px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]" />
        <input value={doctor} onChange={(e) => setDoctor(e.target.value)} placeholder={isAr ? 'الطبيب المعالج' : 'Doctor Name'} className="h-9 px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]" />
        <select value={productId} onChange={(e) => setProductId(e.target.value)} className="h-9 px-2 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]">
          {products.map((p) => <option key={p.id} value={p.id}>{isAr ? p.tradeNameAr : p.tradeNameEn}</option>)}
        </select>
        <input value={dosageNote} onChange={(e) => setDosageNote(e.target.value)} placeholder={isAr ? 'إرشادات الجرعة (مثلاً: قرص كل 8 ساعات)' : 'Dosage directions'} className="h-9 px-3 flex-1 min-w-[160px] rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]" />
        <button type="submit" className="h-9 px-4 rounded-md bg-[var(--accent)] text-white dark:text-[#0B1117] font-semibold cursor-pointer">{isAr ? 'تسجيل وصفة' : 'Record Rx'}</button>
        {err && <div className="w-full text-[#DC2626]">{err}</div>}
      </form>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <input type="search" value={rxQuery} onChange={(e) => setRxQuery(e.target.value)} placeholder={isAr ? 'بحث برقم الوصفة أو المريض أو الطبيب...' : 'Search Rx no, patient, doctor...'} className="h-8 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface)] w-60" />
        <select value={rxFilter} onChange={(e) => setRxFilter(e.target.value as typeof rxFilter)} className="h-8 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface)]">
          <option value="all">{isAr ? 'جميع الحالات' : 'All Status'}</option>
          <option value="pending">{isAr ? 'بانتظار الصرف' : 'Pending'}</option>
          <option value="dispensed">{isAr ? 'تم الصرف' : 'Dispensed'}</option>
        </select>
      </div>
      <section className="surface-panel rounded-lg overflow-hidden">
        <table className="w-full text-xs border-collapse">
          <tbody className="divide-y divide-[var(--border-hairline)]">
            {visibleRxs.map((r) => {
              const p = products.find((x) => x.id === r.productId);
              return (
                <tr key={r.id}>
                  <td className="py-3 px-4 font-mono font-semibold" dir="ltr">{r.rxNo}</td>
                  <td className="py-3 px-4">
                    <div className="font-semibold">{r.patientName}</div>
                    <div className="text-[var(--text-muted)]">{r.doctorName} · {isAr ? p?.tradeNameAr : p?.tradeNameEn} · {r.dosageNote}</div>
                  </td>
                  <td className="py-3 px-4 text-end whitespace-nowrap space-x-3 rtl:space-x-reverse">
                    <button type="button" onClick={() => setLabelRxId(r.id)} className="inline-flex items-center gap-1 text-[var(--accent)] hover:underline cursor-pointer">
                      <Printer className="w-3.5 h-3.5" />
                      {isAr ? 'ملصق جرعة' : 'Rx Label'}
                    </button>
                    {r.status === 'pending' ? (
                      <button type="button" onClick={() => handleDispense(r.id, r.productId, r.qty)} className="h-8 px-3 rounded bg-[var(--accent)] text-white dark:text-[#0B1117] font-semibold cursor-pointer">
                        {isAr ? 'صرف (POS)' : 'Dispense'}
                      </button>
                    ) : (
                      <span className="font-mono text-[#16A34A]">{isAr ? 'تم الصرف' : 'dispensed'}</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
      {printedRx && (() => {
        const prod = products.find((x) => x.id === printedRx.productId);
        return (
          <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4" role="dialog" aria-modal="true" onClick={() => setLabelRxId(null)}>
            <div className="surface-panel rounded-lg max-w-md w-full p-5 space-y-3 text-xs" onClick={(e) => e.stopPropagation()}>
              <PrintDocumentHeader
                branding={branding}
                org={org}
                language={language}
                documentTitle={isAr ? 'وصفة طبية / ملصق صرف' : 'Prescription / Dispense Label'}
                referenceNo={printedRx.rxNo}
                printDate={printedRx.createdAt.slice(0, 10)}
              />
              <div className="bg-white text-black border border-neutral-300 rounded p-4 space-y-2">
                <div className="flex justify-between font-mono text-[10px] border-b border-neutral-200 pb-1">
                  <span>{printedRx.rxNo}</span>
                  <span>{printedRx.createdAt.slice(0, 10)}</span>
                </div>
                <div className="text-sm font-bold">{printedRx.patientName}</div>
                <div className="font-semibold">{prod ? (isAr ? prod.tradeNameAr : prod.tradeNameEn) : printedRx.productId} ({printedRx.qty})</div>
                <div className="border-t border-neutral-200 pt-2 text-[12px] font-medium">{printedRx.dosageNote}</div>
                <div className="text-[10px] text-neutral-600">{isAr ? 'الطبيب:' : 'Dr.'} {printedRx.doctorName}</div>
              </div>
              <PrintDocumentFooter branding={branding} language={language} />
              <div className="flex justify-end gap-2 no-print">
                <button type="button" onClick={() => window.print()} className="h-8 px-3 rounded border border-[var(--border-hairline)] flex items-center gap-1 cursor-pointer"><Printer className="w-3.5 h-3.5" />{isAr ? 'طباعة' : 'Print'}</button>
                <button type="button" onClick={() => setLabelRxId(null)} className="h-8 px-4 rounded bg-[var(--accent)] text-white dark:text-[#0B1117] font-semibold cursor-pointer">{isAr ? 'إغلاق' : 'Close'}</button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}

export function OrganizationsView({ state, language, actor, onUpdateState }: SharedProps) {
  const isAr = language === 'ar';
  const [nameAr, setNameAr] = useState('');
  const [nameEn, setNameEn] = useState('');
  const [tier, setTier] = useState<'monthly' | 'annual' | 'lifetime'>('annual');

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nameAr.trim()) return;
    onUpdateState(await addOrganization(state, { nameAr, nameEn: nameEn || nameAr, licenseTier: tier, maxBranches: 5, actor }));
    setNameAr(''); setNameEn('');
  };

  return (
    <div className="space-y-4">
      <form onSubmit={handleAdd} className="surface-panel rounded-lg p-4 flex flex-wrap gap-3 text-xs">
        <input required value={nameAr} onChange={(e) => setNameAr(e.target.value)} placeholder={isAr ? 'اسم المؤسسة بالعربية *' : 'Organization Arabic Name *'} className="h-9 px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]" />
        <input value={nameEn} onChange={(e) => setNameEn(e.target.value)} placeholder={isAr ? 'الاسم الإنجليزي' : 'English Name'} className="h-9 px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]" />
        <select value={tier} onChange={(e) => setTier(e.target.value as 'monthly' | 'annual' | 'lifetime')} className="h-9 px-2 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]">
          <option value="monthly">Monthly</option>
          <option value="annual">Annual</option>
          <option value="lifetime">Lifetime</option>
        </select>
        <button type="submit" className="h-9 px-4 rounded-md bg-[var(--accent)] text-white dark:text-[#0B1117] font-semibold cursor-pointer">{isAr ? 'إنشاء مؤسسة معزولة' : 'Add Org'}</button>
      </form>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {state.organizations.map((org) => {
          const bCount = state.branches.filter((b) => b.orgId === org.id).length;
          const uCount = state.employees.filter((e) => e.orgId === org.id).length;
          return (
            <div key={org.id} className="surface-panel rounded-lg p-5 space-y-2">
              <h3 className="text-base font-semibold">{isAr ? org.nameAr : org.nameEn}</h3>
              <div className="text-xs font-mono text-[var(--text-muted)]" dir="ltr">
                {org.defaultCurrency} · {org.licenseTier} · Branches: {bCount}/{org.maxBranches} · Users: {uCount}/{org.maxUsers}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function BranchesView({ state, language, orgId, actor, onUpdateState }: SharedProps) {
  const isAr = language === 'ar';
  const branches = state.branches.filter((b) => b.orgId === orgId);
  const [code, setCode] = useState('');
  const [nameAr, setNameAr] = useState('');
  const [city, setCity] = useState('Khartoum');
  const [err, setErr] = useState<string | null>(null);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!code.trim() || !nameAr.trim()) return;
    const res = await addBranchLicensed(state, { orgId, code, nameAr, nameEn: nameAr, city, actor });
    if (!res.ok) { setErr(res.error); return; }
    onUpdateState(res.state);
    setCode(''); setNameAr(''); setErr(null);
  };

  return (
    <div className="space-y-4">
      <form onSubmit={handleAdd} className="surface-panel rounded-lg p-4 flex flex-wrap gap-3 text-xs">
        <input required value={code} onChange={(e) => setCode(e.target.value)} placeholder="Code (e.g. MDN-03)" className="h-9 px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-mono" dir="ltr" />
        <input required value={nameAr} onChange={(e) => setNameAr(e.target.value)} placeholder={isAr ? 'اسم الفرع *' : 'Branch Name *'} className="h-9 px-3 flex-1 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]" />
        <input value={city} onChange={(e) => setCity(e.target.value)} placeholder={isAr ? 'المدينة' : 'City'} className="h-9 px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]" />
        <button type="submit" className="h-9 px-4 rounded-md bg-[var(--accent)] text-white dark:text-[#0B1117] font-semibold cursor-pointer">{isAr ? 'إضافة فرع' : 'Add Branch'}</button>
        {err && <div className="w-full text-[#DC2626] font-medium">{err}</div>}
      </form>
      <section className="surface-panel rounded-lg overflow-hidden">
        <table className="w-full text-xs border-collapse">
          <tbody className="divide-y divide-[var(--border-hairline)]">
            {branches.map((br) => (
              <tr key={br.id}>
                <td className="py-3 px-4 font-mono font-semibold" dir="ltr">{br.code}</td>
                <td className="py-3 px-4 font-medium">{isAr ? br.nameAr : br.nameEn}</td>
                <td className="py-3 px-4 font-mono text-[var(--text-muted)]" dir="ltr">{br.branchDbId}</td>
                <td className="py-3 px-4 text-end text-[#16A34A]">{isAr ? 'نشط' : 'Active'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}

export function EmployeesView({ state, language, orgId, branchId, actor, onUpdateState, onNavigate }: SharedProps) {
  const isAr = language === 'ar';
  const emps = state.employees.filter((e) => e.orgId === orgId);
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [jobTitle, setJobTitle] = useState('');
  const [roleId, setRoleId] = useState<RoleId>('pharmacist');
  const [tempPassword, setTempPassword] = useState('');
  const [pwDraft, setPwDraft] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim() || !username.trim()) return;
    const res = await addEmployeeLicensed(state, {
      orgId,
      branchId,
      username,
      fullName,
      jobTitle,
      roleId,
      phone: '-',
      pin: tempPassword,
      mustChangePassword: true,
      actor,
    });
    if (!res.ok) { setFeedback({ ok: false, text: res.error }); return; }
    onUpdateState(res.state);
    setFullName(''); setUsername(''); setJobTitle(''); setTempPassword('');
    setFeedback({
      ok: true,
      text: isAr
        ? 'تمت إضافة الموظف وتشفير كلمة المرور (PBKDF2-SHA256). سيُطلب منه تغييرها عند أول دخول.'
        : 'Employee added with salted PBKDF2-SHA256 password hash. Password change required on first login.',
    });
  };

  return (
    <div className="space-y-4">
      <div className="surface-panel rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="text-[var(--text-secondary)]">
          {isAr
            ? 'لإدارة الصلاحيات التفصيلية والأدوار وسجل نشاط المستخدمين، افتح قسم إدارة المستخدمين في الإعدادات.'
            : 'For granular module permissions, custom roles, and user activity history, open Settings → Users & Permissions.'}
        </span>
        <button
          type="button"
          onClick={() => onNavigate?.('settings')}
          className="text-[var(--accent)] font-semibold hover:underline cursor-pointer whitespace-nowrap"
        >
          {isAr ? 'الانتقال إلى الإعدادات ←' : 'Open Settings →'}
        </button>
      </div>

      <form onSubmit={handleAdd} className="surface-panel rounded-lg p-4 flex flex-wrap gap-3 text-xs">
        <input required value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder={isAr ? 'الاسم الكامل *' : 'Full Name *'} className="h-9 px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]" />
        <input required value={username} onChange={(e) => setUsername(e.target.value)} placeholder="Username *" className="h-9 px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-mono" dir="ltr" />
        <input value={jobTitle} onChange={(e) => setJobTitle(e.target.value)} placeholder={isAr ? 'المسمى الوظيفي' : 'Job Title'} className="h-9 px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]" />
        <input required type="password" value={tempPassword} onChange={(e) => setTempPassword(e.target.value)} placeholder={isAr ? 'كلمة مرور مؤقتة (8+)' : 'Temp Password (8+)'} className="h-9 w-40 px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-mono" dir="ltr" />
        <select value={roleId} onChange={(e) => setRoleId(e.target.value as RoleId)} className="h-9 px-2 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]">
          {ROLES.filter((r) => r.id !== 'owner').map((r) => <option key={r.id} value={r.id}>{r.label[language]}</option>)}
        </select>
        <button type="submit" className="h-9 px-4 rounded-md bg-[var(--accent)] text-white dark:text-[#0B1117] font-semibold cursor-pointer">{isAr ? 'إضافة موظف' : 'Add Staff'}</button>
        {feedback && <div className={`w-full font-medium ${feedback.ok ? 'text-[#16A34A]' : 'text-[#DC2626]'}`}>{feedback.text}</div>}
      </form>
      <section className="surface-panel rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <tbody className="divide-y divide-[var(--border-hairline)]">
              {emps.map((emp) => (
                <tr key={emp.id}>
                  <td className="py-3 px-4">
                    <div className="font-semibold">{emp.fullName}</div>
                    {emp.jobTitle && <div className="text-[11px] text-[var(--text-muted)]">{emp.jobTitle}</div>}
                  </td>
                  <td className="py-3 px-4 font-mono text-[var(--text-muted)]" dir="ltr">{emp.username}</td>
                  <td className="py-3 px-4">{ROLES.find((r) => r.id === emp.roleId)?.label[language]}</td>
                  <td className={`py-3 px-4 font-medium ${emp.isActive ? 'text-[#16A34A]' : 'text-[#DC2626]'}`}>
                    {emp.isActive ? (isAr ? 'نشط' : 'Active') : (isAr ? 'معطل' : 'Inactive')}
                  </td>
                  <td className="py-3 px-4 text-end whitespace-nowrap space-x-2 rtl:space-x-reverse">
                    <input
                      type="password"
                      placeholder={isAr ? 'كلمة مرور جديدة' : 'New password'}
                      value={pwDraft[emp.id] ?? ''}
                      onChange={(e) => setPwDraft({ ...pwDraft, [emp.id]: e.target.value })}
                      className="h-7 w-28 px-2 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-mono"
                      dir="ltr"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await updateEmployeeSecurity(state, { orgId, branchId, actor, employeeId: emp.id, newPin: pwDraft[emp.id] ?? '' });
                        if (!res.ok) { setFeedback({ ok: false, text: res.error }); return; }
                        onUpdateState(res.state);
                        setPwDraft({ ...pwDraft, [emp.id]: '' });
                        setFeedback({ ok: true, text: isAr ? `تمت إعادة تعيين كلمة المرور لـ ${emp.username}.` : `Password reset for ${emp.username}.` });
                      }}
                      className="text-[var(--accent)] hover:underline cursor-pointer"
                    >
                      {isAr ? 'تعيين' : 'Reset'}
                    </button>
                    {emp.username !== actor && (
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await updateEmployeeSecurity(state, { orgId, branchId, actor, employeeId: emp.id, isActive: !emp.isActive });
                          if (res.ok) onUpdateState(res.state);
                        }}
                        className="text-[var(--text-secondary)] hover:underline cursor-pointer"
                      >
                        {emp.isActive ? (isAr ? 'تعطيل' : 'Disable') : (isAr ? 'تفعيل' : 'Enable')}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
