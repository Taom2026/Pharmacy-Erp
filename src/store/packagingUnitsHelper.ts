import { Language, PackagingUnitConfig, Product } from '../types/erp';

export interface NormalizedPackagingUnit {
  id: string;
  name: string;
  nameAr: string;
  containsCount: number;
  /** Exact positive integer conversion ratio to the smallest base stock-tracking unit. */
  multiplier: number;
  barcode: string;
  purchasePriceMinor: number;
  salePriceMinor: number;
  purchasePriceOverridden: boolean;
  salePriceOverridden: boolean;
  isSellable: boolean;
  isPurchasable: boolean;
}

export interface UnitPreset {
  id: string;
  labelAr: string;
  labelEn: string;
  levels: { name: string; nameAr: string; containsCount: number }[];
}

export const PACKAGING_UNIT_PRESETS: UnitPreset[] = [
  {
    id: 'carton_strip_tablet',
    labelAr: 'كرتونة ← شريط ← حبة',
    labelEn: 'Carton → Strip → Tablet',
    levels: [
      { name: 'Carton', nameAr: 'كرتونة', containsCount: 5 },
      { name: 'Strip', nameAr: 'شريط', containsCount: 10 },
      { name: 'Tablet', nameAr: 'حبة', containsCount: 1 },
    ],
  },
  {
    id: 'box_strip_tablet',
    labelAr: 'علبة ← شريط ← حبة',
    labelEn: 'Box → Strip → Tablet',
    levels: [
      { name: 'Box', nameAr: 'علبة', containsCount: 3 },
      { name: 'Strip', nameAr: 'شريط', containsCount: 10 },
      { name: 'Tablet', nameAr: 'حبة', containsCount: 1 },
    ],
  },
  {
    id: 'box_strip',
    labelAr: 'علبة ← شريط',
    labelEn: 'Box → Strip',
    levels: [
      { name: 'Box', nameAr: 'علبة', containsCount: 2 },
      { name: 'Strip', nameAr: 'شريط', containsCount: 1 },
    ],
  },
  {
    id: 'carton_bottle',
    labelAr: 'كرتونة ← زجاجة / عبوة',
    labelEn: 'Carton → Bottle',
    levels: [
      { name: 'Carton', nameAr: 'كرتونة', containsCount: 12 },
      { name: 'Bottle', nameAr: 'زجاجة', containsCount: 1 },
    ],
  },
  {
    id: 'strip_tablet',
    labelAr: 'شريط ← حبة',
    labelEn: 'Strip → Tablet',
    levels: [
      { name: 'Strip', nameAr: 'شريط', containsCount: 10 },
      { name: 'Tablet', nameAr: 'حبة', containsCount: 1 },
    ],
  },
  {
    id: 'single_unit',
    labelAr: 'وحدة مفردة فقط',
    labelEn: 'Single Unit Only',
    levels: [{ name: 'Unit', nameAr: 'وحدة', containsCount: 1 }],
  },
];

export const COMMON_UNIT_NAMES: { name: string; nameAr: string }[] = [
  { name: 'Carton', nameAr: 'كرتونة' },
  { name: 'Box', nameAr: 'علبة' },
  { name: 'Pack', nameAr: 'عبوة' },
  { name: 'Strip', nameAr: 'شريط' },
  { name: 'Blister', nameAr: 'بليستر' },
  { name: 'Tablet', nameAr: 'حبة' },
  { name: 'Capsule', nameAr: 'كبسولة' },
  { name: 'Ampoule', nameAr: 'أمبول' },
  { name: 'Vial', nameAr: 'فيال' },
  { name: 'Bottle', nameAr: 'زجاجة' },
  { name: 'Sachet', nameAr: 'كيس' },
  { name: 'Tube', nameAr: 'أنبوبة' },
  { name: 'Unit', nameAr: 'وحدة' },
];

export function makePackagingUnitId(name: string, index: number): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return slug ? `u-${slug}-${index}` : `u-level-${index}`;
}

