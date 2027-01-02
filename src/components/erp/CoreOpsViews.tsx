import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Barcode,
  Calendar,
  CheckCircle2,
  Download,
  FileText,
  Minus,
  Pencil,
  Plus,
  Printer,
  Search,
  Trash2,
} from 'lucide-react';
import { BarcodeLabelModal } from '../BarcodeLabelModal';
import { EditExpiryModal } from './EditExpiryModal';
import { FormField } from './FormField';
import { ReceiptPreview } from './ReceiptPreview';
import { formatMoneyMinor, generateCsvDownload } from '../../bridge/desktopBridge';
import { ERP_MODULES } from '../../data/architectureData';
import {
  lookupProductByBarcode,
  playScannerBeep,
  ScannerKeystrokeDetector,
} from '../../store/barcodeLookup';
import { DEFAULT_BRANDING, PharmacyBranding, resolveBrandName } from '../../store/brandingStore';
import { dispatchThermalReceiptPrint } from '../../store/hardwarePrintService';
import { loadHardwareSettings, saveHardwareSettings } from '../../store/hardwareStore';
import { buildReceiptPrintData } from '../../store/receiptDataBuilder';
import {
  addProductValidated,
  addStockAdjustment,
  bulkImportProductsCsv,
  computeAccountBalanceMinor,
  findAccountByCode,
  localTodayIso,
  postBranchTransfer,
  postSalesReturn,
  postSaleTransaction,
  recordReceiptReprintAudit,
  registerAltBarcodeForProduct,
  updateProduct,
} from '../../store/erpStore';
import {
  calculateContractInvoice,
  formatBpsPercent,
  parseDecimalToMinor,
  parsePercentToBps,
  resolveApplicableRule,
} from '../../store/medicalContractsEngine';
import {
  formatInvoicePaymentSummary,
  getActiveOrgBanks,
  getPaymentMethodLabel,
  PaymentSplitInput,
} from '../../store/paymentsHelper';
import {
  BeneficiaryType,
  ErpModuleId,
  ErpState,
  Language,
  PackagingUnitConfig,
  PermissionId,
  Product,
  RoleId,
  SaleInvoice,
} from '../../types/erp';
import { HardwareSettings } from '../../types/hardware';
import { PackagingUnitsEditor } from './PackagingUnitsEditor';
import {
  buildPackagingEquivalenceLabel,
  formatStockBreakdown,
  getUnitDisplayName,
  hasMultiLevelPackaging,
} from '../../store/packagingUnitsHelper';

interface SharedErpProps {
  state: ErpState;
  language: Language;
  orgId: string;
  branchId: string;
  actor: string;
  roleId?: RoleId;
  permissions?: Set<PermissionId>;
  isSystemAdmin?: boolean;
  branding?: PharmacyBranding;
  onUpdateState: (next: ErpState) => void;
  onNavigate?: (mod: ErpModuleId) => void;
}

const EXPIRY_WARN_DAYS = 90;

function daysUntil(isoDate: string): number {
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  const target = new Date(`${isoDate}T00:00:00`).getTime();
  return Math.round((target - now.getTime()) / (1000 * 60 * 60 * 24));
}

