import { InventoryBatch, Product } from '../types/erp';

export interface PosCartItem {
  /** Unique cart line identifier (allows same medicine in multiple packaging units on one invoice). */
  lineKey?: string;
  productId: string;
  /** Quantity in the selected packaging unit (or base units if no packaging unit is configured). */
  qty: number;
  unitId?: string;
  unitName?: string;
  conversionFactor?: number;
  unitSalePriceMinor?: number;
}

export function getCartLineKey(productId: string, unitId?: string): string {
  return `${productId}::${unitId?.trim() || 'base'}`;
}

/**
 * Computes total base stock units reserved in the cart for a given product across all packaging lines.
 */
export function getReservedBaseQtyForProduct(
  cart: PosCartItem[],
  productId: string,
  excludeLineKey?: string,
): number {
  return cart.reduce((sum, item) => {
    if (item.productId !== productId) return sum;
    const key = item.lineKey ?? getCartLineKey(item.productId, item.unitId);
    if (excludeLineKey && key === excludeLineKey) return sum;
    const factor = Math.max(1, Math.trunc(item.conversionFactor ?? 1));
    return sum + Math.max(0, Math.trunc(item.qty)) * factor;
  }, 0);
}

/**
 * Calculates sellable (non-expired, qty > 0) quantity for a product in the given org & branch.
 */
export function getSellableStock(
  batches: InventoryBatch[],
  orgId: string,
  branchId: string,
  productId: string,
  todayIso: string,
): number {
  return batches
    .filter(
      (b) =>
        b.orgId === orgId &&
        b.branchId === branchId &&
        b.productId === productId &&
        b.qty > 0 &&
        b.expiryDate >= todayIso,
    )
    .reduce((sum, b) => sum + b.qty, 0);
}

/**
 * Calculates expired (blocked for safety) quantity for a product in the given org & branch.
 */
export function getExpiredStock(
  batches: InventoryBatch[],
  orgId: string,
  branchId: string,
  productId: string,
  todayIso: string,
): number {
  return batches
    .filter(
      (b) =>
        b.orgId === orgId &&
        b.branchId === branchId &&
        b.productId === productId &&
        b.qty > 0 &&
        b.expiryDate < todayIso,
    )
    .reduce((sum, b) => sum + b.qty, 0);
}

/**
 * Returns the earliest valid (non-expired) expiry date for optional expandable cart details.
 */
export function getEarliestValidExpiry(
  batches: InventoryBatch[],
  orgId: string,
  branchId: string,
  productId: string,
  todayIso: string,
): string | null {
  const dates = batches
    .filter(
      (b) =>
        b.orgId === orgId &&
        b.branchId === branchId &&
        b.productId === productId &&
        b.qty > 0 &&
        b.expiryDate >= todayIso,
    )
    .map((b) => b.expiryDate)
    .sort((a, b) => a.localeCompare(b));
  return dates[0] ?? null;
}

/**
 * Filters org products by trade name (AR/EN), generic name, dosage strength, barcode, alt barcodes, or internal code.
 */
export function filterPosProducts(products: Product[], rawQuery: string): Product[] {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return products;
  return products.filter(
    (p) =>
      p.tradeNameAr.toLowerCase().includes(q) ||
      p.tradeNameEn.toLowerCase().includes(q) ||
      (p.dosageStrength ?? '').toLowerCase().includes(q) ||
      p.barcode.toLowerCase().includes(q) ||
      (p.altBarcodes ?? []).some((b) => b.toLowerCase().includes(q)) ||
      (p.packageUnits ?? []).some((u) => u.barcode && u.barcode.toLowerCase().includes(q)) ||
      (p.internalCode ?? '').toLowerCase().includes(q) ||
      p.genericName.toLowerCase().includes(q),
  );
}

/**
 * Moves keyboard selection index inside POS search results cleanly within [0, count - 1].
 */