export function getUnitDisplayName(
  unit: { name?: string; nameAr?: string },
  language: Language,
): string {
  if (language === 'ar') {
    const ar = unit.nameAr?.trim();
    if (ar) return ar;
    const known = COMMON_UNIT_NAMES.find(
      (u) => u.name.toLowerCase() === (unit.name ?? '').trim().toLowerCase(),
    );
    if (known) return known.nameAr;
  }
  return unit.name?.trim() || unit.nameAr?.trim() || (language === 'ar' ? 'وحدة' : 'Unit');
}

/**
 * Recomputes each level's `multiplier` (factor to the smallest base unit) bottom-up.
 * Input must be ordered largest -> smallest; smallest level always has containsCount = 1, multiplier = 1.
 */
export function recalculatePackagingMultipliers(
  units: PackagingUnitConfig[],
): NormalizedPackagingUnit[] {
  if (!Array.isArray(units) || units.length === 0) return [];
  const count = units.length;
  const multipliers = new Array<number>(count).fill(1);
  for (let i = count - 2; i >= 0; i--) {
    const rawContains = Math.round(Number(units[i]?.containsCount));
    const safeContains = Number.isFinite(rawContains) && rawContains >= 1 ? rawContains : 1;
    multipliers[i] = safeContains * multipliers[i + 1];
  }
  return units.map((u, idx) => {
    const isSmallest = idx === count - 1;
    const rawContains = Math.round(Number(u.containsCount));
    const safeContains = isSmallest
      ? 1
      : Number.isFinite(rawContains) && rawContains >= 1
        ? rawContains
        : Math.max(1, Math.round(multipliers[idx] / (multipliers[idx + 1] || 1)));
    const safeName = (u.name ?? '').trim();
    const safeNameAr = (u.nameAr ?? '').trim();
    return {
      id: (u.id ?? '').trim() || makePackagingUnitId(safeName || safeNameAr, idx),
      name: safeName,
      nameAr: safeNameAr,
      containsCount: safeContains,
      multiplier: multipliers[idx],
      barcode: (u.barcode ?? '').trim(),
      purchasePriceMinor: Math.max(0, Math.round(Number(u.purchasePriceMinor) || 0)),
      salePriceMinor: Math.max(0, Math.round(Number(u.salePriceMinor) || 0)),
      purchasePriceOverridden: Boolean(u.purchasePriceOverridden),
      salePriceOverridden: Boolean(u.salePriceOverridden),
      isSellable: u.isSellable !== false,
      isPurchasable: u.isPurchasable !== false,
    };
  });
}

/**
 * Creates a clean NormalizedPackagingUnit[] array from a preset, auto-calculating
 * smaller-unit purchase and selling prices from the top-level unit prices.
 */
export function buildUnitsFromPreset(
  preset: UnitPreset,
  topPurchaseMinor: number,
  topSaleMinor: number,
): NormalizedPackagingUnit[] {
  const base: PackagingUnitConfig[] = preset.levels.map((lvl, idx) => ({
    id: makePackagingUnitId(lvl.name, idx),
    name: lvl.name,
    nameAr: lvl.nameAr,
    containsCount: idx === preset.levels.length - 1 ? 1 : lvl.containsCount,
    multiplier: 1,
    barcode: '',
    purchasePriceMinor: idx === 0 ? Math.max(0, Math.round(topPurchaseMinor)) : 0,
    salePriceMinor: idx === 0 ? Math.max(0, Math.round(topSaleMinor)) : 0,
    purchasePriceOverridden: false,
    salePriceOverridden: false,
    isSellable: true,
    isPurchasable: true,
  }));
  const withMultipliers = recalculatePackagingMultipliers(base);
  return cascadeUnitPrices(withMultipliers, 0, 'both', true);
}

/**
 * Cascades purchase and/or selling prices downward from `sourceIndex` to smaller units
 * using exact integer minor-unit rounding (`Math.round`).
 *
 * When `forceOverwrite` is false (default), manually overridden units are strictly preserved.
 */
