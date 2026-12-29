import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Barcode,
  Calendar,
  CheckCircle2,
  Download,
  Minus,
  Pencil,
  Plus,
  Printer,
  Search,
  Trash2,
} from 'lucide-react';
import { BarcodeLabelModal } from '../BarcodeLabelModal';
import { EditExpiryModal } from './EditExpiryModal';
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
  PermissionId,
  Product,
  RoleId,
  SaleInvoice,
} from '../../types/erp';
import { HardwareSettings } from '../../types/hardware';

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
                      {isAr ? `المتاح: ${qty}` : `Qty: ${qty}`}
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

export function PosSalesView({
  state,
  language,
  orgId,
  branchId,
  actor,
  permissions,
  isSystemAdmin,
  branding,
  onUpdateState,
  onNavigate,
}: SharedErpProps) {
  const isAr = language === 'ar';
  const canInvoiceContract = Boolean(isSystemAdmin || !permissions || permissions.has('contracts.invoice'));
  const canOverrideContract = Boolean(isSystemAdmin || permissions?.has('contracts.override'));
  const canAddProducts = Boolean(isSystemAdmin || permissions?.has('products.add'));

  const [hardwareSettings, setHardwareSettings] = useState<HardwareSettings>(() => loadHardwareSettings());
  const [scannerEnabled, setScannerEnabled] = useState<boolean>(() => loadHardwareSettings().scanner.enabledByDefault);
  const [lastScanBadge, setLastScanBadge] = useState<{ barcode: string; status: 'ok' | 'err'; label: string } | null>(null);
  const [unknownBarcode, setUnknownBarcode] = useState<string | null>(null);
  const [linkTargetProductId, setLinkTargetProductId] = useState<string>('');
  const [printStatus, setPrintStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [isPrinting, setIsPrinting] = useState(false);
  const [lastReceiptIsReprint, setLastReceiptIsReprint] = useState(false);
  const [lastReceiptPrintedOnce, setLastReceiptPrintedOnce] = useState(false);
  const [lastReceiptPaidOverride, setLastReceiptPaidOverride] = useState<number | undefined>(undefined);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const scannerDetectorRef = useRef(new ScannerKeystrokeDetector());

  const [query, setQuery] = useState('');
  const [cart, setCart] = useState<{ productId: string; qty: number }[]>([]);
  const [customerId, setCustomerId] = useState<string>('');
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'bank' | 'credit'>('cash');
  const [selectedBankId, setSelectedBankId] = useState<string>('');
  const [bankReferenceNo, setBankReferenceNo] = useState<string>('');
  const [mixedMode, setMixedMode] = useState<boolean>(false);
  const [splitRows, setSplitRows] = useState<{ id: string; method: 'cash' | 'bank' | 'credit'; bankId: string; amount: string; ref: string }[]>([]);
  const [tenderedCash, setTenderedCash] = useState<string>('');
  const [receiptQuery, setReceiptQuery] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [lastReceipt, setLastReceipt] = useState<SaleInvoice | null>(null);

  // Medical Contract Invoice state (zero hardcoded percentages or limits — all loaded from DB/state)
  const [invoiceType, setInvoiceType] = useState<'cash' | 'medical_contract'>('cash');
  const [discountInput, setDiscountInput] = useState<string>('');
  const [selectedInstId, setSelectedInstId] = useState<string>('');
  const [beneficiaryCode, setBeneficiaryCode] = useState<string>('');
  const [beneficiaryName, setBeneficiaryName] = useState<string>('');
  const [beneficiaryType, setBeneficiaryType] = useState<BeneficiaryType>('employee');
  const [relationship, setRelationship] = useState<'same_person' | 'first_degree_relative' | ''>('');
  const [overrideEnabled, setOverrideEnabled] = useState(false);
  const [overridePatientPct, setOverridePatientPct] = useState('');
  const [overrideReason, setOverrideReason] = useState('');

  const activeBanks = useMemo(() => getActiveOrgBanks(state.banks, orgId), [state.banks, orgId]);

  const products = state.products.filter((p) => p.orgId === orgId);
  const customers = state.customers.filter((c) => c.orgId === orgId);
  const activeInstitutions = useMemo(
    () => (state.medicalInstitutions ?? []).filter((i) => i.orgId === orgId && i.status === 'active'),
    [state.medicalInstitutions, orgId],
  );
  const contractRules = useMemo(
    () => (state.medicalContractRules ?? []).filter((r) => r.orgId === orgId),
    [state.medicalContractRules, orgId],
  );
  const selectedInst = activeInstitutions.find((i) => i.id === selectedInstId) ?? activeInstitutions[0] ?? null;

  const todayIso = localTodayIso();

  const getAvailable = (productId: string) =>
    state.batches
      .filter(
        (b) =>
          b.orgId === orgId &&
          b.branchId === branchId &&
          b.productId === productId &&
          b.qty > 0 &&
          b.expiryDate >= todayIso
      )
      .reduce((s, b) => s + b.qty, 0);

  const getExpiredQty = (productId: string) =>
    state.batches
      .filter(
        (b) =>
          b.orgId === orgId &&
          b.branchId === branchId &&
          b.productId === productId &&
          b.qty > 0 &&
          b.expiryDate < todayIso
      )
      .reduce((s, b) => s + b.qty, 0);

  const filteredProducts = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) =>
        p.tradeNameAr.toLowerCase().includes(q) ||
        p.tradeNameEn.toLowerCase().includes(q) ||
        p.barcode.includes(q) ||
        (p.altBarcodes ?? []).some((b) => b.toLowerCase().includes(q)) ||
        (p.internalCode ?? '').toLowerCase().includes(q) ||
        p.genericName.toLowerCase().includes(q)
    );
  }, [products, query]);

  const addToCart = (productId: string) => {
    setError(null);
    const sellable = getAvailable(productId);
    const currentInCart = cart.find((i) => i.productId === productId)?.qty ?? 0;
    if (currentInCart + 1 > sellable) {
      const prod = products.find((p) => p.id === productId);
      const expQty = getExpiredQty(productId);
      setError(
        expQty > 0 && sellable === 0
          ? isAr
            ? `تعذّر إضافة ${prod?.tradeNameAr ?? ''}: المتوفر فقط منتهي الصلاحية (${expQty}) وتم حظره للسلامة.`
            : `Cannot add ${prod?.tradeNameEn ?? ''}: only expired stock (${expQty}) exists.`
          : isAr
            ? `الكمية المطلوبة غير متوفرة لـ ${prod?.tradeNameAr ?? ''}. المتاح بالمخزون: ${sellable}`
            : `Insufficient stock for ${prod?.tradeNameEn ?? ''}. Available: ${sellable}`
      );
      return false;
    }
    setCart((prev) => {
      const existing = prev.find((i) => i.productId === productId);
      if (existing) {
        return prev.map((i) => (i.productId === productId ? { ...i, qty: i.qty + 1 } : i));
      }
      return [...prev, { productId, qty: 1 }];
    });
    return true;
  };

  const activeOrg = useMemo(
    () => state.organizations.find((o) => o.id === orgId),
    [state.organizations, orgId],
  );

  const runReceiptPrint = useCallback(
    async (
      invoice: SaleInvoice,
      options: { isReprint: boolean; currentState: ErpState; paidOverride?: number },
    ) => {
      setIsPrinting(true);
      try {
        const latestHw = loadHardwareSettings();
        setHardwareSettings(latestHw);
        const receiptData = buildReceiptPrintData({
          invoice,
          org: activeOrg,
          branding: branding ?? DEFAULT_BRANDING,
          printerConfig: latestHw.printer,
          language,
          banks: options.currentState.banks,
          isReprint: options.isReprint,
          amountPaidMinorOverride: options.paidOverride,
        });
        const res = await dispatchThermalReceiptPrint(receiptData, latestHw.printer);
        setPrintStatus({
          ok: res.ok,
          text: isAr ? res.messageAr : res.messageEn,
        });
        if (options.isReprint) {
          const audited = await recordReceiptReprintAudit(options.currentState, {
            orgId,
            branchId,
            actor,
            invoiceId: invoice.id,
            receiptNo: invoice.receiptNo,
            printerName: latestHw.printer.printerName,
            transport: res.mode,
          });
          onUpdateState(audited);
        }
      } finally {
        setIsPrinting(false);
      }
    },
    [activeOrg, branding, language, isAr, orgId, branchId, actor, onUpdateState],
  );

  const processScannedBarcode = useCallback(
    (rawBarcode: string) => {
      const result = lookupProductByBarcode(products, rawBarcode);
      const nowIso = new Date().toISOString();
      const updatedHw = saveHardwareSettings({
        ...loadHardwareSettings(),
        scanner: {
          ...loadHardwareSettings().scanner,
          lastScannedBarcode: rawBarcode.trim(),
          lastScannedAt: nowIso,
        },
      });
      setHardwareSettings(updatedHw);

      if (result.status === 'invalid') {
        playScannerBeep('error', updatedHw.scanner.soundEnabled);
        setError(isAr ? 'بيانات الباركود غير صالحة.' : 'Invalid barcode input.');
        setLastScanBadge({ barcode: rawBarcode, status: 'err', label: isAr ? 'غير صالح' : 'Invalid' });
        return;
      }

      if (result.status === 'not_found') {
        playScannerBeep('error', updatedHw.scanner.soundEnabled);
        setUnknownBarcode(result.barcode);
        setLinkTargetProductId(products[0]?.id ?? '');
        setError(isAr ? `المنتج غير مسجل (${result.barcode})` : `Product not registered (${result.barcode})`);
        setLastScanBadge({ barcode: result.barcode, status: 'err', label: isAr ? 'المنتج غير مسجل' : 'Not registered' });
        return;
      }

      const matchedProduct = result.product!;
      setUnknownBarcode(null);
      if (result.status === 'duplicate') {
        setError(
          isAr
            ? `تنبيه: يوجد أكثر من صنف يشترك في الباركود (${result.barcode}). تم اختيار: ${matchedProduct.tradeNameAr}.`
            : `Warning: Multiple products share barcode (${result.barcode}). Selected: ${matchedProduct.tradeNameEn}.`,
        );
      } else {
        setError(null);
      }

      const sellable = getAvailable(matchedProduct.id);
      const currentQty = cart.find((i) => i.productId === matchedProduct.id)?.qty ?? 0;
      if (sellable <= 0 || currentQty + 1 > sellable) {
        const expQty = getExpiredQty(matchedProduct.id);
        playScannerBeep('error', updatedHw.scanner.soundEnabled);
        setError(
          expQty > 0 && sellable === 0
            ? isAr
              ? `تعذّر إضافة ${matchedProduct.tradeNameAr}: المتوفر فقط منتهي الصلاحية (${expQty}) وتم حظره للسلامة.`
              : `Cannot add ${matchedProduct.tradeNameEn}: only expired stock (${expQty}) exists.`
            : isAr
              ? `المخزون غير كافٍ للصنف ${matchedProduct.tradeNameAr} (المتاح: ${sellable}).`
              : `Insufficient stock for ${matchedProduct.tradeNameEn} (available: ${sellable}).`,
        );
        setLastScanBadge({
          barcode: result.barcode,
          status: 'err',
          label: isAr ? 'مخزون غير كافٍ' : 'Out of stock',
        });
        return;
      }

      setCart((prev) => {
        const existing = prev.find((i) => i.productId === matchedProduct.id);
        if (existing) {
          return prev.map((i) => (i.productId === matchedProduct.id ? { ...i, qty: i.qty + 1 } : i));
        }
        return [...prev, { productId: matchedProduct.id, qty: 1 }];
      });
      playScannerBeep('ok', updatedHw.scanner.soundEnabled);
      setLastScanBadge({
        barcode: result.barcode,
        status: 'ok',
        label: isAr ? matchedProduct.tradeNameAr : matchedProduct.tradeNameEn,
      });
    },
    [products, cart, isAr, getAvailable, getExpiredQty],
  );

  const updateQty = (productId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((i) => (i.productId === productId ? { ...i, qty: i.qty + delta } : i))
        .filter((i) => i.qty > 0)
    );
  };

  const cartTotalMinor = cart.reduce((sum, item) => {
    const p = products.find((x) => x.id === item.productId);
    return sum + (p ? p.salePriceMinor * item.qty : 0);
  }, 0);

  const requestedDiscountMinor = discountInput.trim() === '' ? 0 : (parseDecimalToMinor(discountInput) ?? 0);
  const effectiveBeneficiaryType: BeneficiaryType =
    selectedInst?.requiresRelationship
      ? (relationship === 'first_degree_relative' ? 'relative_first_degree' : 'employee')
      : beneficiaryType;

  const applicableRule = useMemo(() => {
    if (invoiceType !== 'medical_contract' || !selectedInst) return null;
    return resolveApplicableRule(contractRules, selectedInst.id, todayIso, effectiveBeneficiaryType);
  }, [invoiceType, selectedInst, contractRules, todayIso, effectiveBeneficiaryType]);

  const contractPreview = useMemo(() => {
    if (invoiceType !== 'medical_contract' || !selectedInst || cartTotalMinor <= 0) return null;
    const overrideBps =
      overrideEnabled && canOverrideContract && overridePatientPct.trim() !== ''
        ? parsePercentToBps(overridePatientPct) ?? undefined
        : undefined;
    const lineCats = cart.map((item) => {
      const p = products.find((x) => x.id === item.productId);
      return { category: p?.category, lineTotalMinor: (p?.salePriceMinor ?? 0) * item.qty };
    });
    return calculateContractInvoice({
      institution: selectedInst,
      rule: applicableRule,
      invoiceDate: todayIso,
      subtotalMinor: cartTotalMinor,
      requestedDiscountMinor,
      beneficiaryType: effectiveBeneficiaryType,
      items: lineCats,
      overridePatientRateBps: overrideBps,
      overrideReason: overrideEnabled ? overrideReason : undefined,
      canOverride: canOverrideContract,
    });
  }, [
    invoiceType,
    selectedInst,
    cartTotalMinor,
    cart,
    products,
    applicableRule,
    todayIso,
    requestedDiscountMinor,
    effectiveBeneficiaryType,
    overrideEnabled,
    canOverrideContract,
    overridePatientPct,
    overrideReason,
  ]);

  const patientDueMinor =
    invoiceType === 'medical_contract' && contractPreview?.ok
      ? contractPreview.breakdown.patientContributionMinor
      : Math.max(0, cartTotalMinor - requestedDiscountMinor);

  const handleCheckout = async () => {
    setError(null);
    let splitsPayload: PaymentSplitInput[] | undefined;
    if (mixedMode && patientDueMinor > 0) {
      if (splitRows.length === 0) {
        setError(isAr ? 'أضف دفعة واحدة على الأقل.' : 'Add at least one payment row.');
        return;
      }
      splitsPayload = [];
      for (const r of splitRows) {
        const amtMinor = parseDecimalToMinor(r.amount) ?? 0;
        if (amtMinor <= 0) {
          setError(isAr ? 'كل دفعة يجب أن تكون بمبلغ أكبر من صفر.' : 'Each payment split must be greater than zero.');
          return;
        }
        if (r.method === 'credit' && !customerId) {
          setError(isAr ? 'يرجى اختيار عميل للبيع الآجل.' : 'Select a customer for credit payments.');
          return;
        }
        if (r.method === 'bank' && !r.bankId) {
          setError(
            activeBanks.length === 0
              ? (isAr ? 'لا توجد بنوك نشطة مسجلة. يرجى إضافة بنك من إدارة الحسابات البنكية أولاً.' : 'No active banks found. Add a bank account in Bank Accounts first.')
              : (isAr ? 'يرجى اختيار البنك لإتمام الدفع عبر "بنكي".' : 'Select a bank for each Bank payment row.'),
          );
          return;
        }
        splitsPayload.push({
          paymentMethod: r.method,
          bankId: r.method === 'bank' ? r.bankId : null,
          amountMinor: amtMinor,
          referenceNo: r.ref.trim() || null,
        });
      }
      const sumSplit = splitsPayload.reduce((s, p) => s + p.amountMinor, 0);
      if (sumSplit !== patientDueMinor) {
        setError(
          isAr
            ? `مجموع الدفعات (${(sumSplit / 100).toFixed(2)}) لا يطابق المبلغ المستحق (${(patientDueMinor / 100).toFixed(2)}).`
            : `Split total (${(sumSplit / 100).toFixed(2)}) must equal amount due (${(patientDueMinor / 100).toFixed(2)}).`,
        );
        return;
      }
    } else {
      if (paymentMethod === 'credit' && !customerId) {
        setError(isAr ? 'يرجى اختيار عميل للبيع الآجل.' : 'Select a customer for credit sales.');
        return;
      }
      if (paymentMethod === 'bank' && patientDueMinor > 0 && !selectedBankId) {
        setError(
          activeBanks.length === 0
            ? (isAr ? 'لا توجد بنوك نشطة مسجلة. يرجى إضافة بنك من إدارة الحسابات البنكية أولاً.' : 'No active banks found. Add a bank account in Bank Accounts first.')
            : (isAr ? 'يرجى اختيار البنك لإتمام الدفع عبر "بنكي".' : 'Please select a bank account.'),
        );
        return;
      }
    }

    const overrideBps =
      overrideEnabled && canOverrideContract && overridePatientPct.trim() !== ''
        ? parsePercentToBps(overridePatientPct) ?? undefined
        : undefined;
    const res = await postSaleTransaction(state, {
      orgId,
      branchId,
      actor,
      customerId: customerId || null,
      paymentMethod,
      bankId: !mixedMode && paymentMethod === 'bank' ? selectedBankId : null,
      bankReferenceNo: !mixedMode && paymentMethod === 'bank' ? bankReferenceNo : null,
      payments: splitsPayload,
      items: cart,
      invoiceType,
      requestedDiscountMinor,
      contract:
        invoiceType === 'medical_contract' && selectedInst
          ? {
              institutionId: selectedInst.id,
              beneficiaryCode,
              beneficiaryName,
              beneficiaryType: effectiveBeneficiaryType,
              relationship: selectedInst.requiresRelationship ? (relationship || null) : null,
              overridePatientRateBps: overrideBps,
              overrideReason: overrideEnabled ? overrideReason : undefined,
              canOverride: canOverrideContract,
              canInvoiceContract,
            }
          : undefined,
    });
    if (!res.ok) {
      setError(res.error);
      return;
    }
    const paidOverride =
      !mixedMode && paymentMethod === 'cash' && tenderedCash.trim() !== ''
        ? Math.max(0, Math.round((Number(tenderedCash) || 0) * 100))
        : undefined;
    onUpdateState(res.state);
    setCart([]);
    setTenderedCash('');
    setBankReferenceNo('');
    setMixedMode(false);
    setSplitRows([]);
    setDiscountInput('');
    setUnknownBarcode(null);
    if (invoiceType === 'medical_contract') {
      setBeneficiaryCode('');
      setBeneficiaryName('');
      setRelationship('');
      setOverrideEnabled(false);
      setOverridePatientPct('');
      setOverrideReason('');
    }
    setLastReceiptIsReprint(false);
    setLastReceiptPrintedOnce(false);
    setLastReceiptPaidOverride(paidOverride);
    setPrintStatus(null);
    setLastReceipt(res.invoice);

    // Auto-print only after the sale has been committed & saved.
    // Printing failure never reverses or duplicates the sale.
    const latestHw = loadHardwareSettings();
    if (latestHw.printer.autoPrint) {
      setLastReceiptPrintedOnce(true);
      void runReceiptPrint(res.invoice, {
        isReprint: false,
        currentState: res.state,
        paidOverride,
      });
    }
  };

  const hasRxInCart = cart.some((i) => products.find((p) => p.id === i.productId)?.requiresRx);

  // Global USB HID Keyboard Wedge scanner listener (respects active typing fields & dialogs)
  const processScanRef = useRef(processScannedBarcode);
  processScanRef.current = processScannedBarcode;
  const hwRef = useRef(hardwareSettings);
  hwRef.current = hardwareSettings;

  useEffect(() => {
    if (!scannerEnabled || lastReceipt !== null) {
      scannerDetectorRef.current.reset();
      return;
    }

    const onScannerKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (document.querySelector('[role="dialog"]')) return;
      const target = e.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT');
      const isPosSearchBox = isEditable && target === searchInputRef.current;

      // Never intercept Enter/manual typing inside non-search form fields unless it matches a rapid burst
      const outcome = scannerDetectorRef.current.feedKey(
        e.key,
        performance.now(),
        hwRef.current.scanner,
      );
      if (outcome.kind === 'scan') {
        if (!isEditable || isPosSearchBox) {
          e.preventDefault();
          if (isPosSearchBox) setQuery('');
          processScanRef.current(outcome.barcode);
        }
      }
    };

    window.addEventListener('keydown', onScannerKey);
    return () => window.removeEventListener('keydown', onScannerKey);
  }, [scannerEnabled, lastReceipt]);

  useEffect(() => {
    const onPosKey = (e: KeyboardEvent) => {
      if (e.key !== 'F9' || cart.length === 0 || lastReceipt !== null) return;
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (document.querySelector('[role="dialog"]')) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) return;
      e.preventDefault();
      void handleCheckout();
    };
    window.addEventListener('keydown', onPosKey);
    return () => window.removeEventListener('keydown', onPosKey);
  });

  const handleBarcodeEnter = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    const q = query.trim();
    if (!q) return;
    e.preventDefault();
    const lookup = lookupProductByBarcode(products, q);
    if (lookup.status === 'found' || lookup.status === 'duplicate') {
      processScannedBarcode(q);
      setQuery('');
      return;
    }
    if (filteredProducts.length === 1) {
      if (addToCart(filteredProducts[0].id)) {
        setQuery('');
      }
      return;
    }
    if (/^[A-Za-z0-9\-_]{4,}$/.test(q)) {
      processScannedBarcode(q);
    }
  };

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Product Catalog / Barcode Picker */}
        <section className="lg:col-span-7 space-y-3">
          {/* USB HID Barcode Scanner Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] px-3 py-2 text-xs">
            <button
              type="button"
              onClick={() => {
                setScannerEnabled((prev) => !prev);
                scannerDetectorRef.current.reset();
              }}
              className={`h-8 px-3 rounded-md font-semibold flex items-center gap-1.5 cursor-pointer border transition-colors ${
                scannerEnabled
                  ? 'bg-[#16A34A] text-white border-[#16A34A]'
                  : 'bg-[var(--surface)] text-[var(--text-primary)] border-[var(--border-hairline)]'
              }`}
            >
              <Barcode className="w-3.5 h-3.5" />
              <span>{isAr ? 'تفعيل قارئ الباركود' : 'Enable Barcode Scanner'}</span>
            </button>

            <div className="flex flex-wrap items-center gap-2">
              {scannerEnabled && (
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#16A34A] dark:text-[#4ADE80]">
                  <span className="w-2 h-2 rounded-full bg-[#16A34A] animate-pulse" />
                  {isAr ? 'جاهز لمسح USB HID' : 'USB HID Ready'}
                </span>
              )}
              {lastScanBadge && (
                <span
                  className={`text-[11px] font-mono px-2 py-0.5 rounded border ${
                    lastScanBadge.status === 'ok'
                      ? 'border-[#16A34A]/35 bg-[#16A34A]/10 text-[#15803D] dark:text-[#4ADE80]'
                      : 'border-[#DC2626]/35 bg-[#DC2626]/10 text-[#B91C1C] dark:text-[#F87171]'
                  }`}
                  dir="ltr"
                >
                  {lastScanBadge.barcode} · {lastScanBadge.label}
                </span>
              )}
            </div>
          </div>

          {/* Unknown Barcode Action Card */}
          {unknownBarcode && (
            <div className="rounded-lg border border-[#DC2626]/40 bg-[#DC2626]/5 p-3 space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <div className="font-bold text-[#DC2626] flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{isAr ? 'المنتج غير مسجل' : 'Product Not Registered'}</span>
                  <span className="font-mono text-[var(--text-primary)]" dir="ltr">({unknownBarcode})</span>
                </div>
                <button
                  type="button"
                  onClick={() => setUnknownBarcode(null)}
                  className="text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  {isAr ? 'إغلاق' : 'Dismiss'}
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setQuery(unknownBarcode);
                    searchInputRef.current?.focus();
                  }}
                  className="h-8 px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface)] font-medium cursor-pointer"
                >
                  {isAr ? 'بحث يدوي' : 'Search Manually'}
                </button>
                <div className="flex items-center gap-1.5">
                  <select
                    value={linkTargetProductId}
                    onChange={(e) => setLinkTargetProductId(e.target.value)}
                    className="h-8 px-2 rounded border border-[var(--border-hairline)] bg-[var(--surface)] max-w-[190px]"
                  >
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {isAr ? p.tradeNameAr : p.tradeNameEn}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={async () => {
                      if (!linkTargetProductId) return;
                      const res = await registerAltBarcodeForProduct(state, {
                        orgId,
                        branchId,
                        actor,
                        productId: linkTargetProductId,
                        barcode: unknownBarcode,
                      });
                      if (!res.ok) {
                        setError(res.error);
                        return;
                      }
                      onUpdateState(res.state);
                      setError(null);
                      setUnknownBarcode(null);
                      setLastScanBadge({
                        barcode: unknownBarcode,
                        status: 'ok',
                        label: isAr ? `تم الربط: ${res.product.tradeNameAr}` : `Linked: ${res.product.tradeNameEn}`,
                      });
                    }}
                    className="h-8 px-3 rounded bg-[var(--accent)] text-white dark:text-[#0B1117] font-semibold cursor-pointer"
                  >
                    {isAr ? 'تسجيل الباركود لصنف موجود' : 'Link to Existing'}
                  </button>
                </div>
                {canAddProducts && onNavigate && (
                  <button
                    type="button"
                    onClick={() => onNavigate('products')}
                    className="h-8 px-3 rounded border border-[var(--accent)] text-[var(--accent)] font-semibold cursor-pointer"
                  >
                    {isAr ? 'فتح تسجيل صنف جديد' : 'Open Product Registration'}
                  </button>
                )}
              </div>
            </div>
          )}

          <div className="relative">
            <Search className="w-4 h-4 text-[var(--text-muted)] absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
            <input
              ref={searchInputRef}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={handleBarcodeEnter}
              placeholder={
                isAr
                  ? 'امسح الباركود + Enter للإضافة السريعة، أو ابحث بالاسم...'
                  : 'Scan barcode + Enter to quick-add, or search medicine...'
              }
              className="w-full h-10 ps-9 pe-3 rounded-md border border-[var(--border-hairline)] bg-[var(--surface)] text-sm text-[var(--text-primary)]"
            />
          </div>

          <div className="surface-panel rounded-lg divide-y divide-[var(--border-hairline)] overflow-hidden">
            {filteredProducts.map((p) => {
              const avail = getAvailable(p.id);
              const expQty = getExpiredQty(p.id);
              return (
                <div
                  key={p.id}
                  className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-[var(--surface-subtle)]"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[var(--text-primary)] truncate">
                      {isAr ? p.tradeNameAr : p.tradeNameEn}
                    </div>
                    <div className="text-xs text-[var(--text-muted)] font-mono flex flex-wrap items-center gap-1.5" dir="ltr">
                      <span>
                        {p.barcode} · {p.unit} · Stock: {avail}
                        {p.requiresRx ? ' · Rx' : ''}
                      </span>
                      {expQty > 0 && (
                        <span className="text-[11px] font-semibold text-[#DC2626]">
                          · {isAr ? `منتهي محظور: ${expQty}` : `Expired blocked: ${expQty}`}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className="text-sm font-mono tabular-nums font-semibold text-[var(--text-primary)]" dir="ltr">
                      {formatMoneyMinor(p.salePriceMinor)}
                    </span>
                    <button
                      type="button"
                      disabled={avail === 0}
                      onClick={() => addToCart(p.id)}
                      className="h-8 px-3 rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-40 text-white dark:text-[#0B1117] text-xs font-semibold cursor-pointer"
                    >
                      {isAr ? 'إضافة' : 'Add'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Cart & Checkout */}
        <section className="lg:col-span-5 surface-panel rounded-lg p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-[var(--border-hairline)] pb-3">
            <h2 className="text-base font-semibold">{isAr ? 'سلة الصرف (FEFO تلقائي)' : 'Checkout Cart (Auto FEFO)'}</h2>
            <span className="text-xs font-mono tabular-nums text-[var(--text-muted)]">
              {cart.length} {isAr ? 'أصناف' : 'items'}
            </span>
          </div>

          {cart.length === 0 ? (
            <div className="py-8 text-center text-sm text-[var(--text-muted)]">
              {isAr ? 'السلة فارغة. اختر دواءً أو امسح باركود للبدء.' : 'Cart is empty. Select a medicine or scan a barcode.'}
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-hairline)]">
              {cart.map((item) => {
                const p = products.find((x) => x.id === item.productId);
                if (!p) return null;
                return (
                  <div key={item.productId} className="py-2.5 flex items-center justify-between gap-2 text-sm">
                    <div className="min-w-0">
                      <div className="font-medium truncate">{isAr ? p.tradeNameAr : p.tradeNameEn}</div>
                      <div className="text-xs font-mono tabular-nums text-[var(--text-muted)]" dir="ltr">
                        {formatMoneyMinor(p.salePriceMinor * item.qty)}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => updateQty(item.productId, -1)}
                        className="h-7 w-7 rounded border border-[var(--border-hairline)] flex items-center justify-center cursor-pointer"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <span className="w-6 text-center font-mono tabular-nums text-xs">{item.qty}</span>
                      <button
                        type="button"
                        onClick={() => updateQty(item.productId, 1)}
                        className="h-7 w-7 rounded border border-[var(--border-hairline)] flex items-center justify-center cursor-pointer"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setCart((prev) => prev.filter((i) => i.productId !== item.productId))}
                        className="h-7 w-7 rounded text-[var(--text-muted)] hover:text-[#DC2626] flex items-center justify-center cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <div className="space-y-3 pt-3 border-t border-[var(--border-hairline)]">
            {/* Invoice Type Toggle */}
            <div className="grid grid-cols-2 gap-1 p-1 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-xs">
              <button
                type="button"
                onClick={() => {
                  setInvoiceType('cash');
                  setError(null);
                }}
                className={`h-8 rounded font-semibold cursor-pointer ${
                  invoiceType === 'cash'
                    ? 'bg-[var(--surface)] text-[var(--accent)]'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                {isAr ? 'فاتورة نقدية' : 'Cash Invoice'}
              </button>
              <button
                type="button"
                disabled={!canInvoiceContract || activeInstitutions.length === 0}
                onClick={() => {
                  setInvoiceType('medical_contract');
                  if (!selectedInstId && activeInstitutions[0]) setSelectedInstId(activeInstitutions[0].id);
                  setError(null);
                }}
                className={`h-8 rounded font-semibold cursor-pointer disabled:opacity-40 ${
                  invoiceType === 'medical_contract'
                    ? 'bg-[var(--surface)] text-[var(--accent)]'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                {isAr ? 'فاتورة تعاقد طبي' : 'Medical Contract'}
              </button>
            </div>

            {/* Dynamic Medical Contract Fields */}
            {invoiceType === 'medical_contract' && selectedInst && (
              <div className="rounded-md border border-[var(--accent)]/35 bg-[var(--accent-soft)]/40 p-3 space-y-2.5 text-xs">
                <label className="block space-y-1">
                  <span className="font-semibold text-[var(--text-primary)]">{isAr ? 'المؤسسة المتعاقدة' : 'Contracted Institution'}</span>
                  <select
                    value={selectedInst.id}
                    onChange={(e) => {
                      setSelectedInstId(e.target.value);
                      setRelationship('');
                      setError(null);
                    }}
                    className="w-full h-9 px-2.5 rounded-md border border-[var(--border-hairline)] bg-[var(--surface)]"
                  >
                    {activeInstitutions.map((inst) => (
                      <option key={inst.id} value={inst.id}>
                        {isAr ? inst.nameAr : inst.nameEn}
                      </option>
                    ))}
                  </select>
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <label className="space-y-1">
                    <span className="text-[var(--text-secondary)]">
                      {isAr ? 'رقم / رمز المستفيد' : 'Beneficiary Code'}{selectedInst.requiresBeneficiaryCode ? ' *' : ''}
                    </span>
                    <input
                      value={beneficiaryCode}
                      onChange={(e) => setBeneficiaryCode(e.target.value)}
                      className="w-full h-8 px-2 rounded border border-[var(--border-hairline)] bg-[var(--surface)] font-mono"
                      dir="ltr"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[var(--text-secondary)]">
                      {isAr ? 'اسم المستفيد' : 'Beneficiary Name'}{selectedInst.requiresBeneficiaryName ? ' *' : ''}
                    </span>
                    <input
                      value={beneficiaryName}
                      onChange={(e) => setBeneficiaryName(e.target.value)}
                      className="w-full h-8 px-2 rounded border border-[var(--border-hairline)] bg-[var(--surface)]"
                    />
                  </label>
                </div>

                {/* Relationship field appears ONLY when configured by the selected institution (e.g., Sudanese Customs Forces) */}
                {selectedInst.requiresRelationship && (
                  <label className="block space-y-1">
                    <span className="font-semibold text-[var(--text-primary)]">{isAr ? 'صلة القرابة *' : 'Relationship *'}</span>
                    <select
                      value={relationship}
                      onChange={(e) => setRelationship(e.target.value as 'same_person' | 'first_degree_relative' | '')}
                      className="w-full h-8 px-2 rounded border border-[var(--border-hairline)] bg-[var(--surface)]"
                    >
                      <option value="">{isAr ? 'اختر صلة القرابة...' : 'Select relationship...'}</option>
                      <option value="same_person">{isAr ? 'نفس الشخص (الموظف)' : 'Same Person (Employee)'}</option>
                      <option value="first_degree_relative">{isAr ? 'قريب درجة أولى' : 'First-Degree Relative'}</option>
                    </select>
                  </label>
                )}

                {!selectedInst.requiresRelationship && selectedInst.requiresBeneficiaryType && (
                  <label className="block space-y-1">
                    <span className="text-[var(--text-secondary)]">{isAr ? 'نوع المستفيد *' : 'Beneficiary Type *'}</span>
                    <select
                      value={beneficiaryType}
                      onChange={(e) => setBeneficiaryType(e.target.value as BeneficiaryType)}
                      className="w-full h-8 px-2 rounded border border-[var(--border-hairline)] bg-[var(--surface)]"
                    >
                      <option value="employee">{isAr ? 'موظف' : 'Employee'}</option>
                      <option value="relative_first_degree">{isAr ? 'قريب درجة أولى' : 'First-Degree Relative'}</option>
                    </select>
                  </label>
                )}

                {applicableRule && (
                  <div className="text-[11px] font-mono text-[var(--text-secondary)] flex flex-wrap justify-between gap-1 pt-1 border-t border-[var(--border-hairline)]" dir="ltr">
                    <span>Rule v{applicableRule.version}: Pt {formatBpsPercent(applicableRule.patientRateBps)} / Inst {formatBpsPercent(applicableRule.institutionRateBps)}</span>
                    <span>Cap: {applicableRule.coverageLimitMinor === null ? 'Unlimited' : formatMoneyMinor(applicableRule.coverageLimitMinor)}</span>
                  </div>
                )}

                {canOverrideContract && (
                  <div className="pt-1 border-t border-[var(--border-hairline)] space-y-1.5">
                    <label className="flex items-center gap-2 cursor-pointer text-[11px] font-semibold text-[#D97706]">
                      <input type="checkbox" checked={overrideEnabled} onChange={(e) => setOverrideEnabled(e.target.checked)} />
                      <span>{isAr ? 'تجاوز يدوي لنسبة التحمل (صلاحية خاصة)' : 'Authorized Percentage Override'}</span>
                    </label>
                    {overrideEnabled && (
                      <div className="grid grid-cols-3 gap-2">
                        <input
                          type="number"
                          min="0"
                          max="100"
                          step="0.01"
                          value={overridePatientPct}
                          onChange={(e) => setOverridePatientPct(e.target.value)}
                          placeholder={isAr ? 'المريض %' : 'Pt %'}
                          className="h-8 px-2 rounded border border-[var(--border-hairline)] bg-[var(--surface)] font-mono"
                          dir="ltr"
                        />
                        <input
                          value={overrideReason}
                          onChange={(e) => setOverrideReason(e.target.value)}
                          placeholder={isAr ? 'سبب التجاوز (إلزامي)' : 'Override reason'}
                          className="col-span-2 h-8 px-2 rounded border border-[var(--border-hairline)] bg-[var(--surface)]"
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            <select
              value={customerId}
              onChange={(e) => setCustomerId(e.target.value)}
              className="w-full h-9 px-2.5 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-xs"
            >
              <option value="">{isAr ? 'عميل نقدي عابر' : 'Walk-in Cash Customer'}</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.fullName}
                </option>
              ))}
            </select>

            <div className="space-y-2">
              <div className="grid grid-cols-4 gap-1 p-1 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-xs">
                {(['cash', 'bank', 'credit'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => {
                      setMixedMode(false);
                      setPaymentMethod(m);
                      if (m !== 'bank') {
                        setSelectedBankId('');
                        setBankReferenceNo('');
                      }
                    }}
                    className={`h-8 rounded font-medium cursor-pointer ${
                      !mixedMode && paymentMethod === m ? 'bg-[var(--surface)] text-[var(--accent)] font-semibold' : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    {getPaymentMethodLabel(m, language)}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    if (!mixedMode && splitRows.length === 0) {
                      const defaultHalf = Math.floor(patientDueMinor / 2);
                      const rest = patientDueMinor - defaultHalf;
                      setSplitRows([
                        { id: `sp-1`, method: 'cash', bankId: '', amount: defaultHalf > 0 ? (defaultHalf / 100).toFixed(2) : '', ref: '' },
                        { id: `sp-2`, method: 'bank', bankId: activeBanks[0]?.id ?? '', amount: rest > 0 ? (rest / 100).toFixed(2) : '', ref: '' },
                      ]);
                    }
                    setMixedMode(true);
                  }}
                  className={`h-8 rounded font-medium cursor-pointer ${
                    mixedMode ? 'bg-[var(--surface)] text-[var(--accent)] font-semibold' : 'text-[var(--text-secondary)]'
                  }`}
                >
                  {getPaymentMethodLabel('mixed', language)}
                </button>
              </div>

              {!mixedMode && paymentMethod === 'bank' && (
                <div className="rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] p-2.5 space-y-2 text-xs">
                  {activeBanks.length === 0 ? (
                    <div className="text-[11px] font-medium text-[#DC2626]">
                      {isAr
                        ? 'لا توجد بنوك نشطة مسجلة. يرجى إضافة بنك من قسم إدارة الحسابات البنكية أولاً.'
                        : 'No active banks found. Please add an active bank in Bank Accounts settings first.'}
                    </div>
                  ) : (
                    <>
                      <label className="block space-y-1">
                        <span className="text-[var(--text-secondary)] font-medium">
                          {isAr ? 'اختر البنك *' : 'Select Bank *'}
                        </span>
                        <select
                          required
                          value={selectedBankId}
                          onChange={(e) => setSelectedBankId(e.target.value)}
                          className="w-full h-8 px-2 rounded border border-[var(--border-hairline)] bg-[var(--surface)]"
                        >
                          <option value="">{isAr ? 'اختر البنك' : 'Select Bank'}</option>
                          {activeBanks.map((b) => (
                            <option key={b.id} value={b.id}>
                              {b.bankName} ({b.currency})
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="block space-y-1">
                        <span className="text-[var(--text-muted)]">
                          {isAr ? 'رقم المرجع / الإشعار البنكي (اختياري)' : 'Bank Reference No. (optional)'}
                        </span>
                        <input
                          value={bankReferenceNo}
                          onChange={(e) => setBankReferenceNo(e.target.value)}
                          placeholder={isAr ? 'مثال: TRX-123456' : 'e.g. TRX-123456'}
                          className="w-full h-8 px-2 rounded border border-[var(--border-hairline)] bg-[var(--surface)] font-mono"
                          dir="ltr"
                        />
                      </label>
                    </>
                  )}
                </div>
              )}

              {mixedMode && (() => {
                const splitSumMinor = splitRows.reduce((s, r) => s + (parseDecimalToMinor(r.amount) ?? 0), 0);
                const diffMinor = patientDueMinor - splitSumMinor;
                return (
                  <div className="rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] p-2.5 space-y-2 text-xs">
                    {splitRows.map((row, idx) => (
                      <div key={row.id} className="space-y-1.5 pb-2 border-b border-[var(--border-hairline)] last:border-b-0 last:pb-0">
                        <div className="flex items-center gap-1.5">
                          <select
                            value={row.method}
                            onChange={(e) => {
                              const nextMethod = e.target.value as 'cash' | 'bank' | 'credit';
                              setSplitRows((prev) =>
                                prev.map((item) =>
                                  item.id === row.id
                                    ? { ...item, method: nextMethod, bankId: nextMethod === 'bank' ? (item.bankId || activeBanks[0]?.id || '') : '' }
                                    : item,
                                ),
                              );
                            }}
                            className="h-8 px-2 rounded border border-[var(--border-hairline)] bg-[var(--surface)]"
                          >
                            <option value="cash">{getPaymentMethodLabel('cash', language)}</option>
                            <option value="bank">{getPaymentMethodLabel('bank', language)}</option>
                            <option value="credit">{getPaymentMethodLabel('credit', language)}</option>
                          </select>
                          <input
                            type="number"
                            step="0.01"
                            min="0.01"
                            value={row.amount}
                            onChange={(e) =>
                              setSplitRows((prev) =>
                                prev.map((item) => (item.id === row.id ? { ...item, amount: e.target.value } : item)),
                              )
                            }
                            placeholder={isAr ? 'المبلغ' : 'Amount'}
                            className="h-8 flex-1 min-w-0 px-2 rounded border border-[var(--border-hairline)] bg-[var(--surface)] font-mono text-end"
                            dir="ltr"
                          />
                          {splitRows.length > 1 && (
                            <button
                              type="button"
                              onClick={() => setSplitRows((prev) => prev.filter((item) => item.id !== row.id))}
                              className="h-8 px-2 rounded border border-[var(--border-hairline)] text-[#DC2626] hover:bg-[#DC2626]/10 cursor-pointer"
                              aria-label={isAr ? 'حذف الدفعة' : 'Remove payment'}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                        {row.method === 'bank' && (
                          <div className="grid grid-cols-2 gap-1.5">
                            <select
                              required
                              value={row.bankId}
                              onChange={(e) =>
                                setSplitRows((prev) =>
                                  prev.map((item) => (item.id === row.id ? { ...item, bankId: e.target.value } : item)),
                                )
                              }
                              className="h-7 px-2 rounded border border-[var(--border-hairline)] bg-[var(--surface)] text-[11px]"
                            >
                              <option value="">{isAr ? 'اختر البنك' : 'Select Bank'}</option>
                              {activeBanks.map((b) => (
                                <option key={b.id} value={b.id}>
                                  {b.bankName}
                                </option>
                              ))}
                            </select>
                            <input
                              value={row.ref}
                              onChange={(e) =>
                                setSplitRows((prev) =>
                                  prev.map((item) => (item.id === row.id ? { ...item, ref: e.target.value } : item)),
                                )
                              }
                              placeholder={isAr ? 'رقم المرجع (اختياري)' : 'Ref (optional)'}
                              className="h-7 px-2 rounded border border-[var(--border-hairline)] bg-[var(--surface)] font-mono text-[11px]"
                              dir="ltr"
                            />
                          </div>
                        )}
                        {idx === splitRows.length - 1 && diffMinor > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              const nextAmt = (parseDecimalToMinor(row.amount) ?? 0) + diffMinor;
                              setSplitRows((prev) =>
                                prev.map((item) => (item.id === row.id ? { ...item, amount: (nextAmt / 100).toFixed(2) } : item)),
                              );
                            }}
                            className="text-[11px] text-[var(--accent)] hover:underline cursor-pointer"
                          >
                            {isAr ? `إضافة المتبقي (${formatMoneyMinor(diffMinor)})` : `Fill remaining (${formatMoneyMinor(diffMinor)})`}
                          </button>
                        )}
                      </div>
                    ))}
                    <div className="flex items-center justify-between pt-1.5 border-t border-[var(--border-hairline)]">
                      <button
                        type="button"
                        onClick={() =>
                          setSplitRows((prev) => [
                            ...prev,
                            {
                              id: `sp-${Date.now()}-${prev.length}`,
                              method: 'bank',
                              bankId: activeBanks[0]?.id ?? '',
                              amount: diffMinor > 0 ? (diffMinor / 100).toFixed(2) : '',
                              ref: '',
                            },
                          ])
                        }
                        className="text-[11px] font-semibold text-[var(--accent)] hover:underline flex items-center gap-1 cursor-pointer"
                      >
                        <Plus className="w-3 h-3" />
                        {isAr ? 'إضافة دفعة / بنك آخر' : 'Add payment / bank'}
                      </button>
                      <span
                        className={`font-mono text-[11px] font-semibold ${diffMinor === 0 ? 'text-[#16A34A]' : 'text-[#DC2626]'}`}
                        dir="ltr"
                      >
                        {diffMinor === 0
                          ? (isAr ? 'متطابق ✓' : 'Balanced ✓')
                          : `${isAr ? 'فرق:' : 'Diff:'} ${formatMoneyMinor(diffMinor)}`}
                      </span>
                    </div>
                  </div>
                );
              })()}
            </div>

            {invoiceType === 'medical_contract' && contractPreview && contractPreview.ok ? (
              <div className="rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] p-3 space-y-1.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-[var(--text-muted)]">{isAr ? 'إجمالي الفاتورة' : 'Invoice Subtotal'}</span>
                  <span className="font-mono" dir="ltr">{formatMoneyMinor(contractPreview.breakdown.originalSubtotalMinor)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--text-muted)]">{isAr ? 'المبلغ المغطى' : 'Covered Amount'}</span>
                  <span className="font-mono" dir="ltr">{formatMoneyMinor(contractPreview.breakdown.coveredAmountMinor)}</span>
                </div>
                {contractPreview.breakdown.excessAmountMinor > 0 && (
                  <div className="flex justify-between text-[#D97706] font-semibold">
                    <span>{isAr ? 'فائض نقدي فوق السقف (100% مريض)' : 'Excess Cash Above Ceiling'}</span>
                    <span className="font-mono" dir="ltr">{formatMoneyMinor(contractPreview.breakdown.excessAmountMinor)}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-[var(--text-muted)]">
                    {isAr ? 'حصة المريض التعاقدية' : 'Contractual Patient Share'} ({formatBpsPercent(contractPreview.breakdown.appliedPatientRateBps)})
                  </span>
                  <span className="font-mono" dir="ltr">{formatMoneyMinor(contractPreview.breakdown.contractualPatientMinor)}</span>
                </div>
                <div className="flex justify-between pt-1.5 border-t border-[var(--border-hairline)] font-bold text-sm">
                  <span>{isAr ? 'المطلوب من المريض الآن' : 'Patient Total Due'}</span>
                  <span className="font-mono text-[var(--text-primary)]" dir="ltr">{formatMoneyMinor(contractPreview.breakdown.patientContributionMinor)}</span>
                </div>
                <div className="flex justify-between font-bold text-[var(--accent)]">
                  <span>{isAr ? 'حصة المؤسسة (مطالبة GL 1120)' : 'Institution Receivable (GL 1120)'}</span>
                  <span className="font-mono" dir="ltr">{formatMoneyMinor(contractPreview.breakdown.institutionContributionMinor)}</span>
                </div>
              </div>
            ) : (
              <div className="flex items-baseline justify-between pt-2">
                <span className="text-sm font-semibold">{isAr ? 'الإجمالي' : 'Total'}</span>
                <span className="text-xl font-bold font-mono tabular-nums text-[var(--accent)]" dir="ltr">
                  {formatMoneyMinor(cartTotalMinor)}
                </span>
              </div>
            )}

            {!mixedMode && paymentMethod === 'cash' && patientDueMinor > 0 && (() => {
              const tenderedMinor = Math.round((Number(tenderedCash) || 0) * 100);
              const changeMinor = tenderedMinor - patientDueMinor;
              const quickSteps = [
                patientDueMinor,
                Math.ceil(patientDueMinor / 100000) * 100000,
                Math.ceil(patientDueMinor / 500000) * 500000,
              ].filter((v, i, arr) => v >= patientDueMinor && arr.indexOf(v) === i);
              return (
                <div className="rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] p-2.5 space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[var(--text-muted)]">{isAr ? 'المبلغ المستلم (SDG)' : 'Cash Tendered (SDG)'}</span>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={tenderedCash}
                      onChange={(e) => setTenderedCash(e.target.value)}
                      placeholder={(patientDueMinor / 100).toFixed(2)}
                      className="h-7 w-28 px-2 rounded border border-[var(--border-hairline)] bg-[var(--surface)] font-mono text-end"
                      dir="ltr"
                    />
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {quickSteps.map((qMinor) => (
                      <button
                        key={qMinor}
                        type="button"
                        onClick={() => setTenderedCash((qMinor / 100).toFixed(2))}
                        className="h-6 px-2 rounded border border-[var(--border-hairline)] bg-[var(--surface)] font-mono text-[11px] hover:border-[var(--accent)] cursor-pointer"
                        dir="ltr"
                      >
                        {(qMinor / 100).toLocaleString('en-US')}
                      </button>
                    ))}
                  </div>
                  {tenderedCash !== '' && (
                    <div className="flex items-center justify-between pt-1 border-t border-[var(--border-hairline)] font-semibold">
                      <span>{changeMinor >= 0 ? (isAr ? 'الباقي للعميل' : 'Change Due') : (isAr ? 'المبلغ المتبقي' : 'Shortfall')}</span>
                      <span
                        className={`font-mono tabular-nums ${changeMinor >= 0 ? 'text-[#16A34A]' : 'text-[#DC2626]'}`}
                        dir="ltr"
                      >
                        {formatMoneyMinor(Math.abs(changeMinor))}
                      </span>
                    </div>
                  )}
                </div>
              );
            })()}

            {hasRxInCart && (
              <div className="flex items-center gap-2 text-xs font-medium text-[#D97706] dark:text-[#F59E0B]">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {isAr
                    ? 'السلة تحتوي على أصناف تتطلب وصفة طبية (Rx) — تأكد من مطابقة الوصفة قبل الصرف.'
                    : 'Cart contains prescription-only (Rx) medicine — verify prescription before dispensing.'}
                </span>
              </div>
            )}

            {error && <div className="text-xs font-medium text-[#DC2626] dark:text-[#EF4444]">{error}</div>}

            <button
              type="button"
              disabled={cart.length === 0}
              onClick={handleCheckout}
              className="w-full h-10 rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-40 text-white dark:text-[#0B1117] text-sm font-semibold cursor-pointer"
            >
              {isAr ? 'ترحيل الفاتورة وإصدار الإيصال (F9)' : 'Post Sale & Issue Receipt (F9)'}
            </button>
          </div>
        </section>
      </div>

      {/* Recent Sales Table */}
      {state.sales.filter((s) => s.orgId === orgId).length > 0 && (() => {
        const orgSales = state.sales.filter((s) => s.orgId === orgId);
        const rq = receiptQuery.trim().toLowerCase();
        const visibleSales = rq
          ? orgSales.filter((s) => {
              const summary = formatInvoicePaymentSummary(s, state.banks, language).toLowerCase();
              return (
                s.receiptNo.toLowerCase().includes(rq) ||
                s.customerName.toLowerCase().includes(rq) ||
                s.paymentMethod.includes(rq) ||
                summary.includes(rq)
              );
            })
          : orgSales;
        return (
        <section className="surface-panel rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] flex flex-wrap items-center justify-between gap-2 text-sm font-semibold">
            <span>{isAr ? `الفواتير الصادرة (${visibleSales.length})` : `Issued Receipts (${visibleSales.length})`}</span>
            <div className="flex items-center gap-2 text-xs font-normal">
              <input
                type="search"
                value={receiptQuery}
                onChange={(e) => setReceiptQuery(e.target.value)}
                placeholder={isAr ? 'بحث برقم الإيصال أو العميل...' : 'Filter receipt or customer...'}
                className="h-8 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface)] w-44"
              />
              <button
                type="button"
                onClick={() =>
                  generateCsvDownload(
                    'sales_receipts.csv',
                    ['Receipt No', 'Date', 'Customer', 'Payment', 'Total SDG', 'Cashier'],
                    visibleSales.map((inv) => [inv.receiptNo, inv.createdAt, inv.customerName, formatInvoicePaymentSummary(inv, state.banks, language), (inv.totalMinor / 100).toFixed(2), inv.createdBy])
                  )
                }
                className="h-8 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface)] font-medium flex items-center gap-1 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                CSV
              </button>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-[var(--border-hairline)] text-[var(--text-muted)]">
                  <th className="py-2.5 px-4 text-start font-medium">{isAr ? 'رقم الإيصال' : 'Receipt No'}</th>
                  <th className="py-2.5 px-4 text-start font-medium">{isAr ? 'العميل' : 'Customer'}</th>
                  <th className="py-2.5 px-4 text-start font-medium">{isAr ? 'الدفع' : 'Payment'}</th>
                  <th className="py-2.5 px-4 text-end font-medium">{isAr ? 'الإجمالي' : 'Total'}</th>
                  <th className="py-2.5 px-4 text-end font-medium">{isAr ? 'طباعة' : 'Print'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)]">
                {visibleSales
                  .slice(0, 15)
                  .map((inv) => (
                    <tr key={inv.id} className="hover:bg-[var(--surface-subtle)]">
                      <td className="py-2.5 px-4 font-mono font-semibold" dir="ltr">{inv.receiptNo}</td>
                      <td className="py-2.5 px-4">{inv.customerName}</td>
                      <td className="py-2.5 px-4">{formatInvoicePaymentSummary(inv, state.banks, language)}</td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-end font-semibold" dir="ltr">
                        {formatMoneyMinor(inv.totalMinor)}
                      </td>
                      <td className="py-2.5 px-4 text-end whitespace-nowrap space-x-3 rtl:space-x-reverse">
                        <button
                          type="button"
                          onClick={() => {
                            setLastReceiptIsReprint(true);
                            setLastReceiptPrintedOnce(true);
                            setLastReceiptPaidOverride(undefined);
                            setPrintStatus(null);
                            setLastReceipt(inv);
                          }}
                          className="inline-flex items-center gap-1 text-[var(--accent)] hover:underline cursor-pointer"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          {isAr ? 'إعادة طباعة' : 'Reprint'}
                        </button>
                        {(state.salesReturns ?? []).some((r) => r.originalInvoiceId === inv.id) ? (
                          <span className="text-[11px] font-mono text-[#D97706]">
                            {isAr ? 'مرتجع' : 'returned'}
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={async () => {
                              const res = await postSalesReturn(state, {
                                orgId,
                                branchId,
                                actor,
                                invoiceId: inv.id,
                                reason: isAr ? 'مرتجع عميل' : 'Customer return',
                              });
                              if (res.ok) onUpdateState(res.state);
                              else setError(res.error);
                            }}
                            className="text-[#DC2626] hover:underline cursor-pointer"
                          >
                            {isAr ? 'إرجاع' : 'Return'}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </section>
        );
      })()}

      {/* Completed Invoice & Arabic RTL Thermal Receipt Modal */}
      {lastReceipt && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="surface-panel rounded-lg max-w-md w-full max-h-[92vh] flex flex-col overflow-hidden">
            <div className="px-5 py-3 border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] flex items-center justify-between gap-2">
              <div className="text-sm font-bold flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#16A34A]" />
                <span>
                  {lastReceiptIsReprint
                    ? isAr ? 'إعادة طباعة الفاتورة' : 'Reprint Invoice'
                    : isAr ? 'تم إتمام البيع بنجاح' : 'Sale Completed'}
                </span>
              </div>
              <span className="font-mono text-xs text-[var(--text-muted)]" dir="ltr">
                {lastReceipt.receiptNo}
              </span>
            </div>

            <div className="flex-1 overflow-y-auto p-4 bg-[var(--canvas)]">
              <ReceiptPreview
                data={buildReceiptPrintData({
                  invoice: lastReceipt,
                  org: activeOrg,
                  branding: branding ?? DEFAULT_BRANDING,
                  printerConfig: hardwareSettings.printer,
                  language,
                  banks: state.banks,
                  isReprint: lastReceiptIsReprint,
                  amountPaidMinorOverride: lastReceiptPaidOverride,
                })}
              />
            </div>

            <div className="px-5 py-3 border-t border-[var(--border-hairline)] bg-[var(--surface)] space-y-2.5">
              {printStatus && (
                <div
                  className={`rounded border px-3 py-1.5 text-[11px] font-medium ${
                    printStatus.ok
                      ? 'border-[#16A34A]/35 bg-[#16A34A]/10 text-[#15803D] dark:text-[#4ADE80]'
                      : 'border-[#D97706]/35 bg-[#D97706]/10 text-[#92400E] dark:text-[#FBBF24]'
                  }`}
                >
                  {printStatus.text}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={isPrinting}
                    onClick={() => {
                      const treatAsReprint = lastReceiptIsReprint || lastReceiptPrintedOnce;
                      setLastReceiptPrintedOnce(true);
                      if (treatAsReprint) setLastReceiptIsReprint(true);
                      void runReceiptPrint(lastReceipt, {
                        isReprint: treatAsReprint,
                        currentState: state,
                        paidOverride: lastReceiptPaidOverride,
                      });
                    }}
                    className="h-9 px-3 rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-white dark:text-[#0B1117] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    {isPrinting
                      ? isAr ? 'جارٍ الطباعة...' : 'Printing...'
                      : isAr ? 'طباعة الإيصال' : 'Print Receipt'}
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="h-9 px-2.5 rounded-md border border-[var(--border-hairline)] text-xs font-medium cursor-pointer"
                    title={isAr ? 'طباعة المتصفح الاحتياطية' : 'Browser print fallback'}
                  >
                    {isAr ? 'المتصفح' : 'Browser'}
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setLastReceipt(null);
                      setPrintStatus(null);
                      setLastReceiptIsReprint(false);
                    }}
                    className="h-9 px-3 rounded-md border border-[var(--border-hairline)] text-xs font-medium cursor-pointer"
                  >
                    {isAr ? 'إتمام البيع' : 'Complete Sale'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setLastReceipt(null);
                      setPrintStatus(null);
                      setLastReceiptIsReprint(false);
                      setCart([]);
                      setQuery('');
                      setError(null);
                      setUnknownBarcode(null);
                      setTimeout(() => searchInputRef.current?.focus(), 40);
                    }}
                    className="h-9 px-3 rounded-md border border-[var(--accent)] text-[var(--accent)] text-xs font-semibold cursor-pointer"
                  >
                    {isAr ? 'بيع جديد' : 'New Sale'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function ProductsView({ state, language, orgId, branchId, actor, branding, onUpdateState }: SharedErpProps) {
  const isAr = language === 'ar';
  const [query, setQuery] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [editing, setEditing] = useState<Product | null>(null);
  const [labelProduct, setLabelProduct] = useState<Product | null>(null);
  const [editDraft, setEditDraft] = useState({ barcode: '', salePrice: '', costPrice: '', reorderLevel: '10', requiresRx: false });
  const [form, setForm] = useState({
    sku: '',
    tradeNameAr: '',
    tradeNameEn: '',
    genericName: '',
    category: 'Antibiotics',
    unit: 'Box',
    barcode: '',
    salePrice: '',
    costPrice: '',
    requiresRx: false,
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
    if (!form.tradeNameAr || !form.barcode || !form.salePrice) return;
    const res = await addProductValidated(state, {
      orgId,
      branchId,
      actor,
      sku: form.sku || `MED-${Date.now().toString().slice(-4)}`,
      tradeNameAr: form.tradeNameAr,
      tradeNameEn: form.tradeNameEn || form.tradeNameAr,
      genericName: form.genericName || '-',
      category: form.category,
      unit: form.unit,
      barcode: form.barcode,
      salePriceMinor: Math.round(Number(form.salePrice) * 100),
      costPriceMinor: Math.round(Number(form.costPrice || form.salePrice) * 70),
      reorderLevel: 10,
      requiresRx: form.requiresRx,
    });
    if (!res.ok) {
      setFeedback({ ok: false, text: res.error });
      return;
    }
    onUpdateState(res.state);
    setShowForm(false);
    setFeedback({ ok: true, text: isAr ? 'تمت إضافة الصنف بنجاح إلى كتالوج المؤسسة.' : 'Medicine added to organization catalog.' });
    setForm({ sku: '', tradeNameAr: '', tradeNameEn: '', genericName: '', category: 'Antibiotics', unit: 'Box', barcode: '', salePrice: '', costPrice: '', requiresRx: false });
  };

  const startEdit = (p: Product) => {
    setEditing(p);
    setEditDraft({
      barcode: p.barcode,
      salePrice: (p.salePriceMinor / 100).toFixed(2),
      costPrice: (p.costPriceMinor / 100).toFixed(2),
      reorderLevel: String(p.reorderLevel),
      requiresRx: p.requiresRx,
    });
    setFeedback(null);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    const res = await updateProduct(state, {
      orgId,
      branchId,
      actor,
      productId: editing.id,
      barcode: editDraft.barcode,
      salePriceMinor: Math.round(Number(editDraft.salePrice) * 100),
      costPriceMinor: Math.round(Number(editDraft.costPrice) * 100),
      reorderLevel: Math.round(Number(editDraft.reorderLevel)),
      requiresRx: editDraft.requiresRx,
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
        <form onSubmit={handleAdd} className="surface-panel rounded-lg p-5 grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <input required placeholder={isAr ? 'الاسم التجاري بالعربية *' : 'Arabic Trade Name *'} value={form.tradeNameAr} onChange={(e) => setForm({ ...form, tradeNameAr: e.target.value })} className="h-9 px-3 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)]" />
          <input placeholder={isAr ? 'الاسم الإنجليزي' : 'English Trade Name'} value={form.tradeNameEn} onChange={(e) => setForm({ ...form, tradeNameEn: e.target.value })} className="h-9 px-3 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)]" />
          <input placeholder={isAr ? 'المادة الفعالة (INN)' : 'Generic Name'} value={form.genericName} onChange={(e) => setForm({ ...form, genericName: e.target.value })} className="h-9 px-3 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)]" />
          <input required placeholder={isAr ? 'الباركود *' : 'Barcode *'} value={form.barcode} onChange={(e) => setForm({ ...form, barcode: e.target.value })} className="h-9 px-3 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-mono" dir="ltr" />
          <input required type="number" step="0.01" placeholder={isAr ? 'سعر البيع (SDG) *' : 'Sale Price (SDG) *'} value={form.salePrice} onChange={(e) => setForm({ ...form, salePrice: e.target.value })} className="h-9 px-3 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-mono" dir="ltr" />
          <input type="number" step="0.01" placeholder={isAr ? 'سعر التكلفة (SDG)' : 'Cost Price (SDG)'} value={form.costPrice} onChange={(e) => setForm({ ...form, costPrice: e.target.value })} className="h-9 px-3 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-mono" dir="ltr" />
          <label className="flex items-center gap-2 text-[var(--text-secondary)]">
            <input type="checkbox" checked={form.requiresRx} onChange={(e) => setForm({ ...form, requiresRx: e.target.checked })} />
            {isAr ? 'يتطلب وصفة طبية (Rx)' : 'Prescription Required (Rx)'}
          </label>
          <div className="md:col-span-2 flex justify-end">
            <button type="submit" className="h-9 px-5 rounded-md bg-[var(--accent)] text-white dark:text-[#0B1117] font-semibold cursor-pointer">
              {isAr ? 'حفظ الصنف' : 'Save Medicine'}
            </button>
          </div>
        </form>
      )}

      {editing && (
        <form onSubmit={handleSaveEdit} className="surface-panel rounded-lg p-5 space-y-3 text-xs">
          <div className="font-semibold text-sm">
            {isAr ? `تعديل الصنف: ${editing.tradeNameAr}` : `Edit Medicine: ${editing.tradeNameEn}`}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <input required value={editDraft.barcode} onChange={(e) => setEditDraft({ ...editDraft, barcode: e.target.value })} placeholder="Barcode" className="h-9 px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-mono" dir="ltr" />
            <input required type="number" step="0.01" value={editDraft.salePrice} onChange={(e) => setEditDraft({ ...editDraft, salePrice: e.target.value })} placeholder="Sale Price SDG" className="h-9 px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-mono" dir="ltr" />
            <input required type="number" step="0.01" value={editDraft.costPrice} onChange={(e) => setEditDraft({ ...editDraft, costPrice: e.target.value })} placeholder="Cost Price SDG" className="h-9 px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-mono" dir="ltr" />
            <input required type="number" min="0" value={editDraft.reorderLevel} onChange={(e) => setEditDraft({ ...editDraft, reorderLevel: e.target.value })} placeholder="Reorder Level" className="h-9 px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-mono" dir="ltr" />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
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
                    <div className="text-[11px] text-[var(--text-muted)]">{p.genericName}{p.requiresRx ? ' · Rx' : ''} · v{p.version}</div>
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
                      <td className="py-2.5 px-4 font-mono tabular-nums text-end font-semibold">{totalQty}</td>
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
                        <td className="py-2.5 px-4 font-mono tabular-nums text-end font-semibold">{b.qty}</td>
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
                        <td className="py-2.5 px-4 font-mono tabular-nums text-end font-semibold">{b.qty}</td>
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
                      <td className="py-2.5 px-4 font-mono tabular-nums text-end font-semibold">{availableQty}</td>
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
                      <td className="py-2.5 px-4 font-mono tabular-nums text-end font-semibold">{b.qty}</td>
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
                      {m.qtyDelta > 0 ? `+${m.qtyDelta}` : m.qtyDelta}
                    </td>
                    <td className="py-2.5 px-4 text-[var(--text-secondary)]">{m.note}</td>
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
