import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Barcode,
  CheckCircle2,
  Link2,
  Pencil,
  Plus,
  Printer,
  Search,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { formatMoneyMinor } from '../../bridge/desktopBridge';
import { PharmacyBranding } from '../../store/brandingStore';
import { lookupProductByBarcode, normalizeBarcode, ScannerKeystrokeDetector, playScannerBeep } from '../../store/barcodeLookup';
import {
  addProductValidated,
  addSupplier,
  isValidIsoCalendarDate,
  localTodayIso,
  postPurchaseBatchEntry,
  registerAltBarcodeForProduct,
  resolveCashVaultDisplayName,
} from '../../store/erpStore';
import { loadHardwareSettings } from '../../store/hardwareStore';
import { getActiveOrgBanks } from '../../store/paymentsHelper';
import { ErpState, Language, Organization, PermissionId, Product, PurchaseInvoice } from '../../types/erp';
import {
  findProductUnit,
  getAvailableUnitsForProduct,
  getNormalizedProductUnits,
  getUnitDisplayName,
  hasMultiLevelPackaging,
  resolveProductDefaultUnit,
} from '../../store/packagingUnitsHelper';
import { PrintDocumentFooter, PrintDocumentHeader } from './PrintDocumentFrame';

interface DraftStockLine {
  id: string;
  productId: string;
  productNameAr: string;
  productNameEn: string;
  barcode: string;
  activeIngredient: string;
  dosageStrength: string;
  dosageForm: string;
  packageSize: string;
  lotNumber: string;
  expiryDate: string;
  qty: number;
  unitId?: string;
  unitName?: string;
  conversionFactor?: number;
  baseQty?: number;
  unitCostMinor: number;
  sellingPriceMinor: number;
  discountMinor: number;
}

interface NewStockEntryViewProps {
  state: ErpState;
  language: Language;
  orgId: string;
  branchId: string;
  actor: string;
  org?: Organization;
  branding?: PharmacyBranding;
  permissions?: Set<PermissionId>;
  isSystemAdmin?: boolean;
  onUpdateState: (next: ErpState) => void;
}