export function cascadeUnitPrices(
  units: PackagingUnitConfig[],
  sourceIndex: number,
  field: 'purchase' | 'sale' | 'both',
  forceOverwrite = false,
): NormalizedPackagingUnit[] {
  const norm = recalculatePackagingMultipliers(units);
  if (norm.length === 0 || sourceIndex < 0 || sourceIndex >= norm.length) return norm;
  const source = norm[sourceIndex];
  const srcMult = source.multiplier || 1;

  return norm.map((u, idx) => {
    if (idx === sourceIndex) return u;
    const ratio = u.multiplier / srcMult; // < 1 for smaller units, > 1 for larger units
    let nextPurchase = u.purchasePriceMinor;
    let nextSale = u.salePriceMinor;
    let nextPurchaseOverridden = u.purchasePriceOverridden;
    let nextSaleOverridden = u.salePriceOverridden;

    // Auto-cascade downward to smaller units, OR to all units when forceOverwrite = true
    const shouldUpdate = forceOverwrite || idx > sourceIndex;
    if (shouldUpdate && (field === 'purchase' || field === 'both')) {
      if (forceOverwrite || !u.purchasePriceOverridden) {
        nextPurchase = Math.max(0, Math.round(source.purchasePriceMinor * ratio));
        if (forceOverwrite) nextPurchaseOverridden = false;
      }
    }
    if (shouldUpdate && (field === 'sale' || field === 'both')) {
      if (forceOverwrite || !u.salePriceOverridden) {
        nextSale = Math.max(0, Math.round(source.salePriceMinor * ratio));
        if (forceOverwrite) nextSaleOverridden = false;
      }
    }

    return {
      ...u,
      purchasePriceMinor: nextPurchase,
      salePriceMinor: nextSale,
      purchasePriceOverridden: nextPurchaseOverridden,
      salePriceOverridden: nextSaleOverridden,
    };
  });
}

/**
 * Updates a single unit's manual price override and prevents future automatic overwriting.
 */
export function setManualUnitPrice(
  units: PackagingUnitConfig[],
  targetIndex: number,
  field: 'purchase' | 'sale',
  newMinor: number,
): NormalizedPackagingUnit[] {
  const safeMinor = Math.max(0, Math.round(Number(newMinor) || 0));
  const updated = units.map((u, idx) => {
    if (idx !== targetIndex) return u;
    return field === 'purchase'
      ? { ...u, purchasePriceMinor: safeMinor, purchasePriceOverridden: true }
      : { ...u, salePriceMinor: safeMinor, salePriceOverridden: true };
  });
  // Only cascade to smaller non-overridden children; never overwrite manually edited units
  return cascadeUnitPrices(updated, targetIndex, field, false);
}

/**
 * Computes profit amount (minor units), profit margin % (profit / sale), and markup % (profit / cost).
 */
export function computeUnitMargin(
  purchasePriceMinor: number,
  salePriceMinor: number,
): { profitMinor: number; marginPct: number; markupPct: number } {
  const cost = Math.max(0, Math.round(purchasePriceMinor));
  const sale = Math.max(0, Math.round(salePriceMinor));
  const profitMinor = sale - cost;
  const marginPct = sale > 0 ? Math.round((profitMinor / sale) * 10000) / 100 : 0;
  const markupPct = cost > 0 ? Math.round((profitMinor / cost) * 10000) / 100 : 0;
  return { profitMinor, marginPct, markupPct };
}

/**
 * Returns true if the product has multi-level packaging configured (2+ units or multiplier > 1).
 */
export function hasMultiLevelPackaging(product: Pick<Product, 'packageUnits'> | undefined): boolean {
  if (!product || !Array.isArray(product.packageUnits) || product.packageUnits.length === 0) return false;
  if (product.packageUnits.length > 1) return true;
  return (product.packageUnits[0]?.multiplier ?? 1) > 1;
}

/**
 * Returns normalized packaging units for a product (sorted largest -> smallest).
 * Legacy products without `packageUnits` safely fall back to a single base unit (multiplier = 1).
 */
