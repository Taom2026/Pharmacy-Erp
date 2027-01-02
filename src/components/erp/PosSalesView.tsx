import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Barcode,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  FileText,
  History,
  Minus,
  Plus,
  Printer,
  Search,
  SlidersHorizontal,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { ReceiptPreview } from './ReceiptPreview';
import { formatMoneyMinor, generateCsvDownload } from '../../bridge/desktopBridge';
import { formatBankAppLabel } from '../../store/auditReportsHelper';
import {
  lookupProductByBarcode,
  playScannerBeep,
  ScannerKeystrokeDetector,
} from '../../store/barcodeLookup';
import { DEFAULT_BRANDING, PharmacyBranding } from '../../store/brandingStore';
import {
  localTodayIso,
  postSalesReturn,
  postSaleTransaction,
  recordReceiptReprintAudit,
  registerAltBarcodeForProduct,
} from '../../store/erpStore';
import { dispatchThermalReceiptPrint } from '../../store/hardwarePrintService';
import { loadHardwareSettings, saveHardwareSettings } from '../../store/hardwareStore';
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
  computePosPaymentSummary,
  filterPosProducts,
  getCartLineKey,
  getEarliestValidExpiry,
  getExpiredStock,
  getReservedBaseQtyForProduct,
  getSellableStock,
  moveSearchHighlightIndex,
  PosCartItem,
  validatePosCartQuantity,
} from '../../store/posViewHelper';
import {
  findProductUnit,
  formatStockBreakdown,
  getAvailableInUnit,
  getAvailableUnitsForProduct,
  getUnitDisplayName,
  hasMultiLevelPackaging,
  resolveProductDefaultUnit,
} from '../../store/packagingUnitsHelper';
import { buildReceiptPrintData } from '../../store/receiptDataBuilder';
import {
  BeneficiaryType,
  ErpModuleId,
  ErpState,
  Language,
  PermissionId,
  RoleId,
  SaleInvoice,
} from '../../types/erp';
import { HardwareSettings } from '../../types/hardware';