const makeLineId = () => `sline-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

export function NewStockEntryView({
  state,
  language,
  orgId,
  branchId,
  actor,
  org,
  branding,
  permissions,
  isSystemAdmin = false,
  onUpdateState,
}: NewStockEntryViewProps) {
  const isAr = language === 'ar';
  const canAddSupplier = isSystemAdmin || !permissions || permissions.has('suppliers.create');
  const canAddProduct = isSystemAdmin || !permissions || permissions.has('products.add');

  const activeSuppliers = useMemo(
    () => state.suppliers.filter((s) => s.orgId === orgId && s.isActive !== false),
    [state.suppliers, orgId],
  );
  const products = useMemo(() => state.products.filter((p) => p.orgId === orgId), [state.products, orgId]);
  const activeBanks = useMemo(() => getActiveOrgBanks(state.banks, orgId), [state.banks, orgId]);
  const activeVaults = useMemo(
    () => state.cashboxes.filter((c) => c.orgId === orgId && c.isActive !== false),
    [state.cashboxes, orgId],
  );
  const hwConfig = useMemo(() => loadHardwareSettings(), []);

  // Section A: Supplier
  const [supplierSearch, setSupplierSearch] = useState('');
  const [supplierId, setSupplierId] = useState(activeSuppliers[0]?.id ?? '');
  const [showQuickSupplier, setShowQuickSupplier] = useState(false);
  const [qsName, setQsName] = useState('');
  const [qsPhone, setQsPhone] = useState('');
  const [qsContact, setQsContact] = useState('');
  const [qsCreditDays, setQsCreditDays] = useState('30');
  const [qsError, setQsError] = useState<string | null>(null);

  // Section B: Invoice metadata
  const [supplierInvoiceNo, setSupplierInvoiceNo] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(localTodayIso());
  const [referenceNo, setReferenceNo] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'bank' | 'credit'>('credit');
  const [selectedBankId, setSelectedBankId] = useState(activeBanks[0]?.id ?? '');
  const [selectedVaultId, setSelectedVaultId] = useState(activeVaults[0]?.id ?? '');
  const [paidInput, setPaidInput] = useState('');
  const [additionalCostsInput, setAdditionalCostsInput] = useState('');
  const [notes, setNotes] = useState('');

  // Section C: Barcode & medicine entry
  const [scanMode, setScanMode] = useState(false);
  const [barcodeInput, setBarcodeInput] = useState('');
  const [medicineSearch, setMedicineSearch] = useState('');
  const [selectedProductId, setSelectedProductId] = useState('');
  const [editingLineId, setEditingLineId] = useState<string | null>(null);
  const [lineLot, setLineLot] = useState('');
  const [lineExpiry, setLineExpiry] = useState('');
  const [lineQty, setLineQty] = useState('1');
  const [lineUnitId, setLineUnitId] = useState('');
  const [lineCost, setLineCost] = useState('');
  const [lineSell, setLineSell] = useState('');
  const [lineDiscount, setLineDiscount] = useState('0');
  const [lineError, setLineError] = useState<string | null>(null);
  const [scanBanner, setScanBanner] = useState<{ kind: 'ok' | 'warn'; text: string } | null>(null);
  const barcodeInputRef = useRef<HTMLInputElement>(null);
  const detectorRef = useRef<ScannerKeystrokeDetector | null>(null);
  if (!detectorRef.current) detectorRef.current = new ScannerKeystrokeDetector();

  // Unknown barcode dialog
  const [unknownBarcode, setUnknownBarcode] = useState<string | null>(null);
  const [unknownAction, setUnknownAction] = useState<'choose' | 'create' | 'link'>('choose');
  const [linkSearch, setLinkSearch] = useState('');
  const [newMedAr, setNewMedAr] = useState('');
  const [newMedEn, setNewMedEn] = useState('');
  const [newMedGeneric, setNewMedGeneric] = useState('');
  const [newMedStrength, setNewMedStrength] = useState('');
  const [newMedForm, setNewMedForm] = useState('');
  const [newMedPack, setNewMedPack] = useState('');
  const [newMedCategory, setNewMedCategory] = useState('General');
  const [newMedSell, setNewMedSell] = useState('');
  const [newMedCost, setNewMedCost] = useState('');
  const [newMedRx, setNewMedRx] = useState(false);
  const [newMedError, setNewMedError] = useState<string | null>(null);

  // Draft lines & submission
  const [lines, setLines] = useState<DraftStockLine[]>([]);
  const [showReview, setShowReview] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitKey, setSubmitKey] = useState(() => `se-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<{
    invoiceNo: string;
    invoices: PurchaseInvoice[];
    totalMinor: number;
    paidMinor: number;
    remainingMinor: number;
    supplierName: string;
    totalQty: number;
    purchaseDate: string;
    supplierInvoiceNo: string;
  } | null>(null);

  useEffect(() => {
    if (!supplierId && activeSuppliers[0]) setSupplierId(activeSuppliers[0].id);
  }, [activeSuppliers, supplierId]);

  const selectedSupplier = activeSuppliers.find((s) => s.id === supplierId);
  const selectedProduct = products.find((p) => p.id === selectedProductId);

  const filteredSuppliers = useMemo(() => {
    const q = supplierSearch.trim().toLowerCase();
    if (!q) return activeSuppliers;
    return activeSuppliers.filter(
      (s) => s.name.toLowerCase().includes(q) || s.phone.toLowerCase().includes(q),
    );
  }, [activeSuppliers, supplierSearch]);

  const filteredProducts = useMemo(() => {
    const q = medicineSearch.trim().toLowerCase();
    if (!q) return products.slice(0, 30);
    return products
      .filter(
        (p) =>
          p.tradeNameAr.toLowerCase().includes(q) ||
          p.tradeNameEn.toLowerCase().includes(q) ||
          p.genericName.toLowerCase().includes(q) ||
          p.barcode.toLowerCase().includes(q) ||
          (p.altBarcodes ?? []).some((b) => b.toLowerCase().includes(q)),
      )
      .slice(0, 30);
  }, [products, medicineSearch]);

  const populateFromProduct = (p: Product, scannedHint?: string, matchedUnitId?: string) => {
    setSelectedProductId(p.id);
    const preferredUnit = matchedUnitId
      ? findProductUnit(p, matchedUnitId) ?? resolveProductDefaultUnit(p, 'purchase')
      : resolveProductDefaultUnit(p, 'purchase');
    setLineUnitId(preferredUnit.id);
    setLineCost((preferredUnit.purchasePriceMinor / 100).toFixed(2));
    setLineSell((preferredUnit.salePriceMinor / 100).toFixed(2));
    setLineDiscount('0');
    setLineQty('1');
    setLineError(null);
    if (!editingLineId) {
      setLineLot('');
      setLineExpiry('');
    }
    const unitLabel = hasMultiLevelPackaging(p) ? ` · ${getUnitDisplayName(preferredUnit, language)}` : '';
    setScanBanner({
      kind: 'ok',
      text: isAr
        ? `تم جلب الدواء: ${p.tradeNameAr}${unitLabel}${scannedHint ? ` (${scannedHint})` : ''} — أدخل الكمية والتشغيلة وتاريخ الصلاحية.`
        : `Loaded medicine: ${p.tradeNameEn}${unitLabel}${scannedHint ? ` (${scannedHint})` : ''} — enter qty, batch number, and expiry date.`,
    });
  };

  const handleBarcodeSubmit = (raw: string) => {
    const normalized = normalizeBarcode(raw);
    if (!normalized) {
      setScanBanner({
        kind: 'warn',
        text: isAr ? 'يرجى مسح أو إدخال باركود صالح.' : 'Please scan or enter a valid barcode.',
      });
      return;
    }
    const result = lookupProductByBarcode(products, normalized);
    setBarcodeInput('');
    if (result.status === 'found' && result.product) {
      playScannerBeep('ok', hwConfig.scanner.soundEnabled);
      populateFromProduct(result.product, normalized, result.matchedUnit?.id);
    } else if (result.status === 'duplicate' && result.product) {
      playScannerBeep('ok', hwConfig.scanner.soundEnabled);
      populateFromProduct(result.product, `${normalized} · match`, result.matchedUnit?.id);
    } else {
      playScannerBeep('error', hwConfig.scanner.soundEnabled);
      setUnknownBarcode(normalized);
      setUnknownAction('choose');
      setLinkSearch('');
      setNewMedAr('');
      setNewMedEn('');
      setNewMedGeneric('');
      setNewMedStrength('');
      setNewMedForm('');
      setNewMedPack('');
      setNewMedSell('');
      setNewMedCost('');
      setNewMedError(null);
      setScanBanner({
        kind: 'warn',
        text: isAr ? 'الدواء غير مسجل في النظام.' : 'Medicine is not registered in the system.',
      });
    }
  };

  // Global HID Keyboard Wedge listener when Scan Mode is active (ignores inputs when typing slowly).
  useEffect(() => {
    if (!scanMode || unknownBarcode || showQuickSupplier || showReview) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && target !== barcodeInputRef.current && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) {
        return;
      }
      const outcome = detectorRef.current!.feedKey(e.key, performance.now(), hwConfig.scanner);
      if (outcome.kind === 'scan') {
        e.preventDefault();
        handleBarcodeSubmit(outcome.barcode);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const handleAddOrUpdateLine = () => {
    setLineError(null);
    if (!selectedProduct) {
      setLineError(isAr ? 'يرجى اختيار الدواء أو مسح الباركود أولاً.' : 'Select a medicine or scan a barcode first.');
      return;
    }
    const qty = Math.round(Number(lineQty));
    if (!Number.isFinite(qty) || qty <= 0) {
      setLineError(isAr ? 'يرجى إدخال كمية صحيحة أكبر من صفر.' : 'Enter a valid quantity greater than zero.');
      return;
    }
    const costMinor = Math.round(Number(lineCost) * 100);
    if (!Number.isFinite(costMinor) || costMinor <= 0) {
      setLineError(isAr ? 'يرجى إدخال سعر شراء صالح أكبر من صفر.' : 'Enter a valid purchase price greater than zero.');
      return;
    }
    const sellMinor = lineSell.trim() ? Math.round(Number(lineSell) * 100) : selectedProduct.salePriceMinor;
    const discountMinor = Math.max(0, Math.round((Number(lineDiscount) || 0) * 100));
    if (discountMinor > qty * costMinor) {
      setLineError(isAr ? 'الخصم لا يمكن أن يتجاوز إجمالي قيمة الدواء.' : 'Discount cannot exceed line subtotal.');
      return;
    }
    if (!isValidIsoCalendarDate(lineExpiry)) {
      setLineError(isAr ? 'يرجى إدخال تاريخ صلاحية صحيح (YYYY-MM-DD).' : 'Enter a valid expiry date (YYYY-MM-DD).');
      return;
    }
    const lotNumber = lineLot.trim();
    if (!lotNumber) {
      setLineError(isAr ? 'يرجى إدخال رقم التشغيلة (Batch Number).' : 'Enter the batch number.');
      return;
    }

    const selectedUnit = hasMultiLevelPackaging(selectedProduct)
      ? findProductUnit(selectedProduct, lineUnitId) ?? resolveProductDefaultUnit(selectedProduct, 'purchase')
      : resolveProductDefaultUnit(selectedProduct, 'purchase');
    const factor = Math.max(1, selectedUnit.multiplier);
    const hasPkg = hasMultiLevelPackaging(selectedProduct);
    const unitName = hasPkg ? getUnitDisplayName(selectedUnit, language) : undefined;
    const baseQty = qty * factor;

    const entry: DraftStockLine = {
      id: editingLineId ?? makeLineId(),
      productId: selectedProduct.id,
      productNameAr: selectedProduct.tradeNameAr,
      productNameEn: selectedProduct.tradeNameEn,
      barcode: selectedProduct.barcode,
      activeIngredient: selectedProduct.genericName,
      dosageStrength: selectedProduct.dosageStrength ?? '',
      dosageForm: selectedProduct.dosageForm ?? '',
      packageSize: selectedProduct.packageSize ?? '',
      lotNumber,
      expiryDate: lineExpiry,
      qty,
      unitId: hasPkg ? selectedUnit.id : undefined,
      unitName,
      conversionFactor: factor,
      baseQty,
      unitCostMinor: costMinor,
      sellingPriceMinor: sellMinor > 0 ? sellMinor : selectedUnit.salePriceMinor,
      discountMinor,
    };

    if (editingLineId) {
      setLines((prev) => prev.map((l) => (l.id === editingLineId ? entry : l)));
      setEditingLineId(null);
    } else {
      // Only merge if SAME medicine + SAME batch number + SAME expiry date + SAME purchase unit; otherwise keep separate!
      const matchIdx = lines.findIndex(
        (l) =>
          l.productId === entry.productId &&
          l.lotNumber.trim().toLowerCase() === entry.lotNumber.trim().toLowerCase() &&
          l.expiryDate === entry.expiryDate &&
          (l.unitId ?? 'base') === (entry.unitId ?? 'base'),
      );
      if (matchIdx >= 0) {
        setLines((prev) =>
          prev.map((l, idx) =>
            idx === matchIdx
              ? {
                  ...l,
                  qty: l.qty + entry.qty,
                  baseQty: (l.qty + entry.qty) * (l.conversionFactor ?? 1),
                  unitCostMinor: entry.unitCostMinor,
                  sellingPriceMinor: entry.sellingPriceMinor,
                  discountMinor: l.discountMinor + entry.discountMinor,
                }
              : l,
          ),
        );
      } else {
        setLines((prev) => [...prev, entry]);
      }
    }

    setSelectedProductId('');
    setLineUnitId('');
    setLineLot('');
    setLineExpiry('');
    setLineQty('1');
    setLineCost('');
    setLineSell('');
    setLineDiscount('0');
    setMedicineSearch('');
    setScanBanner(null);
    if (scanMode) barcodeInputRef.current?.focus();
  };

  // Summary totals (integer minor units)
  const totalQty = lines.reduce((s, l) => s + (l.baseQty ?? l.qty), 0);
  const subtotalMinor = lines.reduce((s, l) => s + l.qty * l.unitCostMinor, 0);
  const totalDiscountMinor = lines.reduce((s, l) => s + l.discountMinor, 0);
  const additionalCostsMinor = Math.max(0, Math.round((Number(additionalCostsInput) || 0) * 100));
  const finalTotalMinor = subtotalMinor - totalDiscountMinor + additionalCostsMinor;
  const effectivePaidMinor =
    paidInput.trim() !== ''
      ? Math.max(0, Math.round((Number(paidInput) || 0) * 100))
      : paymentMethod === 'credit'
        ? 0
        : finalTotalMinor;
  const remainingSupplierBalanceMinor = Math.max(0, finalTotalMinor - effectivePaidMinor);

  const handleQuickAddSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    setQsError(null);
    if (!qsName.trim()) {
      setQsError(isAr ? 'اسم المورد مطلوب.' : 'Supplier name is required.');
      return;
    }
    const next = await addSupplier(state, {
      orgId,
      branchId,
      actor,
      name: qsName.trim(),
      phone: qsPhone.trim(),
      contactPerson: qsContact.trim() || undefined,
      creditDays: Math.max(0, Math.round(Number(qsCreditDays) || 30)),
      isActive: true,
    });
    const created = next.suppliers[0];
    onUpdateState(next);
    if (created) setSupplierId(created.id);
    setQsName('');
    setQsPhone('');
    setQsContact('');
    setShowQuickSupplier(false);
  };

  const handleQuickRegisterMedicine = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!unknownBarcode) return;
    setNewMedError(null);
    if (!newMedAr.trim() && !newMedEn.trim()) {
      setNewMedError(isAr ? 'يرجى إدخال اسم الدواء.' : 'Medicine name is required.');
      return;
    }
    const sellMinor = Math.round(Number(newMedSell) * 100);
    const costMinor = Math.round((Number(newMedCost) || Number(newMedSell) * 0.7) * 100);
    if (!Number.isFinite(sellMinor) || sellMinor <= 0) {
      setNewMedError(isAr ? 'يرجى إدخال سعر بيع صالح.' : 'Enter a valid selling price.');
      return;
    }
    const res = await addProductValidated(state, {
      orgId,
      branchId,
      actor,
      sku: `MED-${Date.now().toString().slice(-6)}`,
      tradeNameAr: newMedAr.trim() || newMedEn.trim(),
      tradeNameEn: newMedEn.trim() || newMedAr.trim(),
      genericName: newMedGeneric.trim() || '-',
      dosageStrength: newMedStrength.trim() || undefined,
      dosageForm: newMedForm.trim() || undefined,
      packageSize: newMedPack.trim() || undefined,
      category: newMedCategory.trim() || 'General',
      unit: newMedForm.trim() || 'Pack',
      barcode: unknownBarcode,
      salePriceMinor: sellMinor,
      costPriceMinor: Math.max(100, costMinor),
      reorderLevel: 10,
      requiresRx: newMedRx,
    });
    if (!res.ok) {
      setNewMedError(res.error);
      return;
    }
    onUpdateState(res.state);
    setUnknownBarcode(null);
    // Preserve active purchase & pre-populate the newly created medicine!
    populateFromProduct(res.product, unknownBarcode);
  };

  const handleLinkBarcodeToExisting = async (target: Product) => {
    if (!unknownBarcode) return;
    const res = await registerAltBarcodeForProduct(state, {
      orgId,
      branchId,
      actor,
      productId: target.id,
      barcode: unknownBarcode,
    });
    if (!res.ok) {
      setNewMedError(res.error);
      return;
    }
    onUpdateState(res.state);
    setUnknownBarcode(null);
    populateFromProduct(res.product, unknownBarcode);
  };

  const handleOpenReview = () => {
    setFormError(null);
    if (!selectedSupplier) {
      setFormError(isAr ? 'يرجى اختيار المورد أولاً.' : 'Please select a supplier first.');
      return;
    }
    if (lines.length === 0) {
      setFormError(isAr ? 'يرجى إضافة دواء واحد على الأقل إلى القائمة.' : 'Please add at least one medicine line.');
      return;
    }
    if (effectivePaidMinor > finalTotalMinor) {
      setFormError(isAr ? 'المبلغ المدفوع يتجاوز الإجمالي النهائي.' : 'Paid amount exceeds final total.');
      return;
    }
    if (effectivePaidMinor > 0 && paymentMethod === 'bank' && !selectedBankId) {
      setFormError(isAr ? 'يرجى اختيار البنك لإتمام الدفعة البنكية.' : 'Please select an active bank account.');
      return;
    }
    setShowReview(true);
  };

  const handleConfirmSave = async () => {
    if (submitting || !selectedSupplier) return;
    setSubmitting(true);
    setFormError(null);
    const res = await postPurchaseBatchEntry(state, {
      orgId,
      branchId,
      actor,
      supplierId: selectedSupplier.id,
      supplierInvoiceNo,
      purchaseDate,
      referenceNo,
      paymentMethod,
      paidAmountMinor: effectivePaidMinor,
      bankId: paymentMethod === 'bank' ? selectedBankId : null,
      cashboxId: paymentMethod === 'cash' ? selectedVaultId : null,
      additionalCostsMinor,
      notes,
      idempotencyKey: submitKey,
      lines: lines.map((l) => ({
        productId: l.productId,
        lotNumber: l.lotNumber,
        expiryDate: l.expiryDate,
        qty: l.qty,
        unitId: l.unitId,
        unitName: l.unitName,
        conversionFactor: l.conversionFactor,
        unitCostMinor: l.unitCostMinor,
        sellingPriceMinor: l.sellingPriceMinor,
        discountMinor: l.discountMinor,
      })),
    });
    setSubmitting(false);
    if (!res.ok) {
      setFormError(res.error);
      setShowReview(false);
      return;
    }
    onUpdateState(res.state);
    setConfirmation({
      invoiceNo: res.invoiceNo,
      invoices: res.invoices,
      totalMinor: res.totalMinor,
      paidMinor: effectivePaidMinor,
      remainingMinor: res.remainingMinor,
      supplierName: selectedSupplier.name,
      totalQty,
      purchaseDate,
      supplierInvoiceNo,
    });
    setLines([]);
    setSupplierInvoiceNo('');
    setReferenceNo('');
    setPaidInput('');
    setAdditionalCostsInput('');
    setNotes('');
    setShowReview(false);
    setSubmitKey(`se-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  };

  if (confirmation) {
    return (
      <div className="surface-panel rounded-xl p-6 space-y-5 text-xs">
        <PrintDocumentHeader
          branding={branding}
          org={org}
          language={language}
          documentTitle={isAr ? 'سند إدخال مخزون / مشتريات دوائية' : 'Stock Entry / Purchase Voucher'}
          referenceNo={confirmation.invoiceNo}
          subtitle={`${isAr ? 'المورد' : 'Supplier'}: ${confirmation.supplierName}`}
          printDate={confirmation.purchaseDate}
        />
        <div className="no-print flex items-center gap-2 text-[#16A34A] text-sm font-bold">
          <CheckCircle2 className="w-5 h-5" />
          <span>{isAr ? 'تم حفظ إدخال المخزون وترحيل القيد المحاسبي بنجاح!' : 'Stock entry saved and GL journal posted successfully!'}</span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] p-3">
          <div><div className="text-[var(--text-muted)]">{isAr ? 'رقم السند' : 'Voucher No'}</div><div className="font-mono font-bold" dir="ltr">{confirmation.invoiceNo}</div></div>
          <div><div className="text-[var(--text-muted)]">{isAr ? 'المورد' : 'Supplier'}</div><div className="font-semibold">{confirmation.supplierName}</div></div>
          <div><div className="text-[var(--text-muted)]">{isAr ? 'إجمالي الكميات' : 'Total Qty'}</div><div className="font-mono font-bold">{confirmation.totalQty}</div></div>
          <div><div className="text-[var(--text-muted)]">{isAr ? 'الإجمالي النهائي' : 'Final Total'}</div><div className="font-mono font-bold text-[var(--accent)]" dir="ltr">{formatMoneyMinor(confirmation.totalMinor)}</div></div>
          <div><div className="text-[var(--text-muted)]">{isAr ? 'المدفوع' : 'Paid'}</div><div className="font-mono text-[#16A34A]" dir="ltr">{formatMoneyMinor(confirmation.paidMinor)}</div></div>
          <div><div className="text-[var(--text-muted)]">{isAr ? 'المتبقي للمورد' : 'Balance Due'}</div><div className="font-mono text-[#D97706]" dir="ltr">{formatMoneyMinor(confirmation.remainingMinor)}</div></div>
        </div>
        <table className="w-full border-collapse text-xs">
          <thead>
            <tr className="border-b border-[var(--border-hairline)] text-[var(--text-muted)]">
              <th className="py-2 px-3 text-start">{isAr ? 'الدواء' : 'Medicine'}</th>
              <th className="py-2 px-3 text-start">{isAr ? 'التشغيلة' : 'Batch'}</th>
              <th className="py-2 px-3 text-start">{isAr ? 'الصلاحية' : 'Expiry'}</th>
              <th className="py-2 px-3 text-end">{isAr ? 'الكمية' : 'Qty'}</th>
              <th className="py-2 px-3 text-end">{isAr ? 'التكلفة' : 'Unit Cost'}</th>
              <th className="py-2 px-3 text-end">{isAr ? 'الإجمالي' : 'Total'}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-hairline)]">
            {confirmation.invoices.map((inv) => {
              const p = products.find((x) => x.id === inv.productId);
              return (
                <tr key={inv.id}>
                  <td className="py-2 px-3 font-medium">{p ? (isAr ? p.tradeNameAr : p.tradeNameEn) : inv.productId}</td>
                  <td className="py-2 px-3 font-mono" dir="ltr">{inv.lotNumber}</td>
                  <td className="py-2 px-3 font-mono" dir="ltr">{inv.expiryDate}</td>
                  <td className="py-2 px-3 font-mono text-end">
                    {inv.purchaseUnitQty && inv.unitName && (inv.conversionFactor ?? 1) > 1
                      ? `${inv.purchaseUnitQty} ${inv.unitName} (${inv.qty})`
                      : inv.qty}
                  </td>
                  <td className="py-2 px-3 font-mono text-end" dir="ltr">
                    {formatMoneyMinor(inv.purchaseUnitCostMinor ?? inv.unitCostMinor)}
                  </td>
                  <td className="py-2 px-3 font-mono text-end font-semibold" dir="ltr">{formatMoneyMinor(inv.totalMinor)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <PrintDocumentFooter branding={branding} language={language} />
        <div className="no-print flex flex-wrap justify-end gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="h-9 px-4 rounded border border-[var(--border-hairline)] flex items-center gap-1.5 cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            {isAr ? 'طباعة السند' : 'Print Voucher'}
          </button>
          <button
            type="button"
            onClick={() => setConfirmation(null)}
            className="h-9 px-5 rounded bg-[var(--accent)] text-white dark:text-[#0B1117] font-semibold cursor-pointer"
          >
            {isAr ? 'إدخال مخزون جديد' : 'New Stock Entry'}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4 text-xs">
      {/* Section A: Supplier Information */}
      <section className="surface-panel rounded-lg p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold">{isAr ? 'أولاً: بيانات المورد' : 'A. Supplier Information'}</h3>
          {canAddSupplier && (
            <button
              type="button"
              onClick={() => setShowQuickSupplier(true)}
              className="h-8 px-3 rounded border border-[var(--accent)] text-[var(--accent)] font-semibold flex items-center gap-1.5 cursor-pointer hover:bg-[var(--accent-soft)]"
            >
              <UserPlus className="w-3.5 h-3.5" />
              {isAr ? 'إضافة مورد جديد' : 'Add New Supplier'}
            </button>
          )}
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <input
            type="search"
            value={supplierSearch}
            onChange={(e) => setSupplierSearch(e.target.value)}
            placeholder={isAr ? 'بحث عن المورد بالاسم أو الهاتف...' : 'Search supplier by name or phone...'}
            className="h-9 px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]"
          />
          <select
            value={supplierId}
            onChange={(e) => setSupplierId(e.target.value)}
            className="h-9 px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-medium md:col-span-2"
          >
            <option value="">{isAr ? 'اختر المورد *' : 'Select Supplier *'}</option>
            {filteredSuppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} {s.phone ? `· ${s.phone}` : ''}
              </option>
            ))}
          </select>
        </div>
        {selectedSupplier && (
          <div className="flex flex-wrap gap-4 px-3 py-2 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-[11px]">
            <span><span className="text-[var(--text-muted)]">{isAr ? 'الهاتف: ' : 'Phone: '}</span><span className="font-mono" dir="ltr">{selectedSupplier.phone || '—'}</span></span>
            {selectedSupplier.contactPerson && <span><span className="text-[var(--text-muted)]">{isAr ? 'المسؤول: ' : 'Contact: '}</span>{selectedSupplier.contactPerson}</span>}
            <span><span className="text-[var(--text-muted)]">{isAr ? 'فترة السداد: ' : 'Credit Terms: '}</span>{selectedSupplier.creditDays} {isAr ? 'يوم' : 'days'}</span>
            <span><span className="text-[var(--text-muted)]">{isAr ? 'الرصيد الحالي: ' : 'Current Balance: '}</span><span className="font-mono font-semibold" dir="ltr">{formatMoneyMinor(selectedSupplier.balanceMinor)}</span></span>
          </div>
        )}
      </section>

      {/* Section B: Invoice Information */}
      <section className="surface-panel rounded-lg p-4 space-y-3">
        <h3 className="text-sm font-bold">{isAr ? 'ثانياً: بيانات الفاتورة والسداد' : 'B. Invoice & Payment Information'}</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <label className="space-y-1">
            <span className="text-[var(--text-muted)]">{isAr ? 'رقم فاتورة المورد' : 'Supplier Invoice No'}</span>
            <input value={supplierInvoiceNo} onChange={(e) => setSupplierInvoiceNo(e.target.value)} dir="ltr" className="w-full h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-mono" />
          </label>
          <label className="space-y-1">
            <span className="text-[var(--text-muted)]">{isAr ? 'تاريخ الشراء *' : 'Purchase Date *'}</span>
            <input type="date" value={purchaseDate} onChange={(e) => setPurchaseDate(e.target.value)} dir="ltr" className="w-full h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-mono" />
          </label>
          <label className="space-y-1">
            <span className="text-[var(--text-muted)]">{isAr ? 'مرجع إضافي' : 'Reference No'}</span>
            <input value={referenceNo} onChange={(e) => setReferenceNo(e.target.value)} dir="ltr" className="w-full h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-mono" />
          </label>
          <label className="space-y-1">
            <span className="text-[var(--text-muted)]">{isAr ? 'طريقة الدفع *' : 'Payment Method *'}</span>
            <select
              value={paymentMethod}
              onChange={(e) => {
                const next = e.target.value as 'cash' | 'bank' | 'credit';
                setPaymentMethod(next);
                setPaidInput('');
              }}
              className="w-full h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]"
            >
              <option value="credit">{isAr ? 'آجل (حساب المورد)' : 'Credit (AP)'}</option>
              <option value="cash">{isAr ? 'كاش (الخزنة النقدية)' : 'Cash (Cash Vault)'}</option>
              <option value="bank">{isAr ? 'بنك (تحويل بنكي)' : 'Bank Transfer'}</option>
            </select>
          </label>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {paymentMethod === 'cash' && (
            <label className="space-y-1">
              <span className="text-[var(--text-muted)]">{isAr ? 'الخزنة النقدية' : 'Cash Vault'}</span>
              <select value={selectedVaultId} onChange={(e) => setSelectedVaultId(e.target.value)} className="w-full h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]">
                {activeVaults.map((v) => (
                  <option key={v.id} value={v.id}>{resolveCashVaultDisplayName(state, v, language)}</option>
                ))}
              </select>
            </label>
          )}
          {paymentMethod === 'bank' && (
            <label className="space-y-1">
              <span className="text-[var(--text-muted)]">{isAr ? 'اختر البنك *' : 'Select Bank *'}</span>
              <select value={selectedBankId} onChange={(e) => setSelectedBankId(e.target.value)} className="w-full h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]">
                {activeBanks.length === 0 ? (
                  <option value="">{isAr ? 'لا توجد بنوك نشطة' : 'No active banks'}</option>
                ) : (
                  activeBanks.map((b) => <option key={b.id} value={b.id}>{b.bankName}</option>)
                )}
              </select>
            </label>
          )}
          <label className="space-y-1">
            <span className="text-[var(--text-muted)]">{isAr ? 'ملاحظات إضافية' : 'Notes'}</span>
            <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={isAr ? 'اختياري...' : 'Optional...'} className="w-full h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]" />
          </label>
        </div>
      </section>

      {/* Section C: Barcode Scanning & Medicine Entry */}
      <section className="surface-panel rounded-lg p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold">{isAr ? 'ثالثاً: إضافة الأدوية ومسح الباركود' : 'C. Medicine Entry & Barcode Scanning'}</h3>
          <button
            type="button"
            onClick={() => {
              const next = !scanMode;
              setScanMode(next);
              if (next) setTimeout(() => barcodeInputRef.current?.focus(), 40);
            }}
            className={`h-9 px-4 rounded-md font-semibold flex items-center gap-2 cursor-pointer transition-colors ${
              scanMode
                ? 'bg-[var(--accent)] text-white dark:text-[#0B1117]'
                : 'border border-[var(--accent)] text-[var(--accent)] hover:bg-[var(--accent-soft)]'
            }`}
          >
            <Barcode className="w-4 h-4" />
            <span>{isAr ? 'مسح الباركود' : 'Scan Barcode'}</span>
          </button>
        </div>

        {/* Barcode capture bar */}
        <div className="flex flex-wrap gap-2">
          <div className="relative flex-1 min-w-[220px]">
            <Barcode className="w-4 h-4 text-[var(--text-muted)] absolute top-2.5 start-2.5 pointer-events-none" />
            <input
              ref={barcodeInputRef}
              value={barcodeInput}
              onChange={(e) => setBarcodeInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleBarcodeSubmit(barcodeInput);
                }
              }}
              placeholder={
                isAr
                  ? 'امسح باركود العبوة بجهاز USB أو اكتبه واضغط Enter...'
                  : 'Scan package barcode (USB HID) or type and press Enter...'
              }
              dir="ltr"
              className="w-full h-9 ps-9 pe-3 rounded border border-[var(--border-hairline)] bg-[var(--surface)] font-mono"
            />
          </div>
          <button
            type="button"
            onClick={() => handleBarcodeSubmit(barcodeInput)}
            className="h-9 px-4 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-semibold cursor-pointer"
          >
            {isAr ? 'بحث بالباركود' : 'Lookup'}
          </button>
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 text-[var(--text-muted)] absolute top-2.5 start-2.5 pointer-events-none" />
            <input
              type="search"
              value={medicineSearch}
              onChange={(e) => setMedicineSearch(e.target.value)}
              placeholder={isAr ? 'أو ابحث باسم الدواء أو المادة الفعالة...' : 'Or search by name / active ingredient...'}
              className="w-full h-9 ps-9 pe-3 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]"
            />
          </div>
        </div>

        {scanBanner && (
          <div
            className={`px-3 py-2 rounded border text-[11px] font-medium flex items-center gap-2 ${
              scanBanner.kind === 'ok'
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300'
                : 'border-amber-500/35 bg-amber-500/10 text-amber-800 dark:text-amber-300'
            }`}
          >
            {scanBanner.kind === 'ok' ? <CheckCircle2 className="w-3.5 h-3.5 shrink-0" /> : <AlertTriangle className="w-3.5 h-3.5 shrink-0" />}
            <span>{scanBanner.text}</span>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-6 gap-2.5 items-end">
          <label className="md:col-span-2 space-y-1">
            <span className="text-[var(--text-muted)]">{isAr ? 'الدواء *' : 'Medicine *'}</span>
            <select
              value={selectedProductId}
              onChange={(e) => {
                const p = products.find((x) => x.id === e.target.value);
                if (p) populateFromProduct(p);
                else setSelectedProductId('');
              }}
              className="w-full h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface)]"
            >
              <option value="">{isAr ? 'اختر دواء...' : 'Select medicine...'}</option>
              {filteredProducts.map((p) => (
                <option key={p.id} value={p.id}>
                  {isAr ? p.tradeNameAr : p.tradeNameEn} {p.dosageStrength ? `(${p.dosageStrength})` : ''}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-[var(--text-muted)]">{isAr ? 'رقم التشغيلة *' : 'Batch No *'}</span>
            <input value={lineLot} onChange={(e) => setLineLot(e.target.value)} dir="ltr" placeholder="LOT-2027" className="w-full h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface)] font-mono" />
          </label>
          <label className="space-y-1">
            <span className="text-[var(--text-muted)]">{isAr ? 'تاريخ الانتهاء *' : 'Expiry Date *'}</span>
            <input type="date" value={lineExpiry} onChange={(e) => setLineExpiry(e.target.value)} dir="ltr" className="w-full h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface)] font-mono" />
          </label>
          <label className="space-y-1">
            <span className="text-[var(--text-muted)]">{isAr ? 'الكمية *' : 'Qty *'}</span>
            <input type="number" min="1" step="1" value={lineQty} onChange={(e) => setLineQty(e.target.value)} dir="ltr" className="w-full h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface)] font-mono" />
          </label>
          {selectedProduct && hasMultiLevelPackaging(selectedProduct) && (() => {
            const pUnits = getAvailableUnitsForProduct(selectedProduct, 'purchase');
            const normAll = getNormalizedProductUnits(selectedProduct);
            const baseU = normAll[normAll.length - 1];
            const activeU = findProductUnit(selectedProduct, lineUnitId) ?? resolveProductDefaultUnit(selectedProduct, 'purchase');
            const parsedQty = Math.max(0, Math.round(Number(lineQty) || 0));
            return (
              <label className="space-y-1">
                <span className="text-[var(--text-muted)]">{isAr ? 'وحدة الشراء' : 'Purchase Unit'}</span>
                <select
                  value={activeU.id}
                  onChange={(e) => {
                    const nextU = findProductUnit(selectedProduct, e.target.value);
                    if (!nextU) return;
                    setLineUnitId(nextU.id);
                    setLineCost((nextU.purchasePriceMinor / 100).toFixed(2));
                    setLineSell((nextU.salePriceMinor / 100).toFixed(2));
                  }}
                  className="w-full h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface)] text-[var(--accent)] font-medium"
                >
                  {pUnits.map((u) => (
                    <option key={u.id} value={u.id}>
                      {getUnitDisplayName(u, language)}
                      {u.multiplier > 1 ? ` (×${u.multiplier})` : ''}
                    </option>
                  ))}
                </select>
                {parsedQty > 0 && activeU.multiplier > 1 && baseU && (
                  <div className="text-[10px] text-[var(--accent)] font-mono">
                    = {parsedQty * activeU.multiplier} {getUnitDisplayName(baseU, language)}
                  </div>
                )}
              </label>
            );
          })()}
          <label className="space-y-1">
            <span className="text-[var(--text-muted)]">{isAr ? 'سعر الشراء *' : 'Cost Price *'}</span>
            <input type="number" min="0.01" step="0.01" value={lineCost} onChange={(e) => setLineCost(e.target.value)} dir="ltr" className="w-full h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface)] font-mono" />
          </label>
          <label className="space-y-1">
            <span className="text-[var(--text-muted)]">{isAr ? 'سعر البيع' : 'Selling Price'}</span>
            <input type="number" min="0" step="0.01" value={lineSell} onChange={(e) => setLineSell(e.target.value)} dir="ltr" className="w-full h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface)] font-mono" />
          </label>
          <label className="space-y-1">
            <span className="text-[var(--text-muted)]">{isAr ? 'خصم (SDG)' : 'Discount'}</span>
            <input type="number" min="0" step="0.01" value={lineDiscount} onChange={(e) => setLineDiscount(e.target.value)} dir="ltr" className="w-full h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface)] font-mono" />
          </label>
          <div className="md:col-span-4 flex flex-wrap items-center justify-between gap-2">
            {selectedProduct ? (
              <div className="text-[11px] text-[var(--text-muted)]">
                {selectedProduct.genericName !== '-' && <span>{isAr ? 'المادة الفعالة: ' : 'Active: '}{selectedProduct.genericName} · </span>}
                {selectedProduct.dosageForm && <span>{selectedProduct.dosageForm} · </span>}
                {selectedProduct.packageSize && <span>{selectedProduct.packageSize} · </span>}
                <span className="font-mono" dir="ltr">{selectedProduct.barcode || (isAr ? 'بدون باركود' : 'No barcode')}</span>
              </div>
            ) : <span />}
            <div className="flex gap-2">
              {editingLineId && (
                <button type="button" onClick={() => setEditingLineId(null)} className="h-9 px-3 rounded border border-[var(--border-hairline)] cursor-pointer">
                  {isAr ? 'إلغاء' : 'Cancel'}
                </button>
              )}
              <button
                type="button"
                onClick={handleAddOrUpdateLine}
                className="h-9 px-4 rounded bg-[var(--accent)] text-white dark:text-[#0B1117] font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                {editingLineId ? (isAr ? 'تحديث البند' : 'Update Line') : (isAr ? 'إضافة للقائمة' : 'Add to Purchase')}
              </button>
            </div>
          </div>
        </div>
        {lineError && <div className="text-[#DC2626] font-medium">{lineError}</div>}

        {/* Items table */}
        {lines.length > 0 && (
          <div className="overflow-x-auto border border-[var(--border-hairline)] rounded-lg">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-[var(--text-muted)]">
                  <th className="py-2 px-3 text-start">{isAr ? 'الدواء' : 'Medicine'}</th>
                  <th className="py-2 px-3 text-start">{isAr ? 'التشغيلة' : 'Batch'}</th>
                  <th className="py-2 px-3 text-start">{isAr ? 'الصلاحية' : 'Expiry'}</th>
                  <th className="py-2 px-3 text-end">{isAr ? 'الكمية' : 'Qty'}</th>
                  <th className="py-2 px-3 text-end">{isAr ? 'سعر الشراء' : 'Cost'}</th>
                  <th className="py-2 px-3 text-end">{isAr ? 'سعر البيع' : 'Sell'}</th>
                  <th className="py-2 px-3 text-end">{isAr ? 'الخصم' : 'Disc'}</th>
                  <th className="py-2 px-3 text-end">{isAr ? 'الصافي' : 'Net Cost'}</th>
                  <th className="py-2 px-3 text-end">{isAr ? 'إجراء' : 'Action'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)]">
                {lines.map((l) => (
                  <tr key={l.id}>
                    <td className="py-2 px-3 font-semibold">{isAr ? l.productNameAr : l.productNameEn}</td>
                    <td className="py-2 px-3 font-mono" dir="ltr">{l.lotNumber}</td>
                    <td className="py-2 px-3 font-mono" dir="ltr">{l.expiryDate}</td>
                    <td className="py-2 px-3 font-mono text-end">
                      <div>{l.qty}{l.unitName ? ` ${l.unitName}` : ''}</div>
                      {(l.conversionFactor ?? 1) > 1 && (
                        <div className="text-[10px] text-[var(--text-muted)]">
                          = {l.baseQty ?? l.qty * (l.conversionFactor ?? 1)} {isAr ? 'وحدة صغرى' : 'base'}
                        </div>
                      )}
                    </td>
                    <td className="py-2 px-3 font-mono text-end" dir="ltr">{formatMoneyMinor(l.unitCostMinor)}</td>
                    <td className="py-2 px-3 font-mono text-end" dir="ltr">{formatMoneyMinor(l.sellingPriceMinor)}</td>
                    <td className="py-2 px-3 font-mono text-end" dir="ltr">{formatMoneyMinor(l.discountMinor)}</td>
                    <td className="py-2 px-3 font-mono text-end font-bold" dir="ltr">{formatMoneyMinor(l.qty * l.unitCostMinor - l.discountMinor)}</td>
                    <td className="py-2 px-3 text-end whitespace-nowrap space-x-2 rtl:space-x-reverse">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingLineId(l.id);
                          setSelectedProductId(l.productId);
                          setLineUnitId(l.unitId ?? '');
                          setLineLot(l.lotNumber);
                          setLineExpiry(l.expiryDate);
                          setLineQty(String(l.qty));
                          setLineCost((l.unitCostMinor / 100).toFixed(2));
                          setLineSell((l.sellingPriceMinor / 100).toFixed(2));
                          setLineDiscount((l.discountMinor / 100).toFixed(2));
                        }}
                        className="text-[var(--accent)] hover:underline cursor-pointer"
                        aria-label={isAr ? 'تعديل' : 'Edit'}
                      >
                        <Pencil className="w-3.5 h-3.5 inline" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setLines((prev) => prev.filter((x) => x.id !== l.id))}
                        className="text-[#DC2626] hover:underline cursor-pointer"
                        aria-label={isAr ? 'حذف' : 'Remove'}
                      >
                        <Trash2 className="w-3.5 h-3.5 inline" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Section D: Purchase Summary */}
      <section className="surface-panel rounded-lg p-4 space-y-3">
        <h3 className="text-sm font-bold">{isAr ? 'رابعاً: ملخص الفاتورة والاعتماد' : 'D. Purchase Summary'}</h3>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div className="p-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]">
            <div className="text-[var(--text-muted)]">{isAr ? 'عدد الأدوية / الكمية' : 'Medicines / Total Qty'}</div>
            <div className="font-mono font-bold mt-0.5">{lines.length} / {totalQty}</div>
          </div>
          <div className="p-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]">
            <div className="text-[var(--text-muted)]">{isAr ? 'المجموع الفرعي' : 'Subtotal'}</div>
            <div className="font-mono font-bold mt-0.5" dir="ltr">{formatMoneyMinor(subtotalMinor)}</div>
          </div>
          <div className="p-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]">
            <div className="text-[var(--text-muted)]">{isAr ? 'إجمالي الخصومات' : 'Discounts'}</div>
            <div className="font-mono font-bold mt-0.5 text-[#D97706]" dir="ltr">{formatMoneyMinor(totalDiscountMinor)}</div>
          </div>
          <div className="p-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]">
            <div className="text-[var(--text-muted)]">{isAr ? 'الإجمالي النهائي' : 'Final Total'}</div>
            <div className="font-mono text-sm font-bold mt-0.5 text-[var(--accent)]" dir="ltr">{formatMoneyMinor(finalTotalMinor)}</div>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
          <label className="space-y-1">
            <span className="text-[var(--text-muted)]">{isAr ? 'مصاريف إضافية (شحن / أخرى)' : 'Additional Costs'}</span>
            <input type="number" min="0" step="0.01" value={additionalCostsInput} onChange={(e) => setAdditionalCostsInput(e.target.value)} dir="ltr" placeholder="0.00" className="w-full h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface)] font-mono" />
          </label>
          <label className="space-y-1">
            <span className="text-[var(--text-muted)]">{isAr ? 'المبلغ المدفوع الآن (اختياري)' : 'Payment Amount Now'}</span>
            <input
              type="number"
              min="0"
              step="0.01"
              value={paidInput}
              onChange={(e) => setPaidInput(e.target.value)}
              placeholder={(effectivePaidMinor / 100).toFixed(2)}
              dir="ltr"
              className="w-full h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface)] font-mono"
            />
          </label>
          <div className="p-2 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] flex justify-between items-center h-9">
            <span className="text-[var(--text-muted)]">{isAr ? 'المتبقي للمورد:' : 'Balance Due:'}</span>
            <span className="font-mono font-bold text-[#D97706]" dir="ltr">{formatMoneyMinor(remainingSupplierBalanceMinor)}</span>
          </div>
        </div>
        {formError && <div className="text-[#DC2626] font-medium">{formError}</div>}
        <div className="flex justify-end">
          <button
            type="button"
            onClick={handleOpenReview}
            className="h-10 px-6 rounded-md bg-[var(--accent)] text-white dark:text-[#0B1117] font-semibold cursor-pointer"
          >
            {isAr ? 'مراجعة وتأكيد إدخال المخزون' : 'Review & Confirm Stock Entry'}
          </button>
        </div>
      </section>

      {/* Inline Quick Add Supplier Modal */}
      {showQuickSupplier && (
        <div className="no-print fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" role="dialog" aria-modal="true" onClick={() => setShowQuickSupplier(false)}>
          <form onSubmit={handleQuickAddSupplier} className="surface-panel rounded-xl max-w-md w-full p-5 space-y-3 text-xs" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-[var(--border-hairline)] pb-2">
              <h3 className="text-sm font-bold">{isAr ? 'إضافة مورد جديد' : 'Add New Supplier'}</h3>
              <button type="button" onClick={() => setShowQuickSupplier(false)} className="h-7 w-7 rounded border border-[var(--border-hairline)] flex items-center justify-center cursor-pointer"><X className="w-3.5 h-3.5" /></button>
            </div>
            <input required value={qsName} onChange={(e) => setQsName(e.target.value)} placeholder={isAr ? 'اسم المورد *' : 'Supplier Name *'} className="w-full h-9 px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]" />
            <input value={qsContact} onChange={(e) => setQsContact(e.target.value)} placeholder={isAr ? 'الشخص المسؤول' : 'Contact Person'} className="w-full h-9 px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]" />
            <div className="grid grid-cols-2 gap-2">
              <input value={qsPhone} onChange={(e) => setQsPhone(e.target.value)} placeholder={isAr ? 'رقم الهاتف' : 'Phone'} dir="ltr" className="h-9 px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-mono" />
              <input type="number" min="0" value={qsCreditDays} onChange={(e) => setQsCreditDays(e.target.value)} placeholder={isAr ? 'أيام السداد' : 'Credit Days'} dir="ltr" className="h-9 px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-mono" />
            </div>
            {qsError && <div className="text-[#DC2626]">{qsError}</div>}
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowQuickSupplier(false)} className="h-9 px-4 rounded border border-[var(--border-hairline)] cursor-pointer">{isAr ? 'إلغاء' : 'Cancel'}</button>
              <button type="submit" className="h-9 px-4 rounded bg-[var(--accent)] text-white dark:text-[#0B1117] font-semibold cursor-pointer">{isAr ? 'حفظ واختيار' : 'Save & Select'}</button>
            </div>
          </form>
        </div>
      )}

      {/* Unknown Barcode Modal */}
      {unknownBarcode && (
        <div className="no-print fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" role="dialog" aria-modal="true" onClick={() => setUnknownBarcode(null)}>
          <div className="surface-panel rounded-xl max-w-lg w-full max-h-[88vh] overflow-y-auto p-5 space-y-4 text-xs" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between border-b border-[var(--border-hairline)] pb-2.5">
              <div>
                <h3 className="text-sm font-bold text-[#D97706]">{isAr ? 'الدواء غير مسجل في النظام' : 'Medicine Not Found'}</h3>
                <div className="font-mono text-[var(--text-muted)]" dir="ltr">{isAr ? 'الباركود: ' : 'Barcode: '}{unknownBarcode}</div>
              </div>
              <button type="button" onClick={() => setUnknownBarcode(null)} className="h-7 w-7 rounded border border-[var(--border-hairline)] flex items-center justify-center cursor-pointer"><X className="w-3.5 h-3.5" /></button>
            </div>

            {unknownAction === 'choose' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {canAddProduct && (
                  <button
                    type="button"
                    onClick={() => setUnknownAction('create')}
                    className="p-4 rounded-lg border border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)] font-bold flex flex-col items-center gap-2 cursor-pointer"
                  >
                    <Plus className="w-5 h-5" />
                    <span>{isAr ? 'تسجيل دواء جديد' : 'Register New Medicine'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setUnknownAction('link')}
                  className="p-4 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-bold flex flex-col items-center gap-2 cursor-pointer hover:border-[var(--accent)]"
                >
                  <Link2 className="w-5 h-5" />
                  <span>{isAr ? 'البحث عن دواء موجود وربط الباركود به' : 'Search & Link to Existing Medicine'}</span>
                </button>
              </div>
            )}

            {unknownAction === 'create' && (
              <form onSubmit={handleQuickRegisterMedicine} className="space-y-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input required value={newMedAr} onChange={(e) => setNewMedAr(e.target.value)} placeholder={isAr ? 'الاسم التجاري (عربي) *' : 'Trade Name (AR) *'} className="h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]" />
                  <input value={newMedEn} onChange={(e) => setNewMedEn(e.target.value)} placeholder={isAr ? 'الاسم التجاري (إنجليزي)' : 'Trade Name (EN)'} dir="ltr" className="h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]" />
                  <input value={newMedGeneric} onChange={(e) => setNewMedGeneric(e.target.value)} placeholder={isAr ? 'المادة الفعالة' : 'Active Ingredient'} className="h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]" />
                  <input value={newMedStrength} onChange={(e) => setNewMedStrength(e.target.value)} placeholder={isAr ? 'التركيز (مثال: 500mg)' : 'Strength (e.g. 500mg)'} className="h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]" />
                  <input value={newMedForm} onChange={(e) => setNewMedForm(e.target.value)} placeholder={isAr ? 'الشكل الدوائي (أقراص / شراب)' : 'Dosage Form'} className="h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]" />
                  <input value={newMedPack} onChange={(e) => setNewMedPack(e.target.value)} placeholder={isAr ? 'حجم العبوة' : 'Package Size'} className="h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]" />
                  <input required type="number" min="0.01" step="0.01" value={newMedSell} onChange={(e) => setNewMedSell(e.target.value)} placeholder={isAr ? 'سعر البيع (SDG) *' : 'Selling Price *'} dir="ltr" className="h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-mono" />
                  <input type="number" min="0.01" step="0.01" value={newMedCost} onChange={(e) => setNewMedCost(e.target.value)} placeholder={isAr ? 'سعر الشراء (SDG)' : 'Cost Price'} dir="ltr" className="h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-mono" />
                  <input value={newMedCategory} onChange={(e) => setNewMedCategory(e.target.value)} placeholder={isAr ? 'التصنيف' : 'Category'} className="h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]" />
                  <label className="flex items-center gap-2 px-2 cursor-pointer">
                    <input type="checkbox" checked={newMedRx} onChange={(e) => setNewMedRx(e.target.checked)} />
                    <span>{isAr ? 'يتطلب وصفة طبية (Rx)' : 'Requires Prescription (Rx)'}</span>
                  </label>
                </div>
                {newMedError && <div className="text-[#DC2626] font-medium">{newMedError}</div>}
                <div className="flex justify-end gap-2 pt-2">
                  <button type="button" onClick={() => setUnknownAction('choose')} className="h-9 px-4 rounded border border-[var(--border-hairline)] cursor-pointer">{isAr ? 'رجوع' : 'Back'}</button>
                  <button type="submit" className="h-9 px-4 rounded bg-[var(--accent)] text-white dark:text-[#0B1117] font-semibold cursor-pointer">{isAr ? 'حفظ والعودة للإدخال' : 'Save & Return'}</button>
                </div>
              </form>
            )}

            {unknownAction === 'link' && (
              <div className="space-y-2.5">
                <input
                  type="search"
                  value={linkSearch}
                  onChange={(e) => setLinkSearch(e.target.value)}
                  placeholder={isAr ? 'ابحث باسم الدواء الموجود...' : 'Search existing medicine...'}
                  className="w-full h-9 px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]"
                />
                <div className="max-h-56 overflow-y-auto divide-y divide-[var(--border-hairline)] border border-[var(--border-hairline)] rounded">
                  {products
                    .filter((p) => {
                      const q = linkSearch.trim().toLowerCase();
                      if (!q) return true;
                      return p.tradeNameAr.toLowerCase().includes(q) || p.tradeNameEn.toLowerCase().includes(q) || p.genericName.toLowerCase().includes(q);
                    })
                    .slice(0, 20)
                    .map((p) => (
                      <div key={p.id} className="px-3 py-2 flex items-center justify-between gap-2">
                        <div>
                          <div className="font-semibold">{isAr ? p.tradeNameAr : p.tradeNameEn}</div>
                          <div className="text-[11px] text-[var(--text-muted)] font-mono" dir="ltr">{p.barcode || 'No barcode'}</div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleLinkBarcodeToExisting(p)}
                          className="h-7 px-3 rounded bg-[var(--accent)] text-white dark:text-[#0B1117] font-semibold cursor-pointer"
                        >
                          {isAr ? 'ربط' : 'Link'}
                        </button>
                      </div>
                    ))}
                </div>
                {newMedError && <div className="text-[#DC2626] font-medium">{newMedError}</div>}
                <div className="flex justify-end">
                  <button type="button" onClick={() => setUnknownAction('choose')} className="h-8 px-4 rounded border border-[var(--border-hairline)] cursor-pointer">{isAr ? 'رجوع' : 'Back'}</button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Review & Confirm Modal */}
      {showReview && selectedSupplier && (
        <div className="no-print fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" role="dialog" aria-modal="true" onClick={() => setShowReview(false)}>
          <div className="surface-panel rounded-xl max-w-2xl w-full max-h-[88vh] overflow-y-auto p-5 space-y-4 text-xs" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-[var(--border-hairline)] pb-2.5">
              <h3 className="text-sm font-bold">{isAr ? 'مراجعة إدخال المخزون قبل الحفظ النهائي' : 'Review Stock Entry Before Posting'}</h3>
              <button type="button" onClick={() => setShowReview(false)} className="h-7 w-7 rounded border border-[var(--border-hairline)] flex items-center justify-center cursor-pointer"><X className="w-3.5 h-3.5" /></button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 bg-[var(--surface-subtle)] p-3 rounded border border-[var(--border-hairline)]">
              <div><div className="text-[var(--text-muted)]">{isAr ? 'المورد' : 'Supplier'}</div><div className="font-semibold">{selectedSupplier.name}</div></div>
              <div><div className="text-[var(--text-muted)]">{isAr ? 'التاريخ' : 'Date'}</div><div className="font-mono" dir="ltr">{purchaseDate}</div></div>
              <div><div className="text-[var(--text-muted)]">{isAr ? 'عدد البنود / الكمية' : 'Lines / Qty'}</div><div className="font-mono font-bold">{lines.length} / {totalQty}</div></div>
              <div><div className="text-[var(--text-muted)]">{isAr ? 'الإجمالي النهائي' : 'Final Total'}</div><div className="font-mono font-bold text-[var(--accent)]" dir="ltr">{formatMoneyMinor(finalTotalMinor)}</div></div>
            </div>
            <table className="w-full border-collapse">
              <thead>
                <tr className="border-b border-[var(--border-hairline)] text-[var(--text-muted)]">
                  <th className="py-1.5 px-2 text-start">{isAr ? 'الدواء' : 'Medicine'}</th>
                  <th className="py-1.5 px-2 text-start">{isAr ? 'التشغيلة' : 'Batch'}</th>
                  <th className="py-1.5 px-2 text-start">{isAr ? 'الصلاحية' : 'Expiry'}</th>
                  <th className="py-1.5 px-2 text-end">{isAr ? 'الكمية' : 'Qty'}</th>
                  <th className="py-1.5 px-2 text-end">{isAr ? 'الصافي' : 'Net'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)]">
                {lines.map((l) => (
                  <tr key={l.id}>
                    <td className="py-1.5 px-2 font-medium">{isAr ? l.productNameAr : l.productNameEn}</td>
                    <td className="py-1.5 px-2 font-mono" dir="ltr">{l.lotNumber}</td>
                    <td className="py-1.5 px-2 font-mono" dir="ltr">{l.expiryDate}</td>
                    <td className="py-1.5 px-2 font-mono text-end">
                      {l.qty}{l.unitName ? ` ${l.unitName}` : ''}
                      {(l.conversionFactor ?? 1) > 1 ? ` (=${l.baseQty ?? l.qty * (l.conversionFactor ?? 1)})` : ''}
                    </td>
                    <td className="py-1.5 px-2 font-mono text-end font-semibold" dir="ltr">{formatMoneyMinor(l.qty * l.unitCostMinor - l.discountMinor)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="flex flex-wrap justify-between items-center gap-2 border-t border-[var(--border-hairline)] pt-3">
              <div className="text-[11px] text-[var(--text-secondary)]">
                {isAr ? 'المدفوع: ' : 'Paid: '}<strong className="font-mono" dir="ltr">{formatMoneyMinor(effectivePaidMinor)}</strong> · {isAr ? 'المتبقي للمورد: ' : 'Balance Due: '}<strong className="font-mono text-[#D97706]" dir="ltr">{formatMoneyMinor(remainingSupplierBalanceMinor)}</strong>
              </div>
              <div className="flex gap-2">
                <button type="button" onClick={() => setShowReview(false)} className="h-9 px-4 rounded border border-[var(--border-hairline)] cursor-pointer">{isAr ? 'تعديل' : 'Edit'}</button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleConfirmSave}
                  className="h-9 px-5 rounded bg-[var(--accent)] text-white dark:text-[#0B1117] font-semibold cursor-pointer disabled:opacity-60"
                >
                  {submitting ? (isAr ? 'جارٍ الترحيل...' : 'Posting...') : (isAr ? 'تأكيد وترحيل الآن' : 'Confirm & Post')}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