export function getNormalizedProductUnits(
  product: Pick<Product, 'unit' | 'barcode' | 'costPriceMinor' | 'salePriceMinor' | 'packageUnits' | 'baseUnitName'>,
): NormalizedPackagingUnit[] {
  if (Array.isArray(product.packageUnits) && product.packageUnits.length > 0) {
    const sorted = [...product.packageUnits].sort((a, b) => (b.multiplier || 1) - (a.multiplier || 1));
    // Recompute containsCount safely if any legacy unit only stored multiplier
    const rebuilt: PackagingUnitConfig[] = sorted.map((u, idx) => {
      const next = sorted[idx + 1];
      const inferredContains =
        typeof u.containsCount === 'number' && u.containsCount >= 1
          ? Math.round(u.containsCount)
          : next && next.multiplier > 0
            ? Math.max(1, Math.round((u.multiplier || 1) / next.multiplier))
            : Math.max(1, Math.round(u.multiplier || 1));
      return {
        ...u,
        containsCount: idx === sorted.length - 1 ? 1 : inferredContains,
        purchasePriceMinor:
          typeof u.purchasePriceMinor === 'number'
            ? u.purchasePriceMinor
            : Math.round(product.costPriceMinor * (u.multiplier || 1)),
      };
    });
    const norm = recalculatePackagingMultipliers(rebuilt);
    // Ensure a base tracking unit (multiplier === 1) always exists as fallback for stock accuracy
    const hasBase = norm.some((u) => u.multiplier === 1);
    if (!hasBase) {
      const baseName = product.baseUnitName?.trim() || product.unit || 'Unit';
      norm.push({
        id: 'u-base',
        name: baseName,
        nameAr: getUnitDisplayName({ name: baseName }, 'ar'),
        containsCount: 1,
        multiplier: 1,
        barcode: product.barcode || '',
        purchasePriceMinor: Math.max(0, Math.round(product.costPriceMinor)),
        salePriceMinor: Math.max(0, Math.round(product.salePriceMinor)),
        purchasePriceOverridden: false,
        salePriceOverridden: false,
        isSellable: true,
        isPurchasable: true,
      });
    }
    return norm;
  }

  const baseName = product.baseUnitName?.trim() || product.unit || 'Unit';
  return [
    {
      id: 'u-base',
      name: baseName,
      nameAr: getUnitDisplayName({ name: baseName }, 'ar'),
      containsCount: 1,
      multiplier: 1,
      barcode: product.barcode || '',
      purchasePriceMinor: Math.max(0, Math.round(product.costPriceMinor)),
      salePriceMinor: Math.max(0, Math.round(product.salePriceMinor)),
      purchasePriceOverridden: false,
      salePriceOverridden: false,
      isSellable: true,
      isPurchasable: true,
    },
  ];
}

export function getAvailableUnitsForProduct(
  product: Pick<Product, 'unit' | 'barcode' | 'costPriceMinor' | 'salePriceMinor' | 'packageUnits' | 'baseUnitName'>,
  mode: 'sale' | 'purchase' | 'all' = 'all',
): NormalizedPackagingUnit[] {
  const all = getNormalizedProductUnits(product);
  if (mode === 'sale') {
    const filtered = all.filter((u) => u.isSellable);
    return filtered.length > 0 ? filtered : all;
  }
  if (mode === 'purchase') {
    const filtered = all.filter((u) => u.isPurchasable);
    return filtered.length > 0 ? filtered : all;
  }
  return all;
}

export function resolveProductDefaultUnit(
  product: Pick<
    Product,
    'unit' | 'barcode' | 'costPriceMinor' | 'salePriceMinor' | 'packageUnits' | 'baseUnitName' | 'defaultPurchaseUnitId' | 'defaultSaleUnitId'
  >,
  mode: 'sale' | 'purchase',
): NormalizedPackagingUnit {
  const available = getAvailableUnitsForProduct(product, mode);
  const preferredId = mode === 'purchase' ? product.defaultPurchaseUnitId : product.defaultSaleUnitId;
  if (preferredId) {
    const hit = available.find((u) => u.id === preferredId);
    if (hit) return hit;
  }
  // Default purchase to the largest unit; default sale to the largest unit (backward compatible)
  return available[0];
}

export function findProductUnit(
  product: Pick<Product, 'unit' | 'barcode' | 'costPriceMinor' | 'salePriceMinor' | 'packageUnits' | 'baseUnitName'>,
  unitId?: string | null,
  unitName?: string | null,
): NormalizedPackagingUnit | undefined {
  const all = getNormalizedProductUnits(product);
  if (unitId) {
    const byId = all.find((u) => u.id === unitId);
    if (byId) return byId;
  }
  if (unitName) {
    const needle = unitName.trim().toLowerCase();
    return all.find(
      (u) => u.name.trim().toLowerCase() === needle || u.nameAr.trim().toLowerCase() === needle,
    );
  }
  return undefined;
}