export interface PosSalesViewProps {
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
}: PosSalesViewProps) {
  const isAr = language === 'ar';
  const canInvoiceContract = Boolean(isSystemAdmin || !permissions || permissions.has('contracts.invoice'));
  const canOverrideContract = Boolean(isSystemAdmin || permissions?.has('contracts.override'));
  const canAddProducts = Boolean(isSystemAdmin || permissions?.has('products.add'));

  // Hardware & barcode scanner state (active by default; toggle tucked inside More Options)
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
  const submittingRef = useRef(false);

  // Search & Cart state
  const [query, setQuery] = useState('');
  const [highlightedIdx, setHighlightedIdx] = useState<number>(-1);
  const [cart, setCart] = useState<PosCartItem[]>([]);
  const [selectedCartProductId, setSelectedCartProductId] = useState<string | null>(null);
  const [expandedCartIds, setExpandedCartIds] = useState<Record<string, boolean>>({});
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [confirmClearCart, setConfirmClearCart] = useState(false);

  // Customer, Payment & Secondary Options state
  const [customerId, setCustomerId] = useState<string>('');
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'bank' | 'credit'>('cash');
  const [selectedBankId, setSelectedBankId] = useState<string>('');
  const [bankReferenceNo, setBankReferenceNo] = useState<string>('');
  const [mixedMode, setMixedMode] = useState<boolean>(false);
  const [splitRows, setSplitRows] = useState<
    { id: string; method: 'cash' | 'bank' | 'credit'; bankId: string; amount: string; ref: string }[]
  >([]);
  const [tenderedCash, setTenderedCash] = useState<string>('');
  const [discountInput, setDiscountInput] = useState<string>('');
  const [invoiceNotes, setInvoiceNotes] = useState<string>('');
  const [internalNote, setInternalNote] = useState<string>('');
  const [showMoreOptions, setShowMoreOptions] = useState(false);
  const [showRecentSales, setShowRecentSales] = useState(false);
  const [receiptQuery, setReceiptQuery] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastReceipt, setLastReceipt] = useState<SaleInvoice | null>(null);
  const [pendingPostSale, setPendingPostSale] = useState<SaleInvoice | null>(null);

  // Medical Contract state (hidden until user explicitly selects a contract)
  const [invoiceType, setInvoiceType] = useState<'cash' | 'medical_contract'>('cash');
  const [selectedInstId, setSelectedInstId] = useState<string>('');
  const [beneficiaryCode, setBeneficiaryCode] = useState<string>('');
  const [beneficiaryName, setBeneficiaryName] = useState<string>('');
  const [beneficiaryType, setBeneficiaryType] = useState<BeneficiaryType>('employee');
  const [relationship, setRelationship] = useState<'same_person' | 'first_degree_relative' | ''>('');
  const [overrideEnabled, setOverrideEnabled] = useState(false);
  const [overridePatientPct, setOverridePatientPct] = useState('');
  const [overrideReason, setOverrideReason] = useState('');

  const todayIso = localTodayIso();
  const activeBanks = useMemo(() => getActiveOrgBanks(state.banks, orgId), [state.banks, orgId]);
  const products = useMemo(() => state.products.filter((p) => p.orgId === orgId), [state.products, orgId]);
  const customers = useMemo(() => state.customers.filter((c) => c.orgId === orgId), [state.customers, orgId]);
  const orgSales = useMemo(() => state.sales.filter((s) => s.orgId === orgId), [state.sales, orgId]);
  const selectedCustomer = customers.find((c) => c.id === customerId) ?? null;

  const activeInstitutions = useMemo(
    () => (state.medicalInstitutions ?? []).filter((i) => i.orgId === orgId && i.status === 'active'),
    [state.medicalInstitutions, orgId],
  );
  const contractRules = useMemo(
    () => (state.medicalContractRules ?? []).filter((r) => r.orgId === orgId),
    [state.medicalContractRules, orgId],
  );
  const selectedInst =
    invoiceType === 'medical_contract' && selectedInstId
      ? activeInstitutions.find((i) => i.id === selectedInstId) ?? null
      : null;

  const activeOrg = useMemo(
    () => state.organizations.find((o) => o.id === orgId),
    [state.organizations, orgId],
  );

  // Auto-focus search field on mount
  useEffect(() => {
    const timer = setTimeout(() => searchInputRef.current?.focus(), 30);
    return () => clearTimeout(timer);
  }, []);

  // Auto-clear brief inline remove confirmation after 4 seconds
  useEffect(() => {
    if (!confirmRemoveId) return;
    const t = setTimeout(() => setConfirmRemoveId(null), 4000);
    return () => clearTimeout(t);
  }, [confirmRemoveId]);

  useEffect(() => {
    if (!confirmClearCart) return;
    const t = setTimeout(() => setConfirmClearCart(false), 4000);
    return () => clearTimeout(t);
  }, [confirmClearCart]);

  const getAvailable = useCallback(
    (productId: string) => getSellableStock(state.batches, orgId, branchId, productId, todayIso),
    [state.batches, orgId, branchId, todayIso],
  );

  const getExpiredQty = useCallback(
    (productId: string) => getExpiredStock(state.batches, orgId, branchId, productId, todayIso),
    [state.batches, orgId, branchId, todayIso],
  );

  const filteredProducts = useMemo(() => filterPosProducts(products, query), [products, query]);

  // Reset keyboard highlight cleanly when query changes
  useEffect(() => {
    if (query.trim() === '') {
      setHighlightedIdx(-1);
    } else if (filteredProducts.length > 0) {
      setHighlightedIdx(0);
    } else {
      setHighlightedIdx(-1);
    }
  }, [query, filteredProducts.length]);

  const addToCart = useCallback(
    (productId: string, overrideUnitId?: string): boolean => {
      setError(null);
      const prod = products.find((p) => p.id === productId);
      if (!prod) return false;
      const sellableBase = getAvailable(productId);
      const expQtyBase = getExpiredQty(productId);
      const unitObj = overrideUnitId
        ? findProductUnit(prod, overrideUnitId) ?? resolveProductDefaultUnit(prod, 'sale')
        : resolveProductDefaultUnit(prod, 'sale');
      const unitId = hasMultiLevelPackaging(prod) ? unitObj.id : undefined;
      const factor = Math.max(1, unitObj.multiplier);
      const unitName = getUnitDisplayName(unitObj, language);
      const unitSalePriceMinor = unitObj.salePriceMinor;
      const lineKey = getCartLineKey(productId, unitId);

      const currentLineQty = cart.find((i) => (i.lineKey ?? getCartLineKey(i.productId, i.unitId)) === lineKey)?.qty ?? 0;
      const reservedOtherBase = getReservedBaseQtyForProduct(cart, productId, lineKey);
      const availableBaseForLine = Math.max(0, sellableBase - reservedOtherBase);
      const availableInUnit = getAvailableInUnit(availableBaseForLine, factor);

      const check = validatePosCartQuantity(prod, currentLineQty + 1, availableInUnit, getAvailableInUnit(expQtyBase, factor));
      if (!check.ok) {
        if (hasMultiLevelPackaging(prod) && sellableBase > reservedOtherBase) {
          setError(
            isAr
              ? `المتبقي من المخزون لا يكفي لإضافة ${unitName} إضافي (المتاح بالوحدة الصغرى: ${sellableBase - reservedOtherBase}).`
              : `Remaining stock cannot cover another ${unitName} (${sellableBase - reservedOtherBase} base units left).`,
          );
        } else {
          setError(isAr ? (check.errorAr ?? 'الكمية غير متوفرة.') : (check.errorEn ?? 'Insufficient stock.'));
        }
        return false;
      }

      setCart((prev) => {
        const existing = prev.find((i) => (i.lineKey ?? getCartLineKey(i.productId, i.unitId)) === lineKey);
        if (existing) {
          return prev.map((i) =>
            (i.lineKey ?? getCartLineKey(i.productId, i.unitId)) === lineKey
              ? { ...i, qty: i.qty + 1 }
              : i,
          );
        }
        return [
          ...prev,
          {
            lineKey,
            productId,
            qty: 1,
            unitId,
            unitName,
            conversionFactor: factor,
            unitSalePriceMinor,
          },
        ];
      });
      setSelectedCartProductId(lineKey);
      setConfirmRemoveId(null);
      return true;
    },
    [products, cart, getAvailable, getExpiredQty, isAr, language],
  );

  const setItemQtyDirect = useCallback(
    (lineKey: string, rawQty: number) => {
      const target = cart.find((i) => (i.lineKey ?? getCartLineKey(i.productId, i.unitId)) === lineKey);
      if (!target) return;
      const prod = products.find((p) => p.id === target.productId);
      const factor = Math.max(1, target.conversionFactor ?? 1);
      const sellableBase = getAvailable(target.productId);
      const reservedOtherBase = getReservedBaseQtyForProduct(cart, target.productId, lineKey);
      const maxInUnit = getAvailableInUnit(Math.max(0, sellableBase - reservedOtherBase), factor);
      const expInUnit = getAvailableInUnit(getExpiredQty(target.productId), factor);
      const check = validatePosCartQuantity(prod, rawQty, maxInUnit, expInUnit);
      if (!check.ok) {
        setError(isAr ? (check.errorAr ?? 'الكمية غير صالحة.') : (check.errorEn ?? 'Invalid quantity.'));
        return;
      }
      setError(null);
      setCart((prev) =>
        prev.map((i) =>
          (i.lineKey ?? getCartLineKey(i.productId, i.unitId)) === lineKey
            ? { ...i, qty: check.qty }
            : i,
        ),
      );
      setSelectedCartProductId(lineKey);
    },
    [cart, products, getAvailable, getExpiredQty, isAr],
  );

  const stepItemQty = useCallback(
    (lineKey: string, delta: number) => {
      const existing = cart.find((i) => (i.lineKey ?? getCartLineKey(i.productId, i.unitId)) === lineKey);
      if (!existing) return;
      if (delta < 0 && existing.qty <= 1) {
        setConfirmRemoveId(lineKey);
        return;
      }
      setItemQtyDirect(lineKey, existing.qty + delta);
    },
    [cart, setItemQtyDirect],
  );

  const changeCartItemUnit = useCallback(
    (currentLineKey: string, nextUnitId: string) => {
      const current = cart.find((i) => (i.lineKey ?? getCartLineKey(i.productId, i.unitId)) === currentLineKey);
      if (!current) return;
      const prod = products.find((p) => p.id === current.productId);
      if (!prod) return;
      const nextUnit = findProductUnit(prod, nextUnitId);
      if (!nextUnit) return;
      const nextKey = getCartLineKey(prod.id, nextUnit.id);
      if (nextKey === currentLineKey) return;

      const sellableBase = getAvailable(prod.id);
      const existingTarget = cart.find((i) => (i.lineKey ?? getCartLineKey(i.productId, i.unitId)) === nextKey);
      const reservedOtherBase = cart.reduce((sum, item) => {
        if (item.productId !== prod.id) return sum;
        const k = item.lineKey ?? getCartLineKey(item.productId, item.unitId);
        if (k === currentLineKey || k === nextKey) return sum;
        return sum + Math.max(0, item.qty) * Math.max(1, item.conversionFactor ?? 1);
      }, 0);
      const desiredQty = current.qty + (existingTarget?.qty ?? 0);
      const neededBase = desiredQty * Math.max(1, nextUnit.multiplier);
      if (neededBase + reservedOtherBase > sellableBase) {
        const unitLabel = getUnitDisplayName(nextUnit, language);
        const maxAvail = getAvailableInUnit(Math.max(0, sellableBase - reservedOtherBase), nextUnit.multiplier);
        setError(
          isAr
            ? `المخزون المتاح لا يكفي لـ ${desiredQty} ${unitLabel} (الحد الأقصى المتاح: ${maxAvail}).`
            : `Insufficient stock for ${desiredQty} ${unitLabel} (max available: ${maxAvail}).`,
        );
        return;
      }

      setError(null);
      setCart((prev) => {
        if (existingTarget) {
          return prev
            .filter((i) => (i.lineKey ?? getCartLineKey(i.productId, i.unitId)) !== currentLineKey)
            .map((i) =>
              (i.lineKey ?? getCartLineKey(i.productId, i.unitId)) === nextKey
                ? { ...i, qty: desiredQty }
                : i,
            );
        }
        return prev.map((i) =>
          (i.lineKey ?? getCartLineKey(i.productId, i.unitId)) === currentLineKey
            ? {
                ...i,
                lineKey: nextKey,
                unitId: nextUnit.id,
                unitName: getUnitDisplayName(nextUnit, language),
                conversionFactor: nextUnit.multiplier,
                unitSalePriceMinor: nextUnit.salePriceMinor,
              }
            : i,
        );
      });
      setSelectedCartProductId(nextKey);
    },
    [cart, products, getAvailable, isAr, language],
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
        setLastScanBadge({ barcode: result.barcode, status: 'err', label: isAr ? 'غير مسجل' : 'Not registered' });
        return;
      }

      const matchedProduct = result.product!;
      setUnknownBarcode(null);
      if (result.status === 'duplicate') {
        setError(
          isAr
            ? `تنبيه: يوجد أكثر من صنف بنفس الباركود (${result.barcode}). تم اختيار: ${matchedProduct.tradeNameAr}.`
            : `Warning: Multiple products share barcode (${result.barcode}). Selected: ${matchedProduct.tradeNameEn}.`,
        );
      } else {
        setError(null);
      }

      const matchedUnit = result.matchedUnit
        ? findProductUnit(matchedProduct, result.matchedUnit.id, result.matchedUnit.name)
        : undefined;
      const effectiveUnit = matchedUnit ?? resolveProductDefaultUnit(matchedProduct, 'sale');
      const unitId = hasMultiLevelPackaging(matchedProduct) ? effectiveUnit.id : undefined;
      const factor = Math.max(1, effectiveUnit.multiplier);
      const unitName = getUnitDisplayName(effectiveUnit, language);
      const lineKey = getCartLineKey(matchedProduct.id, unitId);

      const sellableBase = getAvailable(matchedProduct.id);
      const expQtyBase = getExpiredQty(matchedProduct.id);
      const currentQty = cart.find((i) => (i.lineKey ?? getCartLineKey(i.productId, i.unitId)) === lineKey)?.qty ?? 0;
      const reservedOtherBase = getReservedBaseQtyForProduct(cart, matchedProduct.id, lineKey);
      const maxInUnit = getAvailableInUnit(Math.max(0, sellableBase - reservedOtherBase), factor);
      const check = validatePosCartQuantity(
        matchedProduct,
        currentQty + 1,
        maxInUnit,
        getAvailableInUnit(expQtyBase, factor),
      );
      if (!check.ok) {
        playScannerBeep('error', updatedHw.scanner.soundEnabled);
        setError(isAr ? (check.errorAr ?? 'مخزون غير كافٍ.') : (check.errorEn ?? 'Insufficient stock.'));
        setLastScanBadge({
          barcode: result.barcode,
          status: 'err',
          label: isAr ? 'مخزون غير كافٍ' : 'Out of stock',
        });
        return;
      }

      setCart((prev) => {
        const existing = prev.find((i) => (i.lineKey ?? getCartLineKey(i.productId, i.unitId)) === lineKey);
        if (existing) {
          return prev.map((i) =>
            (i.lineKey ?? getCartLineKey(i.productId, i.unitId)) === lineKey
              ? { ...i, qty: i.qty + 1 }
              : i,
          );
        }
        return [
          ...prev,
          {
            lineKey,
            productId: matchedProduct.id,
            qty: 1,
            unitId,
            unitName,
            conversionFactor: factor,
            unitSalePriceMinor: effectiveUnit.salePriceMinor,
          },
        ];
      });
      setSelectedCartProductId(lineKey);
      playScannerBeep('ok', updatedHw.scanner.soundEnabled);
      setLastScanBadge({
        barcode: result.barcode,
        status: 'ok',
        label: hasMultiLevelPackaging(matchedProduct)
          ? `${isAr ? matchedProduct.tradeNameAr : matchedProduct.tradeNameEn} (${unitName})`
          : (isAr ? matchedProduct.tradeNameAr : matchedProduct.tradeNameEn),
      });
    },
    [products, cart, isAr, language, getAvailable, getExpiredQty],
  );

  // Totals & Medical Contract calculations (preserving 100% of existing business logic)
  const cartTotalUnits = cart.reduce((s, item) => s + item.qty, 0);
  const cartSubtotalMinor = cart.reduce((sum, item) => {
    const p = products.find((x) => x.id === item.productId);
    const unitPrice = item.unitSalePriceMinor ?? p?.salePriceMinor ?? 0;
    return sum + unitPrice * item.qty;
  }, 0);

  const requestedDiscountMinor = discountInput.trim() === '' ? 0 : (parseDecimalToMinor(discountInput) ?? 0);
  const effectiveBeneficiaryType: BeneficiaryType = selectedInst?.requiresRelationship
    ? relationship === 'first_degree_relative'
      ? 'relative_first_degree'
      : 'employee'
    : beneficiaryType;

  const applicableRule = useMemo(() => {
    if (invoiceType !== 'medical_contract' || !selectedInst) return null;
    return resolveApplicableRule(contractRules, selectedInst.id, todayIso, effectiveBeneficiaryType);
  }, [invoiceType, selectedInst, contractRules, todayIso, effectiveBeneficiaryType]);

  const contractPreview = useMemo(() => {
    if (invoiceType !== 'medical_contract' || !selectedInst || cartSubtotalMinor <= 0) return null;
    const overrideBps =
      overrideEnabled && canOverrideContract && overridePatientPct.trim() !== ''
        ? parsePercentToBps(overridePatientPct) ?? undefined
        : undefined;
    const lineCats = cart.map((item) => {
      const p = products.find((x) => x.id === item.productId);
      const unitPrice = item.unitSalePriceMinor ?? p?.salePriceMinor ?? 0;
      return { category: p?.category, lineTotalMinor: unitPrice * item.qty };
    });
    return calculateContractInvoice({
      institution: selectedInst,
      rule: applicableRule,
      invoiceDate: todayIso,
      subtotalMinor: cartSubtotalMinor,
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
    cartSubtotalMinor,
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

  const tenderedCashMinor =
    !mixedMode && paymentMethod === 'cash' && tenderedCash.trim() !== ''
      ? (parseDecimalToMinor(tenderedCash) ?? 0)
      : null;

  const summary = computePosPaymentSummary({
    subtotalMinor: cartSubtotalMinor,
    requestedDiscountMinor,
    contractPatientDueMinor:
      invoiceType === 'medical_contract' && contractPreview?.ok
        ? contractPreview.breakdown.patientContributionMinor
        : null,
    tenderedCashMinor,
  });

  const patientDueMinor = summary.finalTotalMinor;
  const hasRxInCart = cart.some((i) => products.find((p) => p.id === i.productId)?.requiresRx);
  const moreOptionsBadgeCount =
    (discountInput.trim() !== '' && requestedDiscountMinor > 0 ? 1 : 0) +
    (invoiceNotes.trim() !== '' ? 1 : 0) +
    (internalNote.trim() !== '' ? 1 : 0) +
    (bankReferenceNo.trim() !== '' ? 1 : 0);

  const handleCheckout = async () => {
    if (submittingRef.current || cart.length === 0) return;
    setError(null);

    if (invoiceType === 'medical_contract' && !selectedInst) {
      setError(isAr ? 'يرجى اختيار المؤسسة المتعاقدة أولاً.' : 'Please select a medical contract institution first.');
      return;
    }

    if (summary.hasDiscountError) {
      setError(
        isAr
          ? 'قيمة الخصم لا يمكن أن تساوي أو تتجاوز إجمالي الفاتورة.'
          : 'Discount cannot equal or exceed invoice subtotal.',
      );
      return;
    }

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
              ? isAr
                ? 'لا توجد بنوك نشطة مسجلة. يرجى إضافة بنك من إدارة الحسابات البنكية أولاً.'
                : 'No active banks found. Add a bank account first.'
              : isAr
                ? 'يرجى اختيار البنك أو تطبيق الدفع.'
                : 'Select a bank or payment app for each Bank row.',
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
            ? `مجموع الدفعات (${formatMoneyMinor(sumSplit)}) لا يطابق الإجمالي المطلوب (${formatMoneyMinor(patientDueMinor)}).`
            : `Split total (${formatMoneyMinor(sumSplit)}) must equal amount due (${formatMoneyMinor(patientDueMinor)}).`,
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
            ? isAr
              ? 'لا توجد بنوك نشطة مسجلة. يرجى إضافة بنك من إدارة الحسابات البنكية أولاً.'
              : 'No active banks found. Add a bank account first.'
            : isAr
              ? 'يرجى اختيار البنك أو تطبيق الدفع.'
              : 'Please select a bank or payment app.',
        );
        return;
      }
      if (
        paymentMethod === 'cash' &&
        tenderedCash.trim() !== '' &&
        (parseDecimalToMinor(tenderedCash) === null || (parseDecimalToMinor(tenderedCash) ?? -1) < 0)
      ) {
        setError(isAr ? 'المبلغ المدفوع غير صالح.' : 'Invalid cash amount entered.');
        return;
      }
    }

    submittingRef.current = true;
    setIsSubmitting(true);
    try {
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
        items: cart.map((item) => ({
          productId: item.productId,
          qty: item.qty,
          unitId: item.unitId,
          unitName: item.unitName,
          conversionFactor: item.conversionFactor,
          unitSalePriceMinor: item.unitSalePriceMinor,
        })),
        invoiceType,
        requestedDiscountMinor,
        notes: invoiceNotes,
        internalNote,
        contract:
          invoiceType === 'medical_contract' && selectedInst
            ? {
                institutionId: selectedInst.id,
                beneficiaryCode,
                beneficiaryName,
                beneficiaryType: effectiveBeneficiaryType,
                relationship: selectedInst.requiresRelationship ? relationship || null : null,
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
        !mixedMode && paymentMethod === 'cash' && tenderedCashMinor !== null ? tenderedCashMinor : undefined;

      onUpdateState(res.state);
      setCart([]);
      setSelectedCartProductId(null);
      setExpandedCartIds({});
      setConfirmRemoveId(null);
      setConfirmClearCart(false);
      setTenderedCash('');
      setBankReferenceNo('');
      setMixedMode(false);
      setSplitRows([]);
      setDiscountInput('');
      setInvoiceNotes('');
      setInternalNote('');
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
      // Optional invoice workflow: sale is already committed once — never force preview open.
      setPendingPostSale(res.invoice);
      setQuery('');
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  // Global USB HID barcode scanner listener (ignores shortcuts & non-search text inputs)
  const processScanRef = useRef(processScannedBarcode);
  processScanRef.current = processScannedBarcode;
  const hwRef = useRef(hardwareSettings);
  hwRef.current = hardwareSettings;

  useEffect(() => {
    if (!scannerEnabled || lastReceipt !== null || pendingPostSale !== null) {
      scannerDetectorRef.current.reset();
      return;
    }

    const onScannerKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (document.querySelector('[role="dialog"]')) return;
      const target = e.target as HTMLElement | null;
      const isEditable =
        target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT');
      const isPosSearchBox = isEditable && target === searchInputRef.current;

      const outcome = scannerDetectorRef.current.feedKey(e.key, performance.now(), hwRef.current.scanner);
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
  }, [scannerEnabled, lastReceipt, pendingPostSale]);

  // POS keyboard shortcuts (F2 search, F9 checkout, Escape cancel) without colliding with scanner bursts
  useEffect(() => {
    const onPosKey = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'Escape') {
        if (pendingPostSale) {
          e.preventDefault();
          setPendingPostSale(null);
          setError(null);
          setTimeout(() => searchInputRef.current?.focus(), 40);
          return;
        }
        if (confirmRemoveId) {
          setConfirmRemoveId(null);
          return;
        }
        if (confirmClearCart) {
          setConfirmClearCart(false);
          return;
        }
        if (query && document.activeElement === searchInputRef.current) {
          setQuery('');
          return;
        }
      }
      if (document.querySelector('[role="dialog"]')) return;
      if (e.key === 'F2') {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        return;
      }
      if (e.key === 'F9' && cart.length > 0 && !isSubmitting) {
        const target = e.target as HTMLElement | null;
        if (target && (target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) return;
        e.preventDefault();
        void handleCheckout();
      }
    };
    window.addEventListener('keydown', onPosKey);
    return () => window.removeEventListener('keydown', onPosKey);
  });

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      if (filteredProducts.length === 0) return;
      e.preventDefault();
      setHighlightedIdx((prev) => moveSearchHighlightIndex(prev, 'next', filteredProducts.length));
      return;
    }
    if (e.key === 'ArrowUp') {
      if (filteredProducts.length === 0) return;
      e.preventDefault();
      setHighlightedIdx((prev) => moveSearchHighlightIndex(prev, 'prev', filteredProducts.length));
      return;
    }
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
    if (highlightedIdx >= 0 && filteredProducts[highlightedIdx]) {
      if (addToCart(filteredProducts[highlightedIdx].id)) {
        setQuery('');
      }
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

  const handleContinueAfterSale = () => {
    setPendingPostSale(null);
    setError(null);
    setTimeout(() => searchInputRef.current?.focus(), 40);
  };

  const quickCashSteps =
    patientDueMinor > 0
      ? [
          patientDueMinor,
          Math.ceil(patientDueMinor / 100000) * 100000,
          Math.ceil(patientDueMinor / 500000) * 500000,
        ].filter((v, i, arr) => v >= patientDueMinor && arr.indexOf(v) === i)
      : [];

  return (
    <div className="space-y-4">
      {/* Slim optional utility bar — zero visual clutter */}
      <div className="flex flex-wrap items-center justify-between gap-2 min-h-[28px]">
        <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
          {lastScanBadge && (
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded border text-[11px] font-medium ${
                lastScanBadge.status === 'ok'
                  ? 'border-[#16A34A]/35 bg-[#16A34A]/10 text-[#15803D] dark:text-[#4ADE80]'
                  : 'border-[#DC2626]/35 bg-[#DC2626]/10 text-[#B91C1C] dark:text-[#F87171]'
              }`}
            >
              <Barcode className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate max-w-[200px]">{lastScanBadge.label}</span>
              <span className="font-mono opacity-75" dir="ltr">
                ({lastScanBadge.barcode})
              </span>
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => setShowRecentSales((v) => !v)}
          className="h-8 px-3 rounded-md border border-[var(--border-hairline)] bg-[var(--surface)] hover:bg-[var(--surface-subtle)] text-xs font-medium text-[var(--text-secondary)] inline-flex items-center gap-1.5 cursor-pointer"
        >
          <History className="w-3.5 h-3.5" />
          <span>
            {isAr ? `الفواتير الصادرة (${orgSales.length})` : `Issued Receipts (${orgSales.length})`}
          </span>
          {showRecentSales ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </button>
      </div>

      {/* Main 3-Area POS Layout: [A. Search + B. Cart] | [C. Payment & Checkout] */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-7 xl:col-span-8 space-y-4">
          {/* AREA A: Product Search */}
          <section className="space-y-2.5">
            <div className="relative">
              <Search className="w-5 h-5 text-[var(--accent)] absolute top-1/2 -translate-y-1/2 start-4 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={handleSearchKeyDown}
                placeholder={
                  isAr
                    ? 'ابحث عن الدواء بالاسم أو امسح الباركود'
                    : 'Search medicine by name or scan barcode'
                }
                aria-label={
                  isAr
                    ? 'ابحث عن الدواء بالاسم أو امسح الباركود'
                    : 'Search medicine by name or scan barcode'
                }
                className="w-full h-12 ps-12 pe-10 rounded-lg border-2 border-[var(--border-strong)] focus:border-[var(--accent)] bg-[var(--surface)] text-base font-medium text-[var(--text-primary)] placeholder:text-[var(--text-muted)] shadow-xs transition-colors"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    searchInputRef.current?.focus();
                  }}
                  aria-label={isAr ? 'مسح البحث' : 'Clear search'}
                  className="absolute top-1/2 -translate-y-1/2 end-3 p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {/* Unknown Barcode Recovery Card (only visible after scanning an unregistered barcode) */}
            {unknownBarcode && (
              <div className="rounded-lg border border-[#DC2626]/40 bg-[#DC2626]/5 p-3 space-y-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-bold text-[#DC2626] flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>{isAr ? 'المنتج غير مسجل' : 'Product Not Registered'}</span>
                    <span className="font-mono text-[var(--text-primary)]" dir="ltr">
                      ({unknownBarcode})
                    </span>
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
                  <select
                    value={linkTargetProductId}
                    onChange={(e) => setLinkTargetProductId(e.target.value)}
                    className="h-8 px-2 rounded border border-[var(--border-hairline)] bg-[var(--surface)] max-w-[200px]"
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
                    {isAr ? 'ربط بصنف موجود' : 'Link to Existing'}
                  </button>
                  {canAddProducts && onNavigate && (
                    <button
                      type="button"
                      onClick={() => onNavigate('products')}
                      className="h-8 px-3 rounded border border-[var(--accent)] text-[var(--accent)] font-semibold cursor-pointer"
                    >
                      {isAr ? 'تسجيل صنف جديد' : 'Register New'}
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Minimal Search Results: ONLY Medicine Name, Strength, Available Qty, Selling Price */}
            <div className="surface-panel rounded-lg overflow-hidden">
              {filteredProducts.length === 0 ? (
                <div className="py-8 px-4 text-center space-y-1">
                  <div className="text-sm font-semibold text-[var(--text-primary)]">
                    {isAr ? 'لم يتم العثور على الدواء' : 'No medicine found'}
                  </div>
                  <div className="text-xs text-[var(--text-muted)]">
                    {isAr
                      ? 'تحقق من الاسم أو أعد مسح الباركود.'
                      : 'Check the spelling or scan the barcode again.'}
                  </div>
                </div>
              ) : (
                <div className="divide-y divide-[var(--border-hairline)] max-h-[260px] overflow-y-auto">
                  {filteredProducts.map((p, idx) => {
                    const avail = getAvailable(p.id);
                    const isActive = idx === highlightedIdx;
                    const defaultSale = resolveProductDefaultUnit(p, 'sale');
                    const hasPkg = hasMultiLevelPackaging(p);
                    return (
                      <button
                        key={p.id}
                        type="button"
                        disabled={avail === 0}
                        onMouseEnter={() => setHighlightedIdx(idx)}
                        onClick={() => {
                          if (addToCart(p.id) && query.trim()) {
                            setQuery('');
                            searchInputRef.current?.focus();
                          }
                        }}
                        className={`w-full px-4 py-2.5 flex items-center justify-between gap-3 text-start transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                          isActive
                            ? 'bg-[var(--accent-soft)]'
                            : 'hover:bg-[var(--surface-subtle)]'
                        }`}
                      >
                        <div className="min-w-0 flex flex-col">
                          <div className="flex items-baseline gap-2 flex-wrap">
                            <span className="text-sm font-semibold text-[var(--text-primary)] truncate">
                              {isAr ? p.tradeNameAr : p.tradeNameEn}
                            </span>
                            {p.dosageStrength && (
                              <span className="text-xs text-[var(--text-muted)] font-mono" dir="ltr">
                                {p.dosageStrength}
                              </span>
                            )}
                          </div>
                          {hasPkg && (
                            <span className="text-[11px] text-[var(--text-muted)]">
                              {formatStockBreakdown(avail, p, language)}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-4 shrink-0">
                          <span
                            className={`text-xs font-mono tabular-nums font-medium ${
                              avail === 0 ? 'text-[#DC2626]' : 'text-[var(--text-secondary)]'
                            }`}
                          >
                            {hasPkg
                              ? `${getAvailableInUnit(avail, defaultSale.multiplier)} ${getUnitDisplayName(defaultSale, language)}`
                              : (isAr ? `المتاح: ${avail}` : `Qty: ${avail}`)}
                          </span>
                          <span
                            className="text-sm font-mono tabular-nums font-bold text-[var(--text-primary)] min-w-[78px] text-end"
                            dir="ltr"
                          >
                            {formatMoneyMinor(defaultSale.salePriceMinor)}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </section>

          {/* AREA B: Shopping Cart */}
          <section className="surface-panel rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-[var(--border-hairline)] flex items-center justify-between gap-2">
              <div className="flex items-baseline gap-2">
                <h2 className="text-base font-bold text-[var(--text-primary)]">
                  {isAr ? 'سلة المبيعات' : 'Shopping Cart'}
                </h2>
                {cart.length > 0 && (
                  <span className="text-xs text-[var(--text-muted)] font-mono tabular-nums">
                    ({cart.length} {isAr ? 'صنف' : 'items'} · {cartTotalUnits} {isAr ? 'وحدة' : 'units'})
                  </span>
                )}
              </div>

              {cart.length >= 2 && (
                <div className="flex items-center gap-1.5 text-xs">
                  {confirmClearCart ? (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setCart([]);
                          setSelectedCartProductId(null);
                          setExpandedCartIds({});
                          setConfirmClearCart(false);
                          setError(null);
                        }}
                        className="h-7 px-2.5 rounded bg-[#DC2626] text-white font-semibold cursor-pointer"
                      >
                        {isAr ? 'تأكيد التفريغ' : 'Confirm Clear'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmClearCart(false)}
                        className="h-7 px-2 rounded border border-[var(--border-hairline)] text-[var(--text-secondary)] cursor-pointer"
                      >
                        {isAr ? 'إلغاء' : 'Cancel'}
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmClearCart(true)}
                      className="text-xs text-[var(--text-muted)] hover:text-[#DC2626] cursor-pointer"
                    >
                      {isAr ? 'تفريغ السلة' : 'Clear Cart'}
                    </button>
                  )}
                </div>
              )}
            </div>

            {cart.length === 0 ? (
              <div className="py-12 px-4 text-center text-sm text-[var(--text-muted)]">
                {isAr
                  ? 'السلة فارغة — ابحث عن دواء أو امسح الباركود لإضافته.'
                  : 'Cart is empty — search a medicine or scan a barcode to add.'}
              </div>
            ) : (
              <div className="overflow-x-auto max-h-[46vh] overflow-y-auto">
                <table className="w-full text-sm border-collapse">
                  <thead className="sticky top-0 bg-[var(--surface-subtle)] border-b border-[var(--border-hairline)] text-xs text-[var(--text-muted)]">
                    <tr>
                      <th className="py-2 px-4 text-start font-medium">{isAr ? 'الدواء' : 'Medicine'}</th>
                      <th className="py-2 px-3 text-end font-medium">{isAr ? 'السعر' : 'Unit'}</th>
                      <th className="py-2 px-3 text-center font-medium">{isAr ? 'الكمية' : 'Qty'}</th>
                      <th className="py-2 px-3 text-end font-medium">{isAr ? 'الإجمالي' : 'Total'}</th>
                      <th className="py-2 px-3 text-end font-medium w-[1%]" aria-label={isAr ? 'إجراءات' : 'Actions'} />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-hairline)]">
                    {cart.map((item) => {
                      const p = products.find((x) => x.id === item.productId);
                      if (!p) return null;
                      const lineKey = item.lineKey ?? getCartLineKey(item.productId, item.unitId);
                      const availableUnits = getAvailableUnitsForProduct(p, 'sale');
                      const hasPkg = hasMultiLevelPackaging(p) && availableUnits.length > 1;
                      const factor = Math.max(1, item.conversionFactor ?? 1);
                      const unitPrice = item.unitSalePriceMinor ?? p.salePriceMinor;
                      const sellableBase = getAvailable(p.id);
                      const reservedOtherBase = getReservedBaseQtyForProduct(cart, p.id, lineKey);
                      const maxInUnit = getAvailableInUnit(Math.max(0, sellableBase - reservedOtherBase), factor);
                      const isSelected = selectedCartProductId === lineKey;
                      const isExpanded = Boolean(expandedCartIds[lineKey]);
                      const isConfirmingRemove = confirmRemoveId === lineKey;
                      const earliestExpiry = isExpanded
                        ? getEarliestValidExpiry(state.batches, orgId, branchId, p.id, todayIso)
                        : null;

                      return (
                        <tr
                          key={lineKey}
                          onClick={() => setSelectedCartProductId(lineKey)}
                          className={`transition-colors ${
                            isSelected
                              ? 'bg-[var(--accent-soft)]/70 shadow-[inset_3px_0_0_var(--accent)] rtl:shadow-[inset_-3px_0_0_var(--accent)]'
                              : 'hover:bg-[var(--surface-subtle)]/60'
                          }`}
                        >
                          <td className="py-2.5 px-4 align-middle">
                            <div className="flex items-center gap-1.5 min-w-[140px]">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setExpandedCartIds((prev) => ({
                                    ...prev,
                                    [lineKey]: !prev[lineKey],
                                  }));
                                }}
                                aria-label={isAr ? 'عرض التفاصيل الإضافية' : 'Toggle details'}
                                className="p-0.5 text-[var(--text-muted)] hover:text-[var(--accent)] cursor-pointer shrink-0"
                              >
                                {isExpanded ? (
                                  <ChevronUp className="w-3.5 h-3.5" />
                                ) : (
                                  <ChevronDown className="w-3.5 h-3.5" />
                                )}
                              </button>
                              <div className="flex flex-col gap-1 min-w-0">
                                <span className="font-semibold text-[var(--text-primary)] leading-snug">
                                  {isAr ? p.tradeNameAr : p.tradeNameEn}
                                </span>
                                {hasPkg && (
                                  <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                                    <select
                                      value={item.unitId ?? availableUnits[0].id}
                                      onChange={(e) => changeCartItemUnit(lineKey, e.target.value)}
                                      aria-label={isAr ? 'وحدة البيع' : 'Selling Unit'}
                                      className="h-6 px-1.5 rounded border border-[var(--border-hairline)] bg-[var(--surface)] text-[11px] font-medium text-[var(--accent)] cursor-pointer"
                                    >
                                      {availableUnits.map((u) => (
                                        <option key={u.id} value={u.id}>
                                          {getUnitDisplayName(u, language)}
                                          {u.multiplier > 1 ? ` (×${u.multiplier})` : ''}
                                        </option>
                                      ))}
                                    </select>
                                    <span className="text-[10px] font-mono text-[var(--text-muted)]">
                                      {isAr ? `متاح: ${maxInUnit}` : `Avail: ${maxInUnit}`}
                                    </span>
                                  </div>
                                )}
                              </div>
                            </div>
                            {isExpanded && (
                              <div className="mt-1.5 ps-5 text-xs text-[var(--text-muted)] flex flex-wrap gap-x-3 gap-y-1">
                                {p.genericName && <span>{p.genericName}</span>}
                                {p.dosageStrength && (
                                  <span className="font-mono" dir="ltr">
                                    {p.dosageStrength}
                                  </span>
                                )}
                                <span className="font-mono" dir="ltr">
                                  {p.barcode}
                                </span>
                                <span>
                                  {hasPkg
                                    ? `${isAr ? 'إجمالي المتاح:' : 'Total Stock:'} ${formatStockBreakdown(sellableBase, p, language)}`
                                    : (isAr ? `المتاح: ${sellableBase}` : `Stock: ${sellableBase}`)}
                                </span>
                                {earliestExpiry && (
                                  <span className="font-mono" dir="ltr">
                                    FEFO: {earliestExpiry}
                                  </span>
                                )}
                                {p.requiresRx && (
                                  <span className="font-semibold text-[#D97706]">Rx</span>
                                )}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-end font-mono tabular-nums text-xs text-[var(--text-secondary)] whitespace-nowrap" dir="ltr">
                            {formatMoneyMinor(unitPrice)}
                          </td>
                          <td className="py-2.5 px-3 align-middle" onClick={(e) => e.stopPropagation()}>
                            <div className="inline-flex items-center justify-center gap-1 mx-auto">
                              <button
                                type="button"
                                onClick={() => stepItemQty(lineKey, -1)}
                                aria-label={isAr ? 'إنقاص الكمية' : 'Decrease quantity'}
                                className="h-8 w-8 rounded-md border border-[var(--border-hairline)] bg-[var(--surface)] hover:bg-[var(--surface-subtle)] flex items-center justify-center cursor-pointer"
                              >
                                <Minus className="w-3.5 h-3.5" />
                              </button>
                              <input
                                type="number"
                                min={1}
                                max={maxInUnit}
                                step={1}
                                value={item.qty}
                                onChange={(e) => {
                                  const raw = Number(e.target.value);
                                  if (!Number.isFinite(raw) || raw < 1) return;
                                  setItemQtyDirect(lineKey, Math.trunc(raw));
                                }}
                                aria-label={isAr ? 'كمية الصنف' : 'Item quantity'}
                                className="h-8 w-12 px-1 text-center font-mono tabular-nums text-sm font-semibold rounded-md border border-[var(--border-hairline)] bg-[var(--surface)]"
                                dir="ltr"
                              />
                              <button
                                type="button"
                                onClick={() => stepItemQty(lineKey, 1)}
                                disabled={item.qty >= maxInUnit}
                                aria-label={isAr ? 'زيادة الكمية' : 'Increase quantity'}
                                className="h-8 w-8 rounded-md border border-[var(--border-hairline)] bg-[var(--surface)] hover:bg-[var(--surface-subtle)] disabled:opacity-40 flex items-center justify-center cursor-pointer"
                              >
                                <Plus className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-end font-mono tabular-nums font-bold text-[var(--text-primary)] whitespace-nowrap" dir="ltr">
                            {formatMoneyMinor(unitPrice * item.qty)}
                          </td>
                          <td className="py-2.5 px-3 text-end whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                            {isConfirmingRemove ? (
                              <div className="inline-flex items-center gap-1 text-xs">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setCart((prev) =>
                                      prev.filter((i) => (i.lineKey ?? getCartLineKey(i.productId, i.unitId)) !== lineKey),
                                    );
                                    if (selectedCartProductId === lineKey) setSelectedCartProductId(null);
                                    setConfirmRemoveId(null);
                                    setError(null);
                                  }}
                                  className="h-7 px-2 rounded bg-[#DC2626] text-white font-semibold cursor-pointer"
                                >
                                  {isAr ? 'حذف' : 'Remove'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmRemoveId(null)}
                                  className="h-7 px-1.5 rounded border border-[var(--border-hairline)] text-[var(--text-secondary)] cursor-pointer"
                                >
                                  {isAr ? 'لا' : 'No'}
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmRemoveId(lineKey)}
                                aria-label={isAr ? 'إزالة الدواء من السلة' : 'Remove medicine from cart'}
                                className="h-8 w-8 rounded-md text-[var(--text-muted)] hover:text-[#DC2626] hover:bg-[#DC2626]/10 inline-flex items-center justify-center cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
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
        </div>

        {/* AREA C: Payment & Checkout Summary (Sticky so checkout button is always reachable) */}
        <section className="lg:col-span-5 xl:col-span-4 lg:sticky lg:top-4 surface-panel rounded-lg p-5 space-y-4">
          {/* Compact Customer Selection (Optional for cash sales) */}
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <User className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
              <select
                value={customerId}
                onChange={(e) => setCustomerId(e.target.value)}
                aria-label={isAr ? 'اختيار العميل (اختياري)' : 'Select customer (optional)'}
                className="flex-1 h-9 px-2.5 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-xs text-[var(--text-primary)]"
              >
                <option value="">{isAr ? 'عميل نقدي عابر (اختياري)' : 'Walk-in customer (optional)'}</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.fullName}
                  </option>
                ))}
              </select>
            </div>
            {selectedCustomer && (
              <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-[var(--surface-subtle)] text-xs text-[var(--text-secondary)]">
                <span className="font-mono" dir="ltr">
                  {selectedCustomer.phone || (isAr ? 'بدون هاتف' : 'No phone')}
                </span>
                {selectedCustomer.balanceMinor > 0 && (
                  <span className="font-mono tabular-nums font-semibold text-[#D97706]" dir="ltr">
                    {isAr ? 'رصيد:' : 'Bal:'} {formatMoneyMinor(selectedCustomer.balanceMinor)}
                  </span>
                )}
              </div>
            )}

            {/* Compact Medical Contract Selector — contract fields stay hidden until an institution is picked */}
            {canInvoiceContract && activeInstitutions.length > 0 && (
              <select
                value={invoiceType === 'medical_contract' ? selectedInstId : ''}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setError(null);
                  if (!nextId) {
                    setInvoiceType('cash');
                    setSelectedInstId('');
                    setRelationship('');
                    setOverrideEnabled(false);
                  } else {
                    setInvoiceType('medical_contract');
                    setSelectedInstId(nextId);
                    setRelationship('');
                  }
                }}
                aria-label={isAr ? 'التعاقد الطبي (اختياري)' : 'Medical contract (optional)'}
                className="w-full h-9 px-2.5 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-xs text-[var(--text-primary)]"
              >
                <option value="">{isAr ? 'بيع عادي (بدون تعاقد طبي)' : 'Standard sale (no medical contract)'}</option>
                {activeInstitutions.map((inst) => (
                  <option key={inst.id} value={inst.id}>
                    {isAr ? `تعاقد طبي: ${inst.nameAr}` : `Contract: ${inst.nameEn}`}
                  </option>
                ))}
              </select>
            )}

            {/* Required Contract Fields — rendered ONLY after a contract is selected */}
            {invoiceType === 'medical_contract' && selectedInst && (
              <div className="rounded-md border border-[var(--accent)]/35 bg-[var(--accent-soft)]/40 p-3 space-y-2.5 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    value={beneficiaryCode}
                    onChange={(e) => setBeneficiaryCode(e.target.value)}
                    placeholder={
                      isAr
                        ? `رقم المستفيد${selectedInst.requiresBeneficiaryCode ? ' *' : ''}`
                        : `Beneficiary Code${selectedInst.requiresBeneficiaryCode ? ' *' : ''}`
                    }
                    className="w-full h-8 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface)] font-mono"
                    dir="ltr"
                  />
                  <input
                    value={beneficiaryName}
                    onChange={(e) => setBeneficiaryName(e.target.value)}
                    placeholder={
                      isAr
                        ? `اسم المستفيد${selectedInst.requiresBeneficiaryName ? ' *' : ''}`
                        : `Beneficiary Name${selectedInst.requiresBeneficiaryName ? ' *' : ''}`
                    }
                    className="w-full h-8 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface)]"
                  />
                </div>

                {selectedInst.requiresRelationship && (
                  <select
                    value={relationship}
                    onChange={(e) => setRelationship(e.target.value as 'same_person' | 'first_degree_relative' | '')}
                    className="w-full h-8 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface)]"
                  >
                    <option value="">{isAr ? 'اختر صلة القرابة *' : 'Select relationship *'}</option>
                    <option value="same_person">{isAr ? 'نفس الشخص (الموظف)' : 'Same Person (Employee)'}</option>
                    <option value="first_degree_relative">{isAr ? 'قريب درجة أولى' : 'First-Degree Relative'}</option>
                  </select>
                )}

                {!selectedInst.requiresRelationship && selectedInst.requiresBeneficiaryType && (
                  <select
                    value={beneficiaryType}
                    onChange={(e) => setBeneficiaryType(e.target.value as BeneficiaryType)}
                    className="w-full h-8 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface)]"
                  >
                    <option value="employee">{isAr ? 'موظف' : 'Employee'}</option>
                    <option value="relative_first_degree">{isAr ? 'قريب درجة أولى' : 'First-Degree Relative'}</option>
                  </select>
                )}

                {canOverrideContract && (
                  <div className="pt-1 border-t border-[var(--border-hairline)] space-y-1.5">
                    <label className="flex items-center gap-2 cursor-pointer text-[11px] font-semibold text-[#D97706]">
                      <input
                        type="checkbox"
                        checked={overrideEnabled}
                        onChange={(e) => setOverrideEnabled(e.target.checked)}
                      />
                      <span>{isAr ? 'تجاوز يدوي لنسبة التحمل' : 'Authorized Override'}</span>
                    </label>
                    {overrideEnabled && (
                      <div className="grid grid-cols-3 gap-1.5">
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
                          placeholder={isAr ? 'سبب التجاوز *' : 'Reason *'}
                          className="col-span-2 h-8 px-2 rounded border border-[var(--border-hairline)] bg-[var(--surface)]"
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Payment Method Selector */}
          <div className="space-y-2 pt-2 border-t border-[var(--border-hairline)]">
            <div className="grid grid-cols-4 gap-1 p-1 rounded-md bg-[var(--surface-subtle)] border border-[var(--border-hairline)] text-xs">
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
                  className={`h-8 rounded font-medium cursor-pointer transition-colors ${
                    !mixedMode && paymentMethod === m
                      ? 'bg-[var(--surface)] text-[var(--accent)] font-bold shadow-xs'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {getPaymentMethodLabel(m, language)}
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  if (!mixedMode && splitRows.length === 0) {
                    const half = Math.floor(patientDueMinor / 2);
                    const rest = patientDueMinor - half;
                    setSplitRows([
                      { id: 'sp-1', method: 'cash', bankId: '', amount: half > 0 ? (half / 100).toFixed(2) : '', ref: '' },
                      { id: 'sp-2', method: 'bank', bankId: activeBanks[0]?.id ?? '', amount: rest > 0 ? (rest / 100).toFixed(2) : '', ref: '' },
                    ]);
                  }
                  setMixedMode(true);
                }}
                className={`h-8 rounded font-medium cursor-pointer transition-colors ${
                  mixedMode
                    ? 'bg-[var(--surface)] text-[var(--accent)] font-bold shadow-xs'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {getPaymentMethodLabel('mixed', language)}
              </button>
            </div>

            {!mixedMode && paymentMethod === 'bank' && (
              <div className="text-xs">
                {activeBanks.length === 0 ? (
                  <div className="text-[11px] font-medium text-[#DC2626] p-2 rounded bg-[#DC2626]/5 border border-[#DC2626]/25">
                    {isAr
                      ? 'لا توجد حسابات بنكية أو تطبيقات دفع نشطة.'
                      : 'No active bank accounts or payment apps found.'}
                  </div>
                ) : (
                  <select
                    required
                    value={selectedBankId}
                    onChange={(e) => setSelectedBankId(e.target.value)}
                    aria-label={isAr ? 'اختر البنك أو تطبيق الدفع' : 'Select bank or payment app'}
                    className="w-full h-9 px-2.5 rounded-md border border-[var(--border-hairline)] bg-[var(--surface)]"
                  >
                    <option value="">{isAr ? 'اختر البنك / بنكك / أوكاش *' : 'Select Bank / Bankak / O-Cash *'}</option>
                    {activeBanks.map((b) => (
                      <option key={b.id} value={b.id}>
                        {formatBankAppLabel(b, null, language)} ({b.currency})
                      </option>
                    ))}
                  </select>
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
                                  ? { ...item, method: nextMethod, bankId: nextMethod === 'bank' ? item.bankId || activeBanks[0]?.id || '' : '' }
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
                                {formatBankAppLabel(b, null, language)}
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
                            placeholder={isAr ? 'المرجع (اختياري)' : 'Ref (optional)'}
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
                      {isAr ? 'إضافة دفعة' : 'Add payment'}
                    </button>
                    <span
                      className={`font-mono text-[11px] font-semibold ${diffMinor === 0 ? 'text-[#16A34A]' : 'text-[#DC2626]'}`}
                      dir="ltr"
                    >
                      {diffMinor === 0 ? (isAr ? 'متطابق ✓' : 'Balanced ✓') : `${formatMoneyMinor(diffMinor)}`}
                    </span>
                  </div>
                </div>
              );
            })()}
          </div>

          {/* Payment Summary (Subtotal, Discount only if applicable, Final Total, Amount Paid, Remaining) */}
          <div className="space-y-2 pt-3 border-t border-[var(--border-hairline)]">
            <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
              <span>{isAr ? 'المجموع الفرعي' : 'Subtotal'}</span>
              <span className="font-mono tabular-nums" dir="ltr">
                {formatMoneyMinor(summary.subtotalMinor)}
              </span>
            </div>

            {summary.discountMinor > 0 && (
              <div className="flex items-center justify-between text-xs text-[#16A34A] dark:text-[#4ADE80] font-medium">
                <span>{isAr ? 'الخصم' : 'Discount'}</span>
                <span className="font-mono tabular-nums" dir="ltr">
                  -{formatMoneyMinor(summary.discountMinor)}
                </span>
              </div>
            )}

            {invoiceType === 'medical_contract' && contractPreview?.ok && (
              <div className="rounded-md bg-[var(--surface-subtle)] px-3 py-2 space-y-1 text-xs">
                <div className="flex justify-between text-[var(--text-secondary)]">
                  <span>
                    {isAr ? 'حصة المريض' : 'Patient Share'} ({formatBpsPercent(contractPreview.breakdown.appliedPatientRateBps)})
                  </span>
                  <span className="font-mono tabular-nums" dir="ltr">
                    {formatMoneyMinor(contractPreview.breakdown.contractualPatientMinor)}
                  </span>
                </div>
                {contractPreview.breakdown.excessAmountMinor > 0 && (
                  <div className="flex justify-between text-[#D97706] font-medium">
                    <span>{isAr ? 'فائض فوق السقف' : 'Above ceiling'}</span>
                    <span className="font-mono tabular-nums" dir="ltr">
                      {formatMoneyMinor(contractPreview.breakdown.excessAmountMinor)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between font-semibold text-[var(--accent)]">
                  <span>{isAr ? 'حصة المؤسسة' : 'Institution Share'}</span>
                  <span className="font-mono tabular-nums" dir="ltr">
                    {formatMoneyMinor(contractPreview.breakdown.institutionContributionMinor)}
                  </span>
                </div>
              </div>
            )}

            <div className="flex items-baseline justify-between pt-2 border-t border-[var(--border-hairline)]">
              <span className="text-sm font-bold text-[var(--text-primary)]">
                {invoiceType === 'medical_contract'
                  ? isAr ? 'المطلوب من المريض' : 'Patient Due'
                  : isAr ? 'الإجمالي النهائي' : 'Final Total'}
              </span>
              <span className="text-2xl font-bold font-mono tabular-nums text-[var(--accent)]" dir="ltr">
                {formatMoneyMinor(summary.finalTotalMinor)}
                <span className="text-xs font-semibold ms-1 text-[var(--text-muted)]">SDG</span>
              </span>
            </div>

            {!mixedMode && paymentMethod === 'cash' && patientDueMinor > 0 && (
              <div className="space-y-1.5 pt-1">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <label htmlFor="pos-amount-paid" className="text-[var(--text-secondary)] font-medium">
                    {isAr ? 'المبلغ المدفوع' : 'Amount Paid'}
                  </label>
                  <input
                    id="pos-amount-paid"
                    type="number"
                    step="0.01"
                    min="0"
                    value={tenderedCash}
                    onChange={(e) => setTenderedCash(e.target.value)}
                    placeholder={(patientDueMinor / 100).toFixed(2)}
                    className="h-9 w-32 px-2.5 rounded-md border border-[var(--border-hairline)] bg-[var(--surface)] font-mono text-sm font-semibold text-end"
                    dir="ltr"
                  />
                </div>
                {quickCashSteps.length > 1 && (
                  <div className="flex flex-wrap gap-1 justify-end">
                    {quickCashSteps.map((qMinor) => (
                      <button
                        key={qMinor}
                        type="button"
                        onClick={() => setTenderedCash((qMinor / 100).toFixed(2))}
                        className="h-6 px-2 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] hover:border-[var(--accent)] font-mono text-[11px] cursor-pointer"
                        dir="ltr"
                      >
                        {(qMinor / 100).toLocaleString('en-US')}
                      </button>
                    ))}
                  </div>
                )}
                {summary.amountPaidMinor !== null && (summary.changeDueMinor > 0 || summary.remainingDueMinor > 0) && (
                  <div className="flex items-center justify-between text-xs font-bold pt-1">
                    <span>
                      {summary.remainingDueMinor > 0
                        ? isAr ? 'المبلغ المتبقي' : 'Remaining Amount'
                        : isAr ? 'الباقي للعميل' : 'Change Due'}
                    </span>
                    <span
                      className={`font-mono tabular-nums ${
                        summary.remainingDueMinor > 0 ? 'text-[#DC2626]' : 'text-[#16A34A] dark:text-[#4ADE80]'
                      }`}
                      dir="ltr"
                    >
                      {formatMoneyMinor(
                        summary.remainingDueMinor > 0 ? summary.remainingDueMinor : summary.changeDueMinor,
                      )}
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Rx Warning — only when cart actually contains Rx medicines */}
          {hasRxInCart && (
            <div className="flex items-center gap-2 text-xs font-medium text-[#D97706] dark:text-[#F59E0B]">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>
                {isAr
                  ? 'تحتوي السلة على دواء بوصفة طبية (Rx).'
                  : 'Contains prescription-only (Rx) medicine.'}
              </span>
            </div>
          )}

          {error && (
            <div className="rounded-md bg-[#DC2626]/10 border border-[#DC2626]/30 px-3 py-2 text-xs font-medium text-[#DC2626] dark:text-[#F87171]">
              {error}
            </div>
          )}

          {/* Primary Checkout Action */}
          <button
            type="button"
            disabled={cart.length === 0 || isSubmitting}
            onClick={() => void handleCheckout()}
            className="w-full h-12 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-40 text-white dark:text-[#0B1117] text-base font-bold flex items-center justify-center gap-2 cursor-pointer transition-colors"
          >
            <span>
              {isSubmitting
                ? isAr ? 'جارٍ حفظ البيع...' : 'Completing Sale...'
                : isAr ? 'إتمام البيع' : 'Complete Sale'}
            </span>
            <span className="text-[11px] font-mono opacity-75 font-normal">F9</span>
          </button>

          {/* Collapsible "المزيد من الخيارات" (Secondary options hidden by default) */}
          <div className="pt-1 border-t border-[var(--border-hairline)]">
            <button
              type="button"
              onClick={() => setShowMoreOptions((v) => !v)}
              aria-expanded={showMoreOptions}
              className="w-full py-1.5 flex items-center justify-between text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <span className="inline-flex items-center gap-1.5">
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>{isAr ? 'المزيد من الخيارات' : 'More Options'}</span>
                {moreOptionsBadgeCount > 0 && (
                  <span className="font-mono text-[11px] text-[var(--accent)]">
                    ({moreOptionsBadgeCount})
                  </span>
                )}
              </span>
              {showMoreOptions ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>

            {showMoreOptions && (
              <div className="mt-2.5 space-y-3 text-xs pt-2 border-t border-[var(--border-hairline)]">
                <label className="block space-y-1">
                  <span className="text-[var(--text-secondary)] font-medium">
                    {isAr ? 'خصم الفاتورة (SDG)' : 'Invoice Discount (SDG)'}
                  </span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={discountInput}
                    onChange={(e) => setDiscountInput(e.target.value)}
                    placeholder="0.00"
                    className="w-full h-8 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface)] font-mono text-end"
                    dir="ltr"
                  />
                </label>

                {!mixedMode && paymentMethod === 'bank' && (
                  <label className="block space-y-1">
                    <span className="text-[var(--text-secondary)] font-medium">
                      {isAr ? 'رقم المرجع / الإشعار البنكي' : 'Bank Reference No.'}
                    </span>
                    <input
                      value={bankReferenceNo}
                      onChange={(e) => setBankReferenceNo(e.target.value)}
                      placeholder="TRX-123456"
                      className="w-full h-8 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface)] font-mono"
                      dir="ltr"
                    />
                  </label>
                )}

                <label className="block space-y-1">
                  <span className="text-[var(--text-secondary)] font-medium">
                    {isAr ? 'ملاحظات الفاتورة' : 'Invoice Notes'}
                  </span>
                  <input
                    value={invoiceNotes}
                    onChange={(e) => setInvoiceNotes(e.target.value)}
                    placeholder={isAr ? 'ملاحظة اختيارية للعميل...' : 'Optional invoice note...'}
                    className="w-full h-8 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface)]"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-[var(--text-secondary)] font-medium">
                    {isAr ? 'ملاحظة داخلية' : 'Internal Note'}
                  </span>
                  <input
                    value={internalNote}
                    onChange={(e) => setInternalNote(e.target.value)}
                    placeholder={isAr ? 'للموظفين فقط...' : 'Staff only...'}
                    className="w-full h-8 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface)]"
                  />
                </label>

                <label className="flex items-center justify-between gap-2 pt-1 cursor-pointer">
                  <span className="text-[var(--text-secondary)] inline-flex items-center gap-1.5">
                    <Barcode className="w-3.5 h-3.5" />
                    <span>{isAr ? 'قارئ الباركود (USB HID)' : 'Barcode Scanner (USB HID)'}</span>
                  </span>
                  <input
                    type="checkbox"
                    checked={scannerEnabled}
                    onChange={(e) => {
                      setScannerEnabled(e.target.checked);
                      scannerDetectorRef.current.reset();
                    }}
                  />
                </label>

                <div className="text-[11px] text-[var(--text-muted)] pt-1 border-t border-[var(--border-hairline)] flex flex-wrap gap-x-3 gap-y-1">
                  <span>F2: {isAr ? 'بحث' : 'Search'}</span>
                  <span>↑↓ + Enter: {isAr ? 'إضافة' : 'Add'}</span>
                  <span>F9: {isAr ? 'إتمام البيع' : 'Checkout'}</span>
                  <span>Esc: {isAr ? 'إلغاء' : 'Cancel'}</span>
                </div>
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Collapsible Recent Sales / Issued Receipts (hidden by default so main POS stays minimal) */}
      {showRecentSales && orgSales.length > 0 && (() => {
        const rq = receiptQuery.trim().toLowerCase();
        const visibleSales = rq
          ? orgSales.filter((s) => {
              const paySummary = formatInvoicePaymentSummary(s, state.banks, language).toLowerCase();
              return (
                s.receiptNo.toLowerCase().includes(rq) ||
                s.customerName.toLowerCase().includes(rq) ||
                s.paymentMethod.includes(rq) ||
                paySummary.includes(rq)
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
                  className="h-8 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface)] w-48"
                />
                <button
                  type="button"
                  onClick={() =>
                    generateCsvDownload(
                      'sales_receipts.csv',
                      ['Receipt No', 'Date', 'Customer', 'Payment', 'Total SDG', 'Cashier'],
                      visibleSales.map((inv) => [
                        inv.receiptNo,
                        inv.createdAt,
                        inv.customerName,
                        formatInvoicePaymentSummary(inv, state.banks, language),
                        (inv.totalMinor / 100).toFixed(2),
                        inv.createdBy,
                      ]),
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
                    <th className="py-2.5 px-4 text-end font-medium">{isAr ? 'الإجراء' : 'Action'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-hairline)]">
                  {visibleSales.slice(0, 15).map((inv) => (
                    <tr key={inv.id} className="hover:bg-[var(--surface-subtle)]">
                      <td className="py-2.5 px-4 font-mono font-semibold" dir="ltr">
                        {inv.receiptNo}
                      </td>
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

      {/* Post-Sale Dialog: exactly two clear actions — "متابعة" and "إصدار فاتورة" */}
      {pendingPostSale && (
        <div
          className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="post-sale-title"
        >
          <div className="surface-panel rounded-xl max-w-sm w-full overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[var(--border-hairline)] bg-[#16A34A]/10 flex items-center justify-between gap-2">
              <div id="post-sale-title" className="text-sm font-bold flex items-center gap-2 text-[#15803D] dark:text-[#4ADE80]">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{isAr ? 'تم إتمام البيع بنجاح' : 'Sale Completed'}</span>
              </div>
              <span className="font-mono text-xs text-[var(--text-muted)]" dir="ltr">
                {pendingPostSale.receiptNo}
              </span>
            </div>
            <div className="p-5 space-y-4 text-xs">
              <div className="flex items-center justify-between py-2.5 px-3 rounded-lg bg-[var(--surface-subtle)] border border-[var(--border-hairline)]">
                <span className="text-[var(--text-secondary)]">
                  {isAr ? 'الإجمالي النهائي' : 'Final Total'}
                </span>
                <span className="font-mono font-bold text-lg tabular-nums text-[var(--accent)]" dir="ltr">
                  {formatMoneyMinor(pendingPostSale.totalMinor)} SDG
                </span>
              </div>
              <div className="flex items-center justify-between text-xs text-[var(--text-muted)] px-1">
                <span>{isAr ? 'طريقة الدفع:' : 'Payment:'}</span>
                <span className="font-semibold text-[var(--text-primary)]">
                  {formatInvoicePaymentSummary(pendingPostSale, state.banks, language)}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  autoFocus
                  onClick={handleContinueAfterSale}
                  className="h-11 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] hover:bg-[var(--surface-subtle)] text-sm font-bold cursor-pointer"
                >
                  {isAr ? 'متابعة' : 'Continue'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const inv = pendingPostSale;
                    setPendingPostSale(null);
                    setLastReceipt(inv);
                  }}
                  className="h-11 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white dark:text-[#0B1117] text-sm font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <FileText className="w-4 h-4" />
                  {isAr ? 'إصدار فاتورة' : 'Issue Invoice'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Optional Invoice Preview & Print Modal (opened only when requested) */}
      {lastReceipt && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="surface-panel rounded-lg max-w-md w-full max-h-[92vh] flex flex-col overflow-hidden">
            <div className="px-5 py-3 border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] flex items-center justify-between gap-2">
              <div className="text-sm font-bold flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#16A34A]" />
                <span>
                  {lastReceiptIsReprint
                    ? isAr ? 'إعادة طباعة الفاتورة' : 'Reprint Invoice'
                    : isAr ? 'معاينة الفاتورة' : 'Invoice Preview'}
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
                    {isAr ? 'إغلاق' : 'Close'}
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