export function DashboardView({ state, language, orgId, branchId, roleId, onNavigate }: SharedErpProps) {
  const isAr = language === 'ar';
  const branchSales = state.sales.filter((s) => s.orgId === orgId && s.branchId === branchId);
  const totalSalesMinor = branchSales.reduce((s, inv) => s + inv.totalMinor, 0);
  const branchBatches = state.batches.filter((b) => b.orgId === orgId && b.branchId === branchId && b.qty > 0);
  const expiringSoon = branchBatches.filter((b) => daysUntil(b.expiryDate) <= EXPIRY_WARN_DAYS);

  const orgProducts = state.products.filter((p) => p.orgId === orgId);
  const lowStockProducts = orgProducts.filter((p) => {
    const qty = branchBatches.filter((b) => b.productId === p.id).reduce((s, b) => s + b.qty, 0);
    return qty <= p.reorderLevel;
  });

  const cashAccId = findAccountByCode(state, orgId, '1010');
  const cashBal = computeAccountBalanceMinor(state, cashAccId).netMinor;
  const pendingOutbox = state.outbox.filter((e) => e.orgId === orgId && (e.status === 'pending' || e.status === 'retry_wait')).length;
  const canOpen = (mod: ErpModuleId) =>
    !roleId || ERP_MODULES.find((m) => m.id === mod)?.permissions[roleId] !== 'None';

  return (
    <div className="space-y-6">
      {/* Live KPI Row */}
      <section className="grid grid-cols-2 lg:grid-cols-4 border border-[var(--border-hairline)] rounded-lg bg-[var(--surface)] divide-y lg:divide-y-0 lg:divide-x divide-[var(--border-hairline)] overflow-hidden">
        <div className="p-5 space-y-1">
          <div className="text-xs text-[var(--text-muted)]">{isAr ? 'مبيعات الفرع (اليوم)' : 'Branch Sales'}</div>
          <div className="text-xl font-bold font-mono tabular-nums text-[var(--text-primary)]" dir="ltr">
            {formatMoneyMinor(totalSalesMinor)}
          </div>
          <div className="text-xs text-[var(--text-secondary)] tabular-nums">
            {branchSales.length} {isAr ? 'فاتورة' : 'invoices'}
          </div>
        </div>
        <div className="p-5 space-y-1">
          <div className="text-xs text-[var(--text-muted)]">{isAr ? 'رصيد الخزن النقدية' : 'Cash Vaults Balance'}</div>
          <div className="text-xl font-bold font-mono tabular-nums text-[var(--text-primary)]" dir="ltr">
            {formatMoneyMinor(cashBal)}
          </div>
          <div className="text-xs text-[var(--text-secondary)]">
            {isAr ? 'مستخرج من الأستاذ العام' : 'From live GL ledger'}
          </div>
        </div>
        <div className="p-5 space-y-1">
          <div className="text-xs text-[var(--text-muted)]">{isAr ? 'تنبيه صلاحية الأدوية (≤ 90 يوم)' : 'Medicine Expiry Alerts (≤ 90d)'}</div>
          <div className={`text-xl font-bold font-mono tabular-nums ${expiringSoon.length > 0 ? 'text-[#D97706] dark:text-[#F59E0B]' : 'text-[var(--text-primary)]'}`}>
            {expiringSoon.length}
          </div>
          <div className="text-xs text-[var(--text-secondary)]">
            {lowStockProducts.length} {isAr ? 'أدوية منخفضة المخزون' : 'low-stock medicines'}
          </div>
        </div>
        <div className="p-5 space-y-1">
          <div className="text-xs text-[var(--text-muted)]">{isAr ? 'أحداث المزامنة المعلقة' : 'Pending Sync Queue'}</div>
          <div className="text-xl font-bold font-mono tabular-nums text-[var(--text-primary)]">
            {pendingOutbox}
          </div>
          <div className="text-xs text-[var(--text-secondary)]">
            {branchBatches.length} {isAr ? 'تشغيلة نشطة' : 'active batches'}
          </div>
        </div>
      </section>

      {/* Quick Actions (RBAC filtered) */}
      {onNavigate && (
        <div className="flex flex-wrap items-center gap-2.5">
          {canOpen('sales_pos') && (
            <button
              type="button"
              onClick={() => onNavigate('sales_pos')}
              className="h-9 px-4 rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white dark:text-[#0B1117] text-xs font-semibold cursor-pointer"
            >
              {isAr ? 'فتح نقطة البيع (POS · F9)' : 'Open POS Checkout (F9)'}
            </button>
          )}
          {canOpen('purchasing') && (
            <button
              type="button"
              onClick={() => onNavigate('purchasing')}
              className="h-9 px-4 rounded-md border border-[var(--border-hairline)] bg-[var(--surface)] hover:bg-[var(--surface-subtle)] text-xs font-medium text-[var(--text-primary)] cursor-pointer"
            >
              {isAr ? 'استلام فاتورة مشتريات' : 'Receive Purchase'}
            </button>
          )}
          {canOpen('inventory') && (
            <button
              type="button"
              onClick={() => onNavigate('inventory')}
              className="h-9 px-4 rounded-md border border-[var(--border-hairline)] bg-[var(--surface)] hover:bg-[var(--surface-subtle)] text-xs font-medium text-[var(--text-primary)] cursor-pointer"
            >
              {isAr ? 'مراجعة التشغيلات والصلاحية' : 'Inspect Batches'}
            </button>
          )}
          {canOpen('reports') && (
            <button
              type="button"
              onClick={() => onNavigate('reports')}
              className="h-9 px-4 rounded-md border border-[var(--border-hairline)] bg-[var(--surface)] hover:bg-[var(--surface-subtle)] text-xs font-medium text-[var(--text-primary)] cursor-pointer"
            >
              {isAr ? 'ميزان المراجعة والتقارير' : 'Trial Balance & Reports'}
            </button>
          )}
        </div>
      )}

      {/* Pharmaceutical Alerts (Audit Log moved exclusively to Settings -> Security -> Audit Log) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        <section className="surface-panel rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] flex items-center justify-between gap-2">
            <span className="text-sm font-semibold">
              {isAr ? 'تنبيه صلاحية الأدوية' : 'Medicine Expiry Alerts'}
            </span>
            {onNavigate && canOpen('inventory') && (
              <button
                type="button"
                onClick={() => onNavigate('inventory')}
                className="text-xs font-medium text-[var(--accent)] hover:underline cursor-pointer"
              >
                {isAr ? 'إدارة المخزون' : 'Inventory'}
              </button>
            )}
          </div>
          {expiringSoon.length === 0 ? (
            <div className="p-6 text-sm text-[var(--text-secondary)]">
              {isAr ? 'لا توجد أدوية مقتربة من انتهاء الصلاحية خلال 90 يوماً.' : 'No medicines approaching expiry within 90 days.'}
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-hairline)]">
              {expiringSoon.map((bat) => {
                const prod = state.products.find((p) => p.id === bat.productId);
                const left = daysUntil(bat.expiryDate);
                const isExpired = left < 0;
                return (
                  <div key={bat.id} className="px-4 py-3 flex items-center justify-between gap-3 text-sm">
                    <div className="min-w-0">
                      <div className="font-medium text-[var(--text-primary)] truncate">
                        {isAr ? prod?.tradeNameAr : prod?.tradeNameEn}
                      </div>
                      <div className="text-xs font-mono text-[var(--text-muted)]" dir="ltr">
                        {bat.lotNumber} · Qty {bat.qty}
                      </div>
                    </div>
                    <span className={`inline-flex items-center gap-1 text-xs font-mono tabular-nums shrink-0 ${isExpired ? 'text-[#DC2626] font-semibold' : 'text-[#D97706] dark:text-[#F59E0B]'}`}>
                      <AlertTriangle className="w-3.5 h-3.5" />
                      {bat.expiryDate} ({left}d)
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="surface-panel rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] flex items-center justify-between gap-2">
            <span className="text-sm font-semibold">
              {isAr ? 'الأدوية منخفضة المخزون' : 'Low-Stock Medicines'}
            </span>
            {onNavigate && canOpen('inventory') && (
              <button
                type="button"
                onClick={() => onNavigate('inventory')}
                className="text-xs font-medium text-[var(--accent)] hover:underline cursor-pointer"
              >
                {isAr ? 'مراجعة المخزون' : 'Review Stock'}
              </button>
            )}
          </div>
          {lowStockProducts.length === 0 ? (
            <div className="p-6 text-sm text-[var(--text-secondary)]">
              {isAr ? 'جميع الأدوية أعلى من حد إعادة الطلب المحدد.' : 'All medicines are above their configured reorder thresholds.'}
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-hairline)]">
              {lowStockProducts.slice(0, 6).map((prod) => {
                const qty = branchBatches.filter((b) => b.productId === prod.id).reduce((s, b) => s + b.qty, 0);
                return (
                  <div key={prod.id} className="px-4 py-3 flex items-center justify-between gap-3 text-sm">
                    <div className="min-w-0">
                      <div className="font-medium text-[var(--text-primary)] truncate">
                        {isAr ? prod.tradeNameAr : prod.tradeNameEn}
                      </div>
                      <div className="text-xs font-mono text-[var(--text-muted)]" dir="ltr">
                        {prod.sku} · {isAr ? `حد إعادة الطلب: ${prod.reorderLevel}` : `Reorder: ${prod.reorderLevel}`}
                      </div>
                    </div>
                    <span className={`text-xs font-mono tabular-nums font-semibold shrink-0 ${qty === 0 ? 'text-[#DC2626]' : 'text-[#D97706] dark:text-[#F59E0B]'}`}>
                      {hasMultiLevelPackaging(prod)
                        ? formatStockBreakdown(qty, prod, language)
                        : (isAr ? `المتاح: ${qty}` : `Qty: ${qty}`)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

export { PosSalesView } from './PosSalesView';


export function ProductsView({ state, language, orgId, branchId, actor, branding, onUpdateState }: SharedErpProps) {
  const isAr = language === 'ar';
  const [query, setQuery] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [editing, setEditing] = useState<Product | null>(null);
  const [labelProduct, setLabelProduct] = useState<Product | null>(null);
  const [editDraft, setEditDraft] = useState({
    tradeNameAr: '',
    tradeNameEn: '',
    genericName: '',
    manufacturer: '',
    dosageStrength: '',
    dosageForm: '',
    packageSize: '',
    category: '',
    barcode: '',
    salePrice: '',
    costPrice: '',
    reorderLevel: '10',
    notes: '',
    requiresRx: false,
    packageUnits: [] as PackagingUnitConfig[],
    defaultPurchaseUnitId: '',
    defaultSaleUnitId: '',
  });
  const [form, setForm] = useState({
    sku: '',
    tradeNameAr: '',
    tradeNameEn: '',
    genericName: '',
    manufacturer: '',
    dosageStrength: '',
    dosageForm: 'أقراص / Tablets',
    packageSize: '',
    category: 'Antibiotics',
    unit: 'Box',
    barcode: '',
    salePrice: '',
    costPrice: '',
    reorderLevel: '10',
    notes: '',
    requiresRx: false,
    packageUnits: [] as PackagingUnitConfig[],
    defaultPurchaseUnitId: '',
    defaultSaleUnitId: '',
  });

  const products = state.products.filter((p) => p.orgId === orgId);
  const filtered = products.filter(
    (p) =>
      p.tradeNameAr.toLowerCase().includes(query.toLowerCase()) ||
      p.tradeNameEn.toLowerCase().includes(query.toLowerCase()) ||
      p.barcode.includes(query)
  );

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.tradeNameAr.trim()) {
      setFeedback({ ok: false, text: isAr ? 'يرجى إدخال الاسم التجاري للدواء.' : 'Please enter the medicine trade name.' });
      return;
    }
    if (!form.barcode.trim()) {
      setFeedback({ ok: false, text: isAr ? 'يرجى مسح أو إدخال الباركود.' : 'Please scan or enter the barcode.' });
      return;
    }
    const saleNum = Number(form.salePrice);
    if (!Number.isFinite(saleNum) || saleNum <= 0) {
      setFeedback({ ok: false, text: isAr ? 'سعر البيع يجب أن يكون رقماً أكبر من صفر.' : 'Sale price must be greater than zero.' });
      return;
    }
    const baseUnitObj = form.packageUnits.length > 0 ? form.packageUnits[form.packageUnits.length - 1] : undefined;
    const baseSaleMinor =
      baseUnitObj && baseUnitObj.salePriceMinor && baseUnitObj.salePriceMinor > 0
        ? baseUnitObj.salePriceMinor
        : Math.round(saleNum * 100);
    const baseCostMinor =
      baseUnitObj && baseUnitObj.purchasePriceMinor && baseUnitObj.purchasePriceMinor > 0
        ? baseUnitObj.purchasePriceMinor
        : Math.round((Number(form.costPrice) > 0 ? Number(form.costPrice) : saleNum * 0.7) * 100);

    const res = await addProductValidated(state, {
      orgId,
      branchId,
      actor,
      sku: form.sku || `MED-${Date.now().toString().slice(-4)}`,
      tradeNameAr: form.tradeNameAr.trim(),
      tradeNameEn: form.tradeNameEn.trim() || form.tradeNameAr.trim(),
      genericName: form.genericName.trim() || '-',
      manufacturer: form.manufacturer.trim() || undefined,
      dosageStrength: form.dosageStrength.trim() || undefined,
      dosageForm: form.dosageForm.trim() || undefined,
      packageSize: form.packageSize.trim() || undefined,
      notes: form.notes.trim() || undefined,
      category: form.category,
      unit: baseUnitObj?.name || form.unit,
      baseUnitName: baseUnitObj ? (isAr ? baseUnitObj.nameAr || baseUnitObj.name : baseUnitObj.name) : undefined,
      defaultPurchaseUnitId: form.defaultPurchaseUnitId || undefined,
      defaultSaleUnitId: form.defaultSaleUnitId || undefined,
      packageUnits: form.packageUnits.length > 0 ? form.packageUnits : undefined,
      barcode: form.barcode.trim(),
      salePriceMinor: baseSaleMinor,
      costPriceMinor: baseCostMinor,
      reorderLevel: Math.max(0, Math.round(Number(form.reorderLevel) || 10)),
      requiresRx: form.requiresRx,
    });
    if (!res.ok) {
      setFeedback({ ok: false, text: res.error });
      return;
    }
    onUpdateState(res.state);
    setShowForm(false);
    setFeedback({ ok: true, text: isAr ? 'تمت إضافة الصنف بنجاح إلى كتالوج المؤسسة.' : 'Medicine added to organization catalog.' });
    setForm({
      sku: '',
      tradeNameAr: '',
      tradeNameEn: '',
      genericName: '',
      manufacturer: '',
      dosageStrength: '',
      dosageForm: 'أقراص / Tablets',
      packageSize: '',
      category: 'Antibiotics',
      unit: 'Box',
      barcode: '',
      salePrice: '',
      costPrice: '',
      reorderLevel: '10',
      notes: '',
      requiresRx: false,
      packageUnits: [],
      defaultPurchaseUnitId: '',
      defaultSaleUnitId: '',
    });
  };

  const startEdit = (p: Product) => {
    setEditing(p);
    setEditDraft({
      tradeNameAr: p.tradeNameAr,
      tradeNameEn: p.tradeNameEn,
      genericName: p.genericName === '-' ? '' : p.genericName,
      manufacturer: p.manufacturer ?? '',
      dosageStrength: p.dosageStrength ?? '',
      dosageForm: p.dosageForm ?? '',
      packageSize: p.packageSize ?? '',
      category: p.category,
      barcode: p.barcode,
      salePrice: (p.salePriceMinor / 100).toFixed(2),
      costPrice: (p.costPriceMinor / 100).toFixed(2),
      reorderLevel: String(p.reorderLevel),
      notes: p.notes ?? '',
      requiresRx: p.requiresRx,
      packageUnits: p.packageUnits ? p.packageUnits.map((u) => ({ ...u })) : [],
      defaultPurchaseUnitId: p.defaultPurchaseUnitId ?? '',
      defaultSaleUnitId: p.defaultSaleUnitId ?? '',
    });
    setFeedback(null);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    const baseUnitObj =
      editDraft.packageUnits.length > 0 ? editDraft.packageUnits[editDraft.packageUnits.length - 1] : undefined;
    const res = await updateProduct(state, {
      orgId,
      branchId,
      actor,
      productId: editing.id,
      tradeNameAr: editDraft.tradeNameAr,
      tradeNameEn: editDraft.tradeNameEn,
      genericName: editDraft.genericName,
      manufacturer: editDraft.manufacturer,
      dosageStrength: editDraft.dosageStrength,
      dosageForm: editDraft.dosageForm,
      packageSize: editDraft.packageSize,
      category: editDraft.category,
      notes: editDraft.notes,
      barcode: editDraft.barcode,
      salePriceMinor: Math.round(Number(editDraft.salePrice) * 100),
      costPriceMinor: Math.round(Number(editDraft.costPrice) * 100),
      reorderLevel: Math.round(Number(editDraft.reorderLevel)),
      requiresRx: editDraft.requiresRx,
      packageUnits: editDraft.packageUnits,
      baseUnitName: baseUnitObj ? (isAr ? baseUnitObj.nameAr || baseUnitObj.name : baseUnitObj.name) : '',
      defaultPurchaseUnitId: editDraft.defaultPurchaseUnitId,
      defaultSaleUnitId: editDraft.defaultSaleUnitId,
    });
    if (!res.ok) {
      setFeedback({ ok: false, text: res.error });
      return;
    }
    onUpdateState(res.state);
    setEditing(null);
    setFeedback({ ok: true, text: isAr ? 'تم تحديث بيانات الصنف بنجاح.' : 'Medicine updated successfully.' });
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search className="w-4 h-4 text-[var(--text-muted)] absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={isAr ? 'ابحث في كتالوج المؤسسة...' : 'Search organization catalog...'}
            className="w-full h-9 ps-9 pe-3 rounded-md border border-[var(--border-hairline)] bg-[var(--surface)] text-sm"
          />
        </div>
        <div className="flex items-center gap-2">
          <label className="h-9 px-3 rounded-md border border-[var(--border-hairline)] bg-[var(--surface)] text-xs font-medium flex items-center gap-1.5 cursor-pointer">
            <span>{isAr ? 'استيراد CSV' : 'Import CSV'}</span>
            <input
              type="file"
              accept=".csv,text/csv"
              className="sr-only"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                const text = await file.text();
                const res = await bulkImportProductsCsv(state, { orgId, branchId, actor, csvText: text });
                onUpdateState(res.state);
                setFeedback({
                  ok: res.imported > 0,
                  text: isAr
                    ? `تم استيراد ${res.imported} صنف (تخطّي ${res.skippedDuplicates} باركود مكرر).`
                    : `Imported ${res.imported} medicine(s) (${res.skippedDuplicates} duplicate barcode(s) skipped).`,
                });
              }}
            />
          </label>
          <button
            type="button"
            onClick={() =>
              generateCsvDownload(
                'pharmacy_products.csv',
                ['barcode', 'tradeNameAr', 'tradeNameEn', 'salePriceSdg', 'generic'],
                products.map((p) => [p.barcode, p.tradeNameAr, p.tradeNameEn, (p.salePriceMinor / 100).toFixed(2), p.genericName])
              )
            }
            className="h-9 px-3 rounded-md border border-[var(--border-hairline)] bg-[var(--surface)] text-xs font-medium flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            {isAr ? 'تصدير CSV' : 'Export CSV'}
          </button>
          <button
            type="button"
            onClick={() => { setShowForm((v) => !v); setEditing(null); setFeedback(null); }}
            className="h-9 px-4 rounded-md bg-[var(--accent)] text-white dark:text-[#0B1117] text-xs font-semibold cursor-pointer"
          >
            {showForm ? (isAr ? 'إلغاء' : 'Cancel') : isAr ? 'إضافة صنف جديد' : 'Add Medicine'}
          </button>
        </div>
      </div>

      {feedback && (
        <div className={`text-xs font-medium ${feedback.ok ? 'text-[#16A34A]' : 'text-[#DC2626]'}`}>
          {feedback.text}
        </div>
      )}

      {showForm && (
        <form onSubmit={handleAdd} className="surface-panel rounded-lg p-5 space-y-4 text-xs">
          <div className="border-b border-[var(--border-hairline)] pb-2">
            <h3 className="text-sm font-bold">{isAr ? 'تسجيل دواء / صنف جديد' : 'Register New Medicine'}</h3>
            <p className="text-[11px] text-[var(--text-muted)]">
              {isAr ? 'الحقول المميزة بعلامة (*) إلزامية. العملة المعتمدة: SDG.' : 'Fields marked with (*) are required. Currency: SDG.'}
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
            <FormField id="prod-ar" label={isAr ? 'الاسم التجاري (عربي)' : 'Arabic Trade Name'} required hint={isAr ? 'كما يظهر على العلبة أو الفاتورة' : 'Displayed on invoices and search'}>
              <input id="prod-ar" required placeholder={isAr ? 'أدخل الاسم التجاري للدواء' : 'Enter trade name'} value={form.tradeNameAr} onChange={(e) => setForm({ ...form, tradeNameAr: e.target.value })} className="h-9 w-full px-3 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)]" />
            </FormField>
            <FormField id="prod-en" label={isAr ? 'الاسم التجاري (إنجليزي)' : 'English Trade Name'}>
              <input id="prod-en" placeholder={isAr ? 'مثال: Amoxil 500mg' : 'e.g. Amoxil 500mg'} value={form.tradeNameEn} onChange={(e) => setForm({ ...form, tradeNameEn: e.target.value })} className="h-9 w-full px-3 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)]" dir="ltr" />
            </FormField>
            <FormField id="prod-gen" label={isAr ? 'المادة الفعالة (Generic / INN)' : 'Active Ingredient (INN)'}>
              <input id="prod-gen" placeholder={isAr ? 'أدخل اسم المادة الفعالة' : 'Enter active ingredient'} value={form.genericName} onChange={(e) => setForm({ ...form, genericName: e.target.value })} className="h-9 w-full px-3 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)]" />
            </FormField>
            <FormField id="prod-mfg" label={isAr ? 'الشركة المصنعة' : 'Manufacturer'}>
              <input id="prod-mfg" placeholder={isAr ? 'أدخل اسم الشركة المصنعة' : 'Enter manufacturer name'} value={form.manufacturer} onChange={(e) => setForm({ ...form, manufacturer: e.target.value })} className="h-9 w-full px-3 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)]" />
            </FormField>
            <FormField id="prod-str" label={isAr ? 'التركيز / القوة' : 'Strength / Concentration'}>
              <input id="prod-str" placeholder={isAr ? 'مثال: 500 mg' : 'e.g. 500 mg'} value={form.dosageStrength} onChange={(e) => setForm({ ...form, dosageStrength: e.target.value })} className="h-9 w-full px-3 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-mono" dir="ltr" />
            </FormField>
            <FormField id="prod-form" label={isAr ? 'الشكل الدوائي' : 'Dosage Form'}>
              <select id="prod-form" value={form.dosageForm} onChange={(e) => setForm({ ...form, dosageForm: e.target.value })} className="h-9 w-full px-2.5 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)]">
                <option value="أقراص / Tablets">{isAr ? 'أقراص (Tablets)' : 'Tablets'}</option>
                <option value="كبسولات / Capsules">{isAr ? 'كبسولات (Capsules)' : 'Capsules'}</option>
                <option value="شراب / Syrup">{isAr ? 'شراب (Syrup)' : 'Syrup'}</option>
                <option value="حقن / Injection">{isAr ? 'حقن (Injection)' : 'Injection'}</option>
                <option value="كريم / مرهم / Cream">{isAr ? 'كريم / مرهم (Cream/Ointment)' : 'Cream / Ointment'}</option>
                <option value="قطرات / Drops">{isAr ? 'قطرات (Drops)' : 'Drops'}</option>
                <option value="أخرى / Other">{isAr ? 'أخرى' : 'Other'}</option>
              </select>
            </FormField>
            <FormField id="prod-bc" label={isAr ? 'الباركود' : 'Barcode'} required hint={isAr ? 'امسح بجهاز الباركود أو أدخل الرقم يدوياً' : 'Scan with reader or type manually'}>
              <input id="prod-bc" required placeholder={isAr ? 'امسح الباركود أو أدخل الرقم يدوياً' : 'Scan or type barcode'} value={form.barcode} onChange={(e) => setForm({ ...form, barcode: e.target.value })} className="h-9 w-full px-3 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-mono" dir="ltr" />
            </FormField>
            <FormField id="prod-sell" label={isAr ? 'سعر البيع (SDG)' : 'Sale Price (SDG)'} required>
              <input id="prod-sell" required type="number" min="0.01" step="0.01" placeholder="0.00" value={form.salePrice} onChange={(e) => setForm({ ...form, salePrice: e.target.value })} className="h-9 w-full px-3 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-mono" dir="ltr" />
            </FormField>
            <FormField id="prod-cost" label={isAr ? 'سعر التكلفة (SDG)' : 'Cost Price (SDG)'} hint={isAr ? 'افتراضياً 70% من سعر البيع إن تُرك فارغاً' : 'Defaults to 70% of sale price if empty'}>
              <input id="prod-cost" type="number" min="0" step="0.01" placeholder="0.00" value={form.costPrice} onChange={(e) => setForm({ ...form, costPrice: e.target.value })} className="h-9 w-full px-3 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-mono" dir="ltr" />
            </FormField>
            <FormField id="prod-pkg" label={isAr ? 'حجم العبوة' : 'Package Size'}>
              <input id="prod-pkg" placeholder={isAr ? 'مثال: 20 قرص / علبة' : 'e.g. 20 tabs / box'} value={form.packageSize} onChange={(e) => setForm({ ...form, packageSize: e.target.value })} className="h-9 w-full px-3 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)]" />
            </FormField>
            <FormField id="prod-cat" label={isAr ? 'التصنيف الدوائي' : 'Category'}>
              <input id="prod-cat" placeholder={isAr ? 'مثال: مضادات حيوية' : 'e.g. Antibiotics'} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className="h-9 w-full px-3 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)]" />
            </FormField>
            <FormField id="prod-reorder" label={isAr ? 'حد إعادة الطلب' : 'Reorder Threshold'} tooltip={isAr ? 'يظهر تنبيه عندما يقل المخزون عن هذا العدد' : 'Alert triggers when sellable stock drops below this'}>
              <input id="prod-reorder" type="number" min="0" placeholder="10" value={form.reorderLevel} onChange={(e) => setForm({ ...form, reorderLevel: e.target.value })} className="h-9 w-full px-3 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-mono" dir="ltr" />
            </FormField>
            <FormField id="prod-notes" label={isAr ? 'ملاحظات إضافية' : 'Additional Notes'} className="md:col-span-3">
              <input id="prod-notes" placeholder={isAr ? 'أدخل أي معلومات إضافية عن الدواء أو شروط التخزين' : 'Enter storage conditions or additional notes'} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className="h-9 w-full px-3 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)]" />
            </FormField>
          </div>
          <PackagingUnitsEditor
            language={language}
            units={form.packageUnits}
            defaultPurchaseUnitId={form.defaultPurchaseUnitId}
            defaultSaleUnitId={form.defaultSaleUnitId}
            fallbackCostMinor={Math.round((Number(form.costPrice) || 0) * 100)}
            fallbackSaleMinor={Math.round((Number(form.salePrice) || 0) * 100)}
            onChangeUnits={(next) => setForm((prev) => ({ ...prev, packageUnits: next }))}
            onChangeDefaultPurchaseUnitId={(id) => setForm((prev) => ({ ...prev, defaultPurchaseUnitId: id }))}
            onChangeDefaultSaleUnitId={(id) => setForm((prev) => ({ ...prev, defaultSaleUnitId: id }))}
          />
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-hairline)]">
            <label className="flex items-center gap-2 text-[var(--text-secondary)]">
              <input type="checkbox" checked={form.requiresRx} onChange={(e) => setForm({ ...form, requiresRx: e.target.checked })} />
              {isAr ? 'يتطلب وصفة طبية (Rx)' : 'Prescription Required (Rx)'}
            </label>
            <button type="submit" className="h-9 px-5 rounded-md bg-[var(--accent)] text-white dark:text-[#0B1117] font-semibold cursor-pointer">
              {isAr ? 'حفظ الصنف' : 'Save Medicine'}
            </button>
          </div>
        </form>
      )}

      {editing && (
        <form onSubmit={handleSaveEdit} className="surface-panel rounded-lg p-5 space-y-4 text-xs">
          <div className="font-semibold text-sm border-b border-[var(--border-hairline)] pb-2">
            {isAr ? `تعديل الصنف: ${editing.tradeNameAr}` : `Edit Medicine: ${editing.tradeNameEn}`}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
            <FormField label={isAr ? 'الاسم التجاري (عربي)' : 'Arabic Trade Name'} required>
              <input required value={editDraft.tradeNameAr} onChange={(e) => setEditDraft({ ...editDraft, tradeNameAr: e.target.value })} placeholder={isAr ? 'أدخل الاسم التجاري للدواء' : 'Enter trade name'} className="h-9 w-full px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]" />
            </FormField>
            <FormField label={isAr ? 'المادة الفعالة' : 'Active Ingredient'}>
              <input value={editDraft.genericName} onChange={(e) => setEditDraft({ ...editDraft, genericName: e.target.value })} placeholder={isAr ? 'أدخل اسم المادة الفعالة' : 'Active ingredient'} className="h-9 w-full px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]" />
            </FormField>
            <FormField label={isAr ? 'الشركة المصنعة' : 'Manufacturer'}>
              <input value={editDraft.manufacturer} onChange={(e) => setEditDraft({ ...editDraft, manufacturer: e.target.value })} placeholder={isAr ? 'أدخل اسم الشركة المصنعة' : 'Manufacturer'} className="h-9 w-full px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]" />
            </FormField>
            <FormField label={isAr ? 'التركيز' : 'Strength'}>
              <input value={editDraft.dosageStrength} onChange={(e) => setEditDraft({ ...editDraft, dosageStrength: e.target.value })} placeholder="500 mg" className="h-9 w-full px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-mono" dir="ltr" />
            </FormField>
            <FormField label={isAr ? 'الباركود' : 'Barcode'} required>
              <input required value={editDraft.barcode} onChange={(e) => setEditDraft({ ...editDraft, barcode: e.target.value })} placeholder={isAr ? 'امسح الباركود أو أدخل الرقم يدوياً' : 'Barcode'} className="h-9 w-full px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-mono" dir="ltr" />
            </FormField>
            <FormField label={isAr ? 'سعر البيع (SDG)' : 'Sale Price (SDG)'} required>
              <input required type="number" step="0.01" min="0.01" value={editDraft.salePrice} onChange={(e) => setEditDraft({ ...editDraft, salePrice: e.target.value })} className="h-9 w-full px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-mono" dir="ltr" />
            </FormField>
            <FormField label={isAr ? 'سعر التكلفة (SDG)' : 'Cost Price (SDG)'} required>
              <input required type="number" step="0.01" min="0" value={editDraft.costPrice} onChange={(e) => setEditDraft({ ...editDraft, costPrice: e.target.value })} className="h-9 w-full px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-mono" dir="ltr" />
            </FormField>
            <FormField label={isAr ? 'حد إعادة الطلب' : 'Reorder Level'} required>
              <input required type="number" min="0" value={editDraft.reorderLevel} onChange={(e) => setEditDraft({ ...editDraft, reorderLevel: e.target.value })} className="h-9 w-full px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-mono" dir="ltr" />
            </FormField>
            <FormField label={isAr ? 'ملاحظات' : 'Notes'}>
              <input value={editDraft.notes} onChange={(e) => setEditDraft({ ...editDraft, notes: e.target.value })} placeholder={isAr ? 'ملاحظات إضافية' : 'Additional notes'} className="h-9 w-full px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]" />
            </FormField>
          </div>
          <PackagingUnitsEditor
            language={language}
            units={editDraft.packageUnits}
            defaultPurchaseUnitId={editDraft.defaultPurchaseUnitId}
            defaultSaleUnitId={editDraft.defaultSaleUnitId}
            fallbackCostMinor={Math.round((Number(editDraft.costPrice) || 0) * 100)}
            fallbackSaleMinor={Math.round((Number(editDraft.salePrice) || 0) * 100)}
            onChangeUnits={(next) => setEditDraft((prev) => ({ ...prev, packageUnits: next }))}
            onChangeDefaultPurchaseUnitId={(id) => setEditDraft((prev) => ({ ...prev, defaultPurchaseUnitId: id }))}
            onChangeDefaultSaleUnitId={(id) => setEditDraft((prev) => ({ ...prev, defaultSaleUnitId: id }))}
            defaultExpanded={editDraft.packageUnits.length > 0}
          />
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-hairline)]">
            <label className="flex items-center gap-2 text-[var(--text-secondary)]">
              <input type="checkbox" checked={editDraft.requiresRx} onChange={(e) => setEditDraft({ ...editDraft, requiresRx: e.target.checked })} />
              {isAr ? 'يتطلب وصفة طبية (Rx)' : 'Prescription Required (Rx)'}
            </label>
            <div className="flex gap-2">
              <button type="button" onClick={() => setEditing(null)} className="h-9 px-3 rounded border border-[var(--border-hairline)] cursor-pointer">
                {isAr ? 'إلغاء' : 'Cancel'}
              </button>
              <button type="submit" className="h-9 px-5 rounded bg-[var(--accent)] text-white dark:text-[#0B1117] font-semibold cursor-pointer">
                {isAr ? 'حفظ التعديلات' : 'Save Changes'}
              </button>
            </div>
          </div>
        </form>
      )}

      <section className="surface-panel rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-[var(--text-muted)]">
                <th className="py-2.5 px-4 text-start font-medium">SKU</th>
                <th className="py-2.5 px-4 text-start font-medium">{isAr ? 'الاسم' : 'Medicine'}</th>
                <th className="py-2.5 px-4 text-start font-medium">{isAr ? 'الباركود' : 'Barcode'}</th>
                <th className="py-2.5 px-4 text-start font-medium">{isAr ? 'التصنيف' : 'Category'}</th>
                <th className="py-2.5 px-4 text-end font-medium">{isAr ? 'سعر البيع' : 'Sale Price'}</th>
                <th className="py-2.5 px-4 text-end font-medium">{isAr ? 'التكلفة' : 'Cost'}</th>
                <th className="py-2.5 px-4 text-end font-medium">{isAr ? 'إجراء' : 'Action'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-hairline)]">
              {filtered.map((p) => {
                const todayIso = localTodayIso();
                const branchSellable = state.batches
                  .filter(
                    (b) =>
                      b.orgId === orgId &&
                      b.branchId === branchId &&
                      b.productId === p.id &&
                      b.qty > 0 &&
                      b.expiryDate >= todayIso
                  )
                  .reduce((s, b) => s + b.qty, 0);
                const isLow = branchSellable <= p.reorderLevel;
                return (
                <tr key={p.id} className="hover:bg-[var(--surface-subtle)]">
                  <td className="py-2.5 px-4 font-mono text-[var(--text-muted)]" dir="ltr">{p.sku}</td>
                  <td className="py-2.5 px-4">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-[var(--text-primary)]">{isAr ? p.tradeNameAr : p.tradeNameEn}</span>
                      {isLow && (
                        <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-[#D97706]" title={isAr ? `المتاح الصالح ${branchSellable} / حد الطلب ${p.reorderLevel}` : `Sellable ${branchSellable} / Reorder ${p.reorderLevel}`}>
                          <AlertTriangle className="w-3 h-3" />
                          {isAr ? `منخفض (${branchSellable})` : `Low (${branchSellable})`}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      {p.genericName}{p.requiresRx ? ' · Rx' : ''} · v{p.version}
                      {hasMultiLevelPackaging(p) && p.packageUnits && (
                        <span className="ms-2 text-[var(--accent)] font-medium">
                          · {buildPackagingEquivalenceLabel(p.packageUnits, language)}
                        </span>
                      )}
                    </div>
                    {hasMultiLevelPackaging(p) && (
                      <div className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                        {isAr ? 'الرصيد:' : 'Stock:'} {formatStockBreakdown(branchSellable, p, language)}
                      </div>
                    )}
                  </td>
                  <td className="py-2.5 px-4 font-mono" dir="ltr">{p.barcode}</td>
                  <td className="py-2.5 px-4 text-[var(--text-secondary)]">{p.category}</td>
                  <td className="py-2.5 px-4 font-mono tabular-nums text-end font-semibold" dir="ltr">{formatMoneyMinor(p.salePriceMinor)}</td>
                  <td className="py-2.5 px-4 font-mono tabular-nums text-end text-[var(--text-secondary)]" dir="ltr">{formatMoneyMinor(p.costPriceMinor)}</td>
                  <td className="py-2.5 px-4 text-end whitespace-nowrap space-x-3 rtl:space-x-reverse">
                    <button type="button" onClick={() => setLabelProduct(p)} className="inline-flex items-center gap-1 text-[var(--text-secondary)] hover:text-[var(--accent)] hover:underline cursor-pointer">
                      <Barcode className="w-3.5 h-3.5" />
                      {isAr ? 'ملصق' : 'Label'}
                    </button>
                    <button type="button" onClick={() => startEdit(p)} className="inline-flex items-center gap-1 text-[var(--accent)] hover:underline cursor-pointer">
                      <Pencil className="w-3 h-3" />
                      {isAr ? 'تعديل' : 'Edit'}
                    </button>
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <BarcodeLabelModal
        product={labelProduct}
        language={language}
        orgName={(() => {
          const o = state.organizations.find((x) => x.id === orgId);
          return resolveBrandName(branding ?? DEFAULT_BRANDING, o, language);
        })()}
        onClose={() => setLabelProduct(null)}
      />
    </div>
  );
}

export type InventoryTabId = 'overview' | 'batches' | 'expiry_alerts' | 'expired' | 'low_stock' | 'movements';

export function InventoryView({
  state,
  language,
  orgId,
  branchId,
  actor,
  permissions,
  isSystemAdmin = false,
  onUpdateState,
  initialTab,
}: SharedErpProps & { initialTab?: InventoryTabId }) {
  const isAr = language === 'ar';
  const canEditExpiry = isSystemAdmin || !permissions || permissions.has('inventory.edit_expiry');
  const [tab, setTab] = useState<InventoryTabId>(initialTab ?? 'overview');
  useEffect(() => {
    if (initialTab) setTab(initialTab);
  }, [initialTab]);
  const [expiryFilter, setExpiryFilter] = useState<'all' | 'healthy' | 'near_expiry' | 'expired'>('all');
  const [adjBatchId, setAdjBatchId] = useState<string | null>(null);
  const [expiryEditBatchId, setExpiryEditBatchId] = useState<string | null>(null);
  const [expirySuccessMsg, setExpirySuccessMsg] = useState<string | null>(null);
  const [adjDelta, setAdjDelta] = useState('0');
  const [adjNote, setAdjNote] = useState('');
  const [err, setErr] = useState<string | null>(null);

  const todayIso = localTodayIso();
  const batches = state.batches
    .filter((b) => b.orgId === orgId && b.branchId === branchId)
    .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));
  const filteredBatches = batches.filter((b) => {
    if (expiryFilter === 'all') return true;
    const d = daysUntil(b.expiryDate);
    if (expiryFilter === 'expired') return b.expiryDate < todayIso;
    if (expiryFilter === 'near_expiry') return b.expiryDate >= todayIso && d <= EXPIRY_WARN_DAYS;
    return b.expiryDate >= todayIso && d > EXPIRY_WARN_DAYS;
  });
  const movements = state.movements.filter((m) => m.orgId === orgId && m.branchId === branchId);

  const submitAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjBatchId) return;
    const res = await addStockAdjustment(state, {
      orgId,
      branchId,
      actor,
      batchId: adjBatchId,
      delta: Math.round(Number(adjDelta)),
      note: adjNote,
    });
    if (!res.ok) {
      setErr(res.error);
      return;
    }
    onUpdateState(res.state);
    setAdjBatchId(null);
    setAdjDelta('0');
    setAdjNote('');
    setErr(null);
  };

  const otherBranches = state.branches.filter((b) => b.orgId === orgId && b.id !== branchId);
  const availableBatches = batches.filter((b) => b.qty > 0 && b.expiryDate >= todayIso);
  const orgTransfers = (state.branchTransfers ?? []).filter((t) => t.orgId === orgId);
  const [trfBatchId, setTrfBatchId] = useState(availableBatches[0]?.id ?? '');
  const [trfToBranch, setTrfToBranch] = useState(otherBranches[0]?.id ?? '');
  const [trfQty, setTrfQty] = useState('5');
  const [trfMsg, setTrfMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (!availableBatches.some((b) => b.id === trfBatchId)) {
      setTrfBatchId(availableBatches[0]?.id ?? '');
    }
    if (!otherBranches.some((b) => b.id === trfToBranch)) {
      setTrfToBranch(otherBranches[0]?.id ?? '');
    }
  }, [branchId, orgId, availableBatches.length, otherBranches.length]);

  const submitTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await postBranchTransfer(state, {
      orgId,
      fromBranchId: branchId,
      toBranchId: trfToBranch || otherBranches[0]?.id || '',
      batchId: trfBatchId || availableBatches[0]?.id || '',
      qty: Math.round(Number(trfQty)),
      actor,
    });
    if (!res.ok) {
      setTrfMsg({ ok: false, text: res.error });
      return;
    }
    onUpdateState(res.state);
    setTrfMsg({
      ok: true,
      text: isAr ? 'تم تحويل المخزون بين الفروع وتسجيل حركتي الصرف والاستلام.' : 'Transfer posted with paired transfer_out & transfer_in movements.',
    });
  };

  const orgProducts = state.products.filter((p) => p.orgId === orgId);
  const activeValidBatches = batches.filter((b) => b.qty > 0 && b.expiryDate >= todayIso);
  const expiryAlertBatches = batches.filter((b) => b.qty > 0 && b.expiryDate >= todayIso && daysUntil(b.expiryDate) <= EXPIRY_WARN_DAYS);
  const expiredBatches = batches.filter((b) => b.qty > 0 && b.expiryDate < todayIso);
  const lowStockRows = orgProducts
    .map((p) => ({
      product: p,
      availableQty: activeValidBatches.filter((b) => b.productId === p.id).reduce((s, b) => s + b.qty, 0),
    }))
    .filter((row) => row.availableQty <= row.product.reorderLevel);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-xs">
          <button type="button" onClick={() => setTab('overview')} className={`h-8 px-3 rounded cursor-pointer font-medium ${tab === 'overview' ? 'bg-[var(--surface)] text-[var(--accent)] font-semibold' : 'text-[var(--text-secondary)]'}`}>
            {isAr ? `مخزون الأدوية (${orgProducts.length})` : `Medicine Inventory (${orgProducts.length})`}
          </button>
          <button type="button" onClick={() => setTab('batches')} className={`h-8 px-3 rounded cursor-pointer font-medium ${tab === 'batches' ? 'bg-[var(--surface)] text-[var(--accent)] font-semibold' : 'text-[var(--text-secondary)]'}`}>
            {isAr ? `إدارة التشغيلات (${batches.length})` : `Batch Management (${batches.length})`}
          </button>
          <button type="button" onClick={() => setTab('expiry_alerts')} className={`h-8 px-3 rounded cursor-pointer font-medium ${tab === 'expiry_alerts' ? 'bg-[var(--surface)] text-[var(--accent)] font-semibold' : 'text-[var(--text-secondary)]'}`}>
            {isAr ? `تنبيه صلاحية الأدوية (${expiryAlertBatches.length})` : `Medicine Expiry Alerts (${expiryAlertBatches.length})`}
          </button>
          <button type="button" onClick={() => setTab('expired')} className={`h-8 px-3 rounded cursor-pointer font-medium ${tab === 'expired' ? 'bg-[var(--surface)] text-[var(--accent)] font-semibold' : 'text-[var(--text-secondary)]'}`}>
            {isAr ? `الأدوية منتهية الصلاحية (${expiredBatches.length})` : `Expired Medicines (${expiredBatches.length})`}
          </button>
          <button type="button" onClick={() => setTab('low_stock')} className={`h-8 px-3 rounded cursor-pointer font-medium ${tab === 'low_stock' ? 'bg-[var(--surface)] text-[var(--accent)] font-semibold' : 'text-[var(--text-secondary)]'}`}>
            {isAr ? `الأدوية منخفضة المخزون (${lowStockRows.length})` : `Low-Stock Medicines (${lowStockRows.length})`}
          </button>
          <button type="button" onClick={() => setTab('movements')} className={`h-8 px-3 rounded cursor-pointer font-medium ${tab === 'movements' ? 'bg-[var(--surface)] text-[var(--accent)] font-semibold' : 'text-[var(--text-secondary)]'}`}>
            {isAr ? `حركة المخزون (${movements.length})` : `Stock Movements (${movements.length})`}
          </button>
        </div>
        <button
          type="button"
          onClick={() => {
            if (tab === 'batches') {
              generateCsvDownload(
                'inventory_batches.csv',
                ['Lot', 'Product', 'Warehouse', 'Expiry', 'Qty', 'Unit Cost SDG'],
                batches.map((b) => [
                  b.lotNumber,
                  state.products.find((p) => p.id === b.productId)?.tradeNameEn ?? b.productId,
                  b.warehouse,
                  b.expiryDate,
                  b.qty,
                  (b.unitCostMinor / 100).toFixed(2),
                ])
              );
            } else {
              generateCsvDownload(
                'stock_movements.csv',
                ['Type', 'Ref', 'Delta', 'Note', 'Actor', 'Created At'],
                movements.map((m) => [m.type, m.refDoc, m.qtyDelta, m.note, m.createdBy, m.createdAt])
              );
            }
          }}
          className="h-9 px-3 rounded-md border border-[var(--border-hairline)] bg-[var(--surface)] text-xs font-medium flex items-center gap-1.5 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          {isAr ? 'تصدير CSV' : 'Export CSV'}
        </button>
      </div>

      {otherBranches.length > 0 && batches.length > 0 && (
        <form onSubmit={submitTransfer} className="surface-panel rounded-lg p-4 flex flex-wrap items-end gap-3 text-xs">
          {availableBatches.length === 0 ? (
            <div className="w-full text-[#DC2626] font-medium">
              {isAr
                ? 'لا توجد تشغيلات صالحة (غير منتهية الصلاحية) متاحة للتحويل بين الفروع.'
                : 'No valid non-expired batches are currently available to transfer.'}
            </div>
          ) : (
            <>
              <div className="space-y-1 flex-1 min-w-[180px]">
                <label className="block text-[var(--text-muted)]">{isAr ? 'تحويل تشغيلة صالحة إلى فرع آخر' : 'Transfer Valid Batch to Branch'}</label>
                <select value={trfBatchId} onChange={(e) => setTrfBatchId(e.target.value)} className="h-9 w-full px-2 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]">
                  {availableBatches.map((b) => (
                    <option key={b.id} value={b.id}>{b.lotNumber} (Qty: {b.qty} · Exp: {b.expiryDate})</option>
                  ))}
                </select>
              </div>
              <div className="space-y-1 min-w-[160px]">
                <label className="block text-[var(--text-muted)]">{isAr ? 'الفرع المستلم' : 'Destination'}</label>
                <select value={trfToBranch} onChange={(e) => setTrfToBranch(e.target.value)} className="h-9 w-full px-2 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]">
                  {otherBranches.map((br) => (
                    <option key={br.id} value={br.id}>{br.code} — {isAr ? br.nameAr : br.nameEn}</option>
                  ))}
                </select>
              </div>
              <div className="space-y-1 w-24">
                <label className="block text-[var(--text-muted)]">{isAr ? 'الكمية' : 'Qty'}</label>
                <input type="number" min="1" step="1" value={trfQty} onChange={(e) => setTrfQty(e.target.value)} className="h-9 w-full px-2 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-mono" dir="ltr" />
              </div>
              <button type="submit" className="h-9 px-4 rounded-md bg-[var(--accent)] text-white dark:text-[#0B1117] font-semibold cursor-pointer">
                {isAr ? 'تنفيذ التحويل' : 'Transfer'}
              </button>
            </>
          )}
          {trfMsg && (
            <div className={`w-full font-medium ${trfMsg.ok ? 'text-[var(--accent)]' : 'text-[#DC2626]'}`}>
              {trfMsg.text}
            </div>
          )}
        </form>
      )}

      {adjBatchId && (
        <form onSubmit={submitAdjustment} className="surface-panel rounded-lg p-4 flex flex-wrap items-end gap-3 text-xs">
          <div className="space-y-1">
            <label className="block text-[var(--text-muted)]">{isAr ? 'الكمية (+ / -)' : 'Qty Delta (+ / -)'}</label>
            <input type="number" value={adjDelta} onChange={(e) => setAdjDelta(e.target.value)} className="h-9 w-28 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-mono" dir="ltr" />
          </div>
          <div className="space-y-1 flex-1 min-w-[200px]">
            <label className="block text-[var(--text-muted)]">{isAr ? 'سبب التسوية' : 'Adjustment Reason'}</label>
            <input value={adjNote} onChange={(e) => setAdjNote(e.target.value)} placeholder={isAr ? 'جرد دوري / تالف...' : 'Stocktake / damage...'} className="h-9 w-full px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]" />
          </div>
          <button type="submit" className="h-9 px-4 rounded-md bg-[var(--accent)] text-white dark:text-[#0B1117] font-semibold cursor-pointer">
            {isAr ? 'تسجيل الحركة' : 'Post Adjustment'}
          </button>
          <button type="button" onClick={() => { setAdjBatchId(null); setErr(null); }} className="h-9 px-3 rounded-md border border-[var(--border-hairline)] cursor-pointer">
            {isAr ? 'إلغاء' : 'Cancel'}
          </button>
          {err && <div className="w-full text-[#DC2626] font-medium">{err}</div>}
        </form>
      )}

      {tab === 'overview' && (
        <section className="surface-panel rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-[var(--text-muted)]">
                  <th className="py-2.5 px-4 text-start font-medium">{isAr ? 'الدواء / المستحضر' : 'Medicine'}</th>
                  <th className="py-2.5 px-4 text-start font-medium">SKU</th>
                  <th className="py-2.5 px-4 text-end font-medium">{isAr ? 'التشغيلات النشطة' : 'Active Batches'}</th>
                  <th className="py-2.5 px-4 text-end font-medium">{isAr ? 'الرصيد المتاح' : 'Available Stock'}</th>
                  <th className="py-2.5 px-4 text-end font-medium">{isAr ? 'حد إعادة الطلب' : 'Reorder Level'}</th>
                  <th className="py-2.5 px-4 text-start font-medium">{isAr ? 'حالة المخزون' : 'Stock Status'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)]">
                {orgProducts.map((p) => {
                  const prodBatches = activeValidBatches.filter((b) => b.productId === p.id);
                  const totalQty = prodBatches.reduce((s, b) => s + b.qty, 0);
                  const isLow = totalQty <= p.reorderLevel;
                  return (
                    <tr key={p.id} className="hover:bg-[var(--surface-subtle)]">
                      <td className="py-2.5 px-4 font-semibold">{isAr ? p.tradeNameAr : p.tradeNameEn}</td>
                      <td className="py-2.5 px-4 font-mono text-[var(--text-muted)]" dir="ltr">{p.sku}</td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-end">{prodBatches.length}</td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-end font-semibold">
                        <div>{totalQty}</div>
                        {hasMultiLevelPackaging(p) && (
                          <div className="text-[10px] font-sans font-normal text-[var(--text-muted)]">
                            {formatStockBreakdown(totalQty, p, language)}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-end text-[var(--text-muted)]">{p.reorderLevel}</td>
                      <td className="py-2.5 px-4">
                        <span className={`inline-flex px-2 py-0.5 rounded border text-[11px] font-semibold ${totalQty === 0 ? 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/25' : isLow ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/25' : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25'}`}>
                          {totalQty === 0
                            ? (isAr ? 'نفد المخزون' : 'Out of Stock')
                            : isLow
                              ? (isAr ? 'منخفض المخزون' : 'Low Stock')
                              : (isAr ? 'متوفر' : 'In Stock')}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {tab === 'expiry_alerts' && (
        <section className="surface-panel rounded-lg overflow-hidden">
          <div className="px-4 py-2.5 border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-xs font-semibold text-[var(--text-secondary)]">
            {isAr ? `الأدوية المقتربة من انتهاء الصلاحية (≤ ${EXPIRY_WARN_DAYS} يوماً)` : `Medicines Approaching Expiry (≤ ${EXPIRY_WARN_DAYS} days)`}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-[var(--text-muted)]">
                  <th className="py-2.5 px-4 text-start font-medium">{isAr ? 'اسم الدواء' : 'Medicine Name'}</th>
                  <th className="py-2.5 px-4 text-start font-medium">{isAr ? 'رقم التشغيلة' : 'Batch Number'}</th>
                  <th className="py-2.5 px-4 text-start font-medium">{isAr ? 'تاريخ الانتهاء' : 'Expiry Date'}</th>
                  <th className="py-2.5 px-4 text-end font-medium">{isAr ? 'المدة المتبقية' : 'Time Remaining'}</th>
                  <th className="py-2.5 px-4 text-end font-medium">{isAr ? 'الكمية المتاحة' : 'Available Qty'}</th>
                  <th className="py-2.5 px-4 text-start font-medium">{isAr ? 'حالة التنبيه' : 'Alert Status'}</th>
                  {canEditExpiry && <th className="py-2.5 px-4 text-end font-medium">{isAr ? 'إجراء' : 'Action'}</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)]">
                {expiryAlertBatches.length === 0 ? (
                  <tr>
                    <td colSpan={canEditExpiry ? 7 : 6} className="py-8 text-center text-[var(--text-muted)]">
                      {isAr ? 'لا توجد تشغيلات مقتربة من انتهاء الصلاحية حالياً.' : 'No medicine batches are currently approaching expiry.'}
                    </td>
                  </tr>
                ) : (
                  expiryAlertBatches.map((b) => {
                    const prod = state.products.find((p) => p.id === b.productId);
                    const left = daysUntil(b.expiryDate);
                    const critical = left <= 30;
                    return (
                      <tr key={b.id} className="hover:bg-[var(--surface-subtle)]">
                        <td className="py-2.5 px-4 font-semibold">{isAr ? prod?.tradeNameAr : prod?.tradeNameEn}</td>
                        <td className="py-2.5 px-4 font-mono" dir="ltr">{b.lotNumber}</td>
                        <td className="py-2.5 px-4 font-mono tabular-nums" dir="ltr">{b.expiryDate}</td>
                        <td className={`py-2.5 px-4 font-mono tabular-nums text-end font-semibold ${critical ? 'text-[#DC2626]' : 'text-[#D97706]'}`}>
                          {isAr ? `${left} يوم` : `${left} days`}
                        </td>
                        <td className="py-2.5 px-4 font-mono tabular-nums text-end font-semibold">
                          <div>{b.qty}</div>
                          {hasMultiLevelPackaging(prod) && (
                            <div className="text-[10px] font-sans font-normal text-[var(--text-muted)]">
                              {formatStockBreakdown(b.qty, prod, language)}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-4">
                          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] font-semibold ${critical ? 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/25' : 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/25'}`}>
                            <AlertTriangle className="w-3 h-3" />
                            <span>{critical ? (isAr ? 'عاجل (≤30 يوم)' : 'Urgent (≤30d)') : (isAr ? 'تنبيه صلاحية' : 'Expiry Alert')}</span>
                          </span>
                        </td>
                        {canEditExpiry && (
                          <td className="py-2.5 px-4 text-end whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => setExpiryEditBatchId(b.id)}
                              className="inline-flex items-center gap-1 text-[var(--accent)] hover:underline cursor-pointer"
                            >
                              <Calendar className="w-3.5 h-3.5" />
                              {isAr ? 'تعديل تاريخ الصلاحية' : 'Edit Expiry Date'}
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {tab === 'expired' && (
        <section className="surface-panel rounded-lg overflow-hidden">
          <div className="px-4 py-2.5 border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-xs font-semibold text-[#DC2626]">
            {isAr ? 'الأدوية والتشغيلات منتهية الصلاحية (محظورة من الصرف)' : 'Expired Medicines & Batches (Blocked from Dispensing)'}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-[var(--text-muted)]">
                  <th className="py-2.5 px-4 text-start font-medium">{isAr ? 'اسم الدواء' : 'Medicine Name'}</th>
                  <th className="py-2.5 px-4 text-start font-medium">{isAr ? 'رقم التشغيلة' : 'Batch Number'}</th>
                  <th className="py-2.5 px-4 text-start font-medium">{isAr ? 'تاريخ الانتهاء' : 'Expiry Date'}</th>
                  <th className="py-2.5 px-4 text-end font-medium">{isAr ? 'الكمية' : 'Qty'}</th>
                  <th className="py-2.5 px-4 text-end font-medium">{isAr ? 'إجراء' : 'Action'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)]">
                {expiredBatches.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-[var(--text-muted)]">
                      {isAr ? 'لا توجد أدوية منتهية الصلاحية في المخزون.' : 'No expired medicines found in inventory.'}
                    </td>
                  </tr>
                ) : (
                  expiredBatches.map((b) => {
                    const prod = state.products.find((p) => p.id === b.productId);
                    return (
                      <tr key={b.id} className="hover:bg-[var(--surface-subtle)]">
                        <td className="py-2.5 px-4 font-semibold">{isAr ? prod?.tradeNameAr : prod?.tradeNameEn}</td>
                        <td className="py-2.5 px-4 font-mono" dir="ltr">{b.lotNumber}</td>
                        <td className="py-2.5 px-4 font-mono tabular-nums text-[#DC2626] font-semibold" dir="ltr">{b.expiryDate}</td>
                        <td className="py-2.5 px-4 font-mono tabular-nums text-end font-semibold">
                          <div>{b.qty}</div>
                          {hasMultiLevelPackaging(prod) && (
                            <div className="text-[10px] font-sans font-normal text-[var(--text-muted)]">
                              {formatStockBreakdown(b.qty, prod, language)}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-end whitespace-nowrap space-x-3 rtl:space-x-reverse">
                          {canEditExpiry && (
                            <button
                              type="button"
                              onClick={() => setExpiryEditBatchId(b.id)}
                              className="inline-flex items-center gap-1 text-[var(--accent)] hover:underline cursor-pointer"
                            >
                              <Calendar className="w-3.5 h-3.5" />
                              {isAr ? 'تعديل تاريخ الصلاحية' : 'Edit Expiry Date'}
                            </button>
                          )}
                          <button type="button" onClick={() => setAdjBatchId(b.id)} className="text-[#DC2626] hover:underline cursor-pointer">
                            {isAr ? 'تسوية / إتلاف' : 'Adjust'}
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {tab === 'low_stock' && (
        <section className="surface-panel rounded-lg overflow-hidden">
          <div className="px-4 py-2.5 border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-xs font-semibold text-[var(--text-secondary)]">
            {isAr ? 'الأدوية التي وصلت إلى حد إعادة الطلب أو دونه' : 'Medicines At or Below Reorder Threshold'}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-[var(--text-muted)]">
                  <th className="py-2.5 px-4 text-start font-medium">{isAr ? 'اسم الدواء' : 'Medicine Name'}</th>
                  <th className="py-2.5 px-4 text-start font-medium">SKU</th>
                  <th className="py-2.5 px-4 text-end font-medium">{isAr ? 'الرصيد المتاح' : 'Available Stock'}</th>
                  <th className="py-2.5 px-4 text-end font-medium">{isAr ? 'حد إعادة الطلب' : 'Reorder Level'}</th>
                  <th className="py-2.5 px-4 text-start font-medium">{isAr ? 'الحالة' : 'Status'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)]">
                {lowStockRows.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-[var(--text-muted)]">
                      {isAr ? 'لا توجد أدوية منخفضة المخزون حالياً.' : 'No low-stock medicines at this time.'}
                    </td>
                  </tr>
                ) : (
                  lowStockRows.map(({ product, availableQty }) => (
                    <tr key={product.id} className="hover:bg-[var(--surface-subtle)]">
                      <td className="py-2.5 px-4 font-semibold">{isAr ? product.tradeNameAr : product.tradeNameEn}</td>
                      <td className="py-2.5 px-4 font-mono text-[var(--text-muted)]" dir="ltr">{product.sku}</td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-end font-semibold">
                        <div>{availableQty}</div>
                        {hasMultiLevelPackaging(product) && (
                          <div className="text-[10px] font-sans font-normal text-[var(--text-muted)]">
                            {formatStockBreakdown(availableQty, product, language)}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-end text-[var(--text-muted)]">{product.reorderLevel}</td>
                      <td className="py-2.5 px-4">
                        <span className={`inline-flex px-2 py-0.5 rounded border text-[11px] font-semibold ${availableQty === 0 ? 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/25' : 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/25'}`}>
                          {availableQty === 0 ? (isAr ? 'نفد المخزون' : 'Out of Stock') : (isAr ? 'منخفض المخزون' : 'Low Stock')}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {tab === 'batches' && (
        <section className="surface-panel rounded-lg overflow-hidden">
          <div className="px-4 py-2.5 border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-[var(--text-secondary)]">
              {isAr ? `التشغيلات المعروضة: ${filteredBatches.length} / ${batches.length}` : `Showing ${filteredBatches.length} / ${batches.length} batches`}
            </span>
            <select
              aria-label={isAr ? 'تصفية حسب حالة الصلاحية' : 'Filter by expiry status'}
              value={expiryFilter}
              onChange={(e) => setExpiryFilter(e.target.value as 'all' | 'healthy' | 'near_expiry' | 'expired')}
              className="h-8 px-2 rounded border border-[var(--border-hairline)] bg-[var(--surface)] text-xs"
            >
              <option value="all">{isAr ? 'كل الحالات' : 'All statuses'}</option>
              <option value="healthy">{isAr ? `سليمة (>${EXPIRY_WARN_DAYS} يوم)` : `Healthy (>${EXPIRY_WARN_DAYS}d)`}</option>
              <option value="near_expiry">{isAr ? `تنبيه صلاحية (≤${EXPIRY_WARN_DAYS} يوم)` : `Expiry alert (≤${EXPIRY_WARN_DAYS}d)`}</option>
              <option value="expired">{isAr ? 'منتهية الصلاحية (محظورة)' : 'Expired (blocked)'}</option>
            </select>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-[var(--text-muted)]">
                  <th className="py-2.5 px-4 text-start font-medium">{isAr ? 'الدواء' : 'Medicine'}</th>
                  <th className="py-2.5 px-4 text-start font-medium">{isAr ? 'رقم التشغيلة' : 'Batch No'}</th>
                  <th className="py-2.5 px-4 text-start font-medium">{isAr ? 'المستودع' : 'Warehouse'}</th>
                  <th className="py-2.5 px-4 text-start font-medium">{isAr ? 'تاريخ الانتهاء' : 'Expiry'}</th>
                  <th className="py-2.5 px-4 text-end font-medium">{isAr ? 'الكمية' : 'Qty'}</th>
                  <th className="py-2.5 px-4 text-end font-medium">{isAr ? 'إجراء' : 'Action'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)]">
                {filteredBatches.map((b) => {
                  const prod = state.products.find((p) => p.id === b.productId);
                  const d = daysUntil(b.expiryDate);
                  const isExpired = b.expiryDate < todayIso;
                  return (
                    <tr key={b.id} className="hover:bg-[var(--surface-subtle)]">
                      <td className="py-2.5 px-4 font-semibold">{isAr ? prod?.tradeNameAr : prod?.tradeNameEn}</td>
                      <td className="py-2.5 px-4 font-mono" dir="ltr">{b.lotNumber}</td>
                      <td className="py-2.5 px-4 text-[var(--text-secondary)]">{b.warehouse}</td>
                      <td className={`py-2.5 px-4 font-mono tabular-nums ${isExpired ? 'text-[#DC2626] font-semibold' : d <= EXPIRY_WARN_DAYS ? 'text-[#D97706]' : 'text-[var(--text-secondary)]'}`} dir="ltr">
                        {b.expiryDate} ({d}d){isExpired ? (isAr ? ' · منتهية' : ' · EXPIRED') : ''}
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-end font-semibold">
                        <div>{b.qty}</div>
                        {hasMultiLevelPackaging(prod) && (
                          <div className="text-[10px] font-sans font-normal text-[var(--text-muted)]">
                            {formatStockBreakdown(b.qty, prod, language)}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-end whitespace-nowrap space-x-3 rtl:space-x-reverse">
                        {canEditExpiry && (
                          <button
                            type="button"
                            onClick={() => setExpiryEditBatchId(b.id)}
                            className="inline-flex items-center gap-1 text-[var(--accent)] hover:underline cursor-pointer"
                          >
                            <Calendar className="w-3.5 h-3.5" />
                            {isAr ? 'تعديل تاريخ الصلاحية' : 'Edit Expiry Date'}
                          </button>
                        )}
                        <button type="button" onClick={() => setAdjBatchId(b.id)} className="text-[var(--text-secondary)] hover:underline cursor-pointer">
                          {isAr ? 'تسوية' : 'Adjust'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {filteredBatches.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-6 text-center text-[var(--text-muted)]">
                      {isAr ? 'لا توجد تشغيلات مطابقة لعامل التصفية.' : 'No batches match the selected filter.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {tab === 'movements' && (
        <section className="surface-panel rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-[var(--text-muted)]">
                  <th className="py-2.5 px-4 text-start font-medium">{isAr ? 'نوع الحركة' : 'Movement Type'}</th>
                  <th className="py-2.5 px-4 text-start font-medium">{isAr ? 'المرجع' : 'Ref'}</th>
                  <th className="py-2.5 px-4 text-end font-medium">{isAr ? 'التغير' : 'Delta'}</th>
                  <th className="py-2.5 px-4 text-start font-medium">{isAr ? 'ملاحظة' : 'Note'}</th>
                  <th className="py-2.5 px-4 text-start font-medium">{isAr ? 'المستخدم' : 'User'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)]">
                {movements.map((m) => (
                  <tr key={m.id}>
                    <td className="py-2.5 px-4 font-mono">{m.type}</td>
                    <td className="py-2.5 px-4 font-mono" dir="ltr">{m.refDoc}</td>
                    <td className={`py-2.5 px-4 font-mono tabular-nums text-end font-semibold ${m.qtyDelta < 0 ? 'text-[#DC2626]' : 'text-[#16A34A]'}`} dir="ltr">
                      <div>{m.qtyDelta > 0 ? `+${m.qtyDelta}` : m.qtyDelta}</div>
                      {m.unitName && m.unitQty && (m.conversionFactor ?? 1) > 1 && (
                        <div className="text-[10px] font-sans font-normal text-[var(--text-muted)]">
                          {m.unitQty} {m.unitName} (×{m.conversionFactor})
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-[var(--text-secondary)]">
                      {m.note}
                      {m.unitName && (m.conversionFactor ?? 1) > 1 && (
                        <span className="ms-1 text-[10px] text-[var(--text-muted)]">
                          [{getUnitDisplayName({ name: m.unitName, nameAr: m.unitName }, language)}]
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[var(--text-muted)]">{m.createdBy}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {orgTransfers.length > 0 && (
        <section className="surface-panel rounded-lg overflow-hidden">
          <div className="px-4 py-2.5 border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-xs font-semibold">
            {isAr ? `سجل التحويلات بين الفروع (${orgTransfers.length})` : `Inter-Branch Transfers (${orgTransfers.length})`}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <tbody className="divide-y divide-[var(--border-hairline)]">
                {orgTransfers.slice(0, 10).map((t) => {
                  const fromCode = state.branches.find((b) => b.id === t.fromBranchId)?.code ?? t.fromBranchId;
                  const toCode = state.branches.find((b) => b.id === t.toBranchId)?.code ?? t.toBranchId;
                  const prodName = state.products.find((p) => p.id === t.productId)?.tradeNameEn ?? t.productId;
                  return (
                    <tr key={t.id}>
                      <td className="py-2 px-4 font-mono font-semibold" dir="ltr">{t.transferNo}</td>
                      <td className="py-2 px-4 font-mono" dir="ltr">{fromCode} → {toCode}</td>
                      <td className="py-2 px-4">{prodName} ({t.lotNumber})</td>
                      <td className="py-2 px-4 font-mono tabular-nums text-end font-semibold">{t.qty}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {expirySuccessMsg && (
        <div className="px-4 py-2.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 text-xs font-medium">
          {expirySuccessMsg}
        </div>
      )}

      <EditExpiryModal
        batch={expiryEditBatchId ? batches.find((b) => b.id === expiryEditBatchId) ?? null : null}
        product={(() => {
          const target = batches.find((b) => b.id === expiryEditBatchId);
          return target ? state.products.find((p) => p.id === target.productId) : undefined;
        })()}
        state={state}
        orgId={orgId}
        branchId={branchId}
        actor={actor}
        language={language}
        onClose={() => setExpiryEditBatchId(null)}
        onUpdated={(next, message) => {
          onUpdateState(next);
          setExpirySuccessMsg(message);
        }}
      />
    </div>
  );
}