/** Converts a quantity expressed in a packaging unit into the smallest base stock-tracking unit. */
export function convertToBaseQty(unitQty: number, multiplier: number): number {
  const q = Math.trunc(Number(unitQty));
  const m = Math.max(1, Math.trunc(Number(multiplier) || 1));
  if (!Number.isFinite(q) || q <= 0) return 0;
  return q * m;
}

/** Returns how many whole units of `multiplier` fit into `baseQty`. */
export function getAvailableInUnit(baseQty: number, multiplier: number): number {
  const b = Math.max(0, Math.floor(Number(baseQty) || 0));
  const m = Math.max(1, Math.trunc(Number(multiplier) || 1));
  return Math.floor(b / m);
}

/**
 * Formats an internal base stock quantity into a clear hierarchical breakdown.
 * Example: 470 tablets (1 Carton = 5 Strips = 50 Tablets) ->
 *   AR: "9 كرتونة + 2 شريط + 0 حبة"
 *   EN: "9 Cartons + 2 Strips + 0 Tablets"
 */
export function formatStockBreakdown(
  baseQty: number,
  product: Pick<Product, 'unit' | 'barcode' | 'costPriceMinor' | 'salePriceMinor' | 'packageUnits' | 'baseUnitName'> | undefined,
  language: Language,
): string {
  const qty = Math.trunc(Number(baseQty) || 0);
  if (!product) return String(qty);
  const units = getNormalizedProductUnits(product);
  if (units.length <= 1) {
    return `${qty} ${getUnitDisplayName(units[0], language)}`;
  }

  const sign = qty < 0 ? '-' : '';
  let remaining = Math.abs(qty);
  const parts: string[] = [];

  for (const u of units) {
    const count = Math.floor(remaining / u.multiplier);
    remaining -= count * u.multiplier;
    const baseLabel = getUnitDisplayName(u, language);
    const label =
      language === 'en' && count !== 1 && !baseLabel.toLowerCase().endsWith('s')
        ? `${baseLabel}s`
        : baseLabel;
    parts.push(`${count} ${label}`);
  }

  return `${sign}${parts.join(' + ')}`;
}

/**
 * Builds the human-readable equivalence summary string for a product's packaging hierarchy.
 * Example: "1 Carton = 5 Strips = 50 Tablets" / "1 كرتونة = 5 شريط = 50 حبة"
 */
export function buildPackagingEquivalenceLabel(
  units: PackagingUnitConfig[],
  language: Language,
): string {
  const norm = recalculatePackagingMultipliers(units);
  if (norm.length === 0) return '';
  if (norm.length === 1) {
    return `1 ${getUnitDisplayName(norm[0], language)}`;
  }
  const topMultiplier = norm[0].multiplier;
  return norm
    .map((u) => {
      const count = topMultiplier / u.multiplier;
      const baseLabel = getUnitDisplayName(u, language);
      const label =
        language === 'en' && count !== 1 && !baseLabel.toLowerCase().endsWith('s')
          ? `${baseLabel}s`
          : baseLabel;
      return `${count} ${label}`;
    })
    .join(' = ');
}

/**
 * Exact integer minor-unit allocation of `totalMinor` across positive slice quantities.
 * Guarantees sum(result) === totalMinor with zero rounding drift.
 */
export function allocateMinorTotalAcrossSlices(
  totalMinor: number,
  sliceQtys: number[],
): number[] {
  const total = Math.round(totalMinor);
  const totalQty = sliceQtys.reduce((s, q) => s + q, 0);
  if (sliceQtys.length === 0) return [];
  if (totalQty <= 0) return sliceQtys.map(() => 0);
  const out: number[] = [];
  let allocated = 0;
  for (let i = 0; i < sliceQtys.length; i++) {
    if (i === sliceQtys.length - 1) {
      out.push(total - allocated);
    } else {
      const share = Math.round((total * sliceQtys[i]) / totalQty);
      out.push(share);
      allocated += share;
    }
  }
  return out;
}