export function moveSearchHighlightIndex(
  currentIndex: number,
  direction: 'next' | 'prev',
  resultCount: number,
): number {
  if (resultCount <= 0) return -1;
  if (currentIndex < 0 || currentIndex >= resultCount) {
    return direction === 'next' ? 0 : resultCount - 1;
  }
  if (direction === 'next') {
    return (currentIndex + 1) % resultCount;
  }
  return (currentIndex - 1 + resultCount) % resultCount;
}

export interface PosQtyValidationResult {
  ok: boolean;
  qty: number;
  errorAr?: string;
  errorEn?: string;
}

/**
 * Validates a direct or stepped quantity edit against positive integer rules and available non-expired stock.
 */
export function validatePosCartQuantity(
  product: Pick<Product, 'tradeNameAr' | 'tradeNameEn'> | undefined,
  desiredRawQty: number,
  sellableStock: number,
  expiredStock: number,
): PosQtyValidationResult {
  if (!Number.isFinite(desiredRawQty) || !Number.isInteger(desiredRawQty) || desiredRawQty < 1) {
    return {
      ok: false,
      qty: 1,
      errorAr: 'يجب أن تكون الكمية رقماً صحيحاً أكبر من صفر.',
      errorEn: 'Quantity must be a whole number of at least 1.',
    };
  }
  if (desiredRawQty > sellableStock) {
    const nameAr = product?.tradeNameAr ?? '';
    const nameEn = product?.tradeNameEn ?? '';
    if (expiredStock > 0 && sellableStock === 0) {
      return {
        ok: false,
        qty: 0,
        errorAr: `تعذّر إضافة ${nameAr}: المتوفر فقط منتهي الصلاحية (${expiredStock}) وتم حظره للسلامة.`,
        errorEn: `Cannot add ${nameEn}: only expired stock (${expiredStock}) exists.`,
      };
    }
    return {
      ok: false,
      qty: sellableStock,
      errorAr: `الكمية المطلوبة غير متوفرة لـ ${nameAr}. المتاح بالمخزون: ${sellableStock}`,
      errorEn: `Insufficient stock for ${nameEn}. Available: ${sellableStock}`,
    };
  }
  return { ok: true, qty: desiredRawQty };
}

export interface PosPaymentSummary {
  subtotalMinor: number;
  discountMinor: number;
  finalTotalMinor: number;
  hasDiscountError: boolean;
  amountPaidMinor: number | null;
  changeDueMinor: number;
  remainingDueMinor: number;
}

/**
 * Computes consistent POS payment summary values using integer minor units.
 */
export function computePosPaymentSummary(params: {
  subtotalMinor: number;
  requestedDiscountMinor: number;
  contractPatientDueMinor?: number | null;
  tenderedCashMinor?: number | null;
}): PosPaymentSummary {
  const subtotalMinor = Math.max(0, Math.round(params.subtotalMinor));
  const reqDiscount = Math.max(0, Math.round(params.requestedDiscountMinor));
  const hasDiscountError = subtotalMinor > 0 && reqDiscount >= subtotalMinor;
  const effectiveDiscountMinor = hasDiscountError ? 0 : Math.min(reqDiscount, subtotalMinor);
  const finalTotalMinor =
    typeof params.contractPatientDueMinor === 'number'
      ? Math.max(0, Math.round(params.contractPatientDueMinor))
      : Math.max(0, subtotalMinor - effectiveDiscountMinor);

  const hasTendered = typeof params.tenderedCashMinor === 'number' && Number.isFinite(params.tenderedCashMinor);
  const amountPaidMinor = hasTendered ? Math.max(0, Math.round(params.tenderedCashMinor!)) : null;
  const delta = amountPaidMinor !== null ? amountPaidMinor - finalTotalMinor : 0;

  return {
    subtotalMinor,
    discountMinor: effectiveDiscountMinor,
    finalTotalMinor,
    hasDiscountError,
    amountPaidMinor,
    changeDueMinor: amountPaidMinor !== null && delta > 0 ? delta : 0,
    remainingDueMinor: amountPaidMinor !== null && delta < 0 ? Math.abs(delta) : 0,
  };
}