export interface PackagingValidationResult {
  ok: boolean;
  errorAr?: string;
  errorEn?: string;
  normalized: NormalizedPackagingUnit[];
}

/**
 * Validates packaging unit definitions, positive conversion ratios, non-negative prices,
 * unique unit names within the medicine, and barcode uniqueness across all medicines in the org.
 */
export function validatePackagingUnits(
  rawUnits: PackagingUnitConfig[],
  orgProducts: Product[],
  orgId: string,
  primaryBarcode: string,
  currentProductId?: string,
): PackagingValidationResult {
  if (!rawUnits || rawUnits.length === 0) {
    return { ok: true, normalized: [] };
  }

  for (let i = 0; i < rawUnits.length; i++) {
    const u = rawUnits[i];
    if (!(u.name ?? '').trim() && !(u.nameAr ?? '').trim()) {
      return {
        ok: false,
        errorAr: `يرجى إدخال اسم وحدة التعبئة في الصف رقم ${i + 1}.`,
        errorEn: `Please enter a unit name for packaging level ${i + 1}.`,
        normalized: [],
      };
    }
    if (i < rawUnits.length - 1) {
      const c = Number(u.containsCount);
      if (!Number.isFinite(c) || !Number.isInteger(c) || c < 1) {
        return {
          ok: false,
          errorAr: `معامل التحويل يجب أن يكون عدداً صحيحاً أكبر من أو يساوي 1 (${u.nameAr || u.name}).`,
          errorEn: `Conversion quantity must be a whole number >= 1 (${u.name || u.nameAr}).`,
          normalized: [],
        };
      }
    }
    if ((u.purchasePriceMinor ?? 0) < 0 || u.salePriceMinor < 0) {
      return {
        ok: false,
        errorAr: `الأسعار لا يمكن أن تكون سالبة (${u.nameAr || u.name}).`,
        errorEn: `Prices cannot be negative (${u.name || u.nameAr}).`,
        normalized: [],
      };
    }
  }

  const normalized = recalculatePackagingMultipliers(rawUnits);

  // Check unique names inside the same medicine
  const seenNames = new Set<string>();
  for (const u of normalized) {
    const key = (u.name || u.nameAr).trim().toLowerCase();
    if (seenNames.has(key)) {
      return {
        ok: false,
        errorAr: `اسم الوحدة مكرر داخل نفس الدواء: ${u.nameAr || u.name}`,
        errorEn: `Duplicate packaging unit name within medicine: ${u.name || u.nameAr}`,
        normalized: [],
      };
    }
    seenNames.add(key);
  }

  // Check duplicate barcodes inside the same medicine (ignoring empty strings)
  const seenUnitBarcodes = new Set<string>();
  const primaryNeedle = primaryBarcode.trim().toLowerCase();
  for (const u of normalized) {
    const bc = u.barcode.trim().toLowerCase();
    if (!bc) continue;
    if (seenUnitBarcodes.has(bc)) {
      return {
        ok: false,
        errorAr: `الباركود (${u.barcode}) مكرر بين وحدات التعبئة لهذا الدواء.`,
        errorEn: `Barcode (${u.barcode}) is duplicated across packaging levels of this medicine.`,
        normalized: [],
      };
    }
    seenUnitBarcodes.add(bc);

    // Check conflicts against other products in the same organization
    const conflict = orgProducts.find((p) => {
      if (p.orgId !== orgId || p.id === currentProductId) return false;
      if (p.barcode && p.barcode.trim().toLowerCase() === bc) return true;
      if ((p.altBarcodes ?? []).some((ab) => ab.trim().toLowerCase() === bc)) return true;
      if ((p.packageUnits ?? []).some((pu) => pu.barcode && pu.barcode.trim().toLowerCase() === bc)) return true;
      return false;
    });
    if (conflict) {
      return {
        ok: false,
        errorAr: `الباركود (${u.barcode}) مستخدم مسبقاً للدواء: ${conflict.tradeNameAr}`,
        errorEn: `Barcode (${u.barcode}) is already assigned to ${conflict.tradeNameEn}`,
        normalized: [],
      };
    }
    // Allow a packaging unit barcode to match the product's own primary barcode, which is common for cartons
    void primaryNeedle;
  }

  return { ok: true, normalized };
}
