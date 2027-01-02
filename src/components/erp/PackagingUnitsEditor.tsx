import { useState } from 'react';
import { ChevronDown, ChevronUp, Layers, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { formatMoneyMinor } from '../../bridge/desktopBridge';
import {
  buildPackagingEquivalenceLabel,
  buildUnitsFromPreset,
  cascadeUnitPrices,
  COMMON_UNIT_NAMES,
  computeUnitMargin,
  getUnitDisplayName,
  makePackagingUnitId,
  PACKAGING_UNIT_PRESETS,
  recalculatePackagingMultipliers,
  setManualUnitPrice,
} from '../../store/packagingUnitsHelper';
import { Language, PackagingUnitConfig } from '../../types/erp';

interface PackagingUnitsEditorProps {
  language: Language;
  units: PackagingUnitConfig[];
  defaultPurchaseUnitId: string;
  defaultSaleUnitId: string;
  fallbackCostMinor: number;
  fallbackSaleMinor: number;
  onChangeUnits: (next: PackagingUnitConfig[]) => void;
  onChangeDefaultPurchaseUnitId: (id: string) => void;
  onChangeDefaultSaleUnitId: (id: string) => void;
  defaultExpanded?: boolean;
}

export function PackagingUnitsEditor({
  language,
  units,
  defaultPurchaseUnitId,
  defaultSaleUnitId,
  fallbackCostMinor,
  fallbackSaleMinor,
  onChangeUnits,
  onChangeDefaultPurchaseUnitId,
  onChangeDefaultSaleUnitId,
  defaultExpanded = false,
}: PackagingUnitsEditorProps) {
  const isAr = language === 'ar';
  const [expanded, setExpanded] = useState(defaultExpanded || units.length > 0);
  const [priceDrafts, setPriceDrafts] = useState<Record<string, string>>({});

  const normalized = recalculatePackagingMultipliers(units);
  const equivalence = buildPackagingEquivalenceLabel(normalized, language);
  const baseUnit = normalized[normalized.length - 1];

  const syncDefaults = (next: PackagingUnitConfig[]) => {
    if (next.length === 0) {
      onChangeDefaultPurchaseUnitId('');
      onChangeDefaultSaleUnitId('');
      return;
    }
    const ids = new Set(next.map((u) => u.id ?? ''));
    if (!defaultPurchaseUnitId || !ids.has(defaultPurchaseUnitId)) {
      onChangeDefaultPurchaseUnitId(next[0].id ?? '');
    }
    if (!defaultSaleUnitId || !ids.has(defaultSaleUnitId)) {
      onChangeDefaultSaleUnitId(next[0].id ?? '');
    }
  };

  const applyPreset = (presetId: string) => {
    const preset = PACKAGING_UNIT_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    const built = buildUnitsFromPreset(
      preset,
      Math.max(0, Math.round(fallbackCostMinor)),
      Math.max(0, Math.round(fallbackSaleMinor)),
    );
    setPriceDrafts({});
    onChangeUnits(built);
    onChangeDefaultPurchaseUnitId(built[0]?.id ?? '');
    onChangeDefaultSaleUnitId(built[0]?.id ?? '');
    setExpanded(true);
  };

  const handleAddLevel = () => {
    if (normalized.length === 0) {
      applyPreset('carton_strip_tablet');
      return;
    }
    // Insert a new smallest or intermediate level above the current smallest unit
    const nextIdx = normalized.length;
    const newUnit: PackagingUnitConfig = {
      id: makePackagingUnitId(`level-${nextIdx}`, Date.now() % 10000),
      name: nextIdx === 1 ? 'Strip' : 'Tablet',
      nameAr: nextIdx === 1 ? 'شريط' : 'حبة',
      containsCount: 1,
      multiplier: 1,
      barcode: '',
      purchasePriceMinor: 0,
      salePriceMinor: 0,
      purchasePriceOverridden: false,
      salePriceOverridden: false,
      isSellable: true,
      isPurchasable: true,
    };
    const updated = normalized.map((u, idx) =>
      idx === normalized.length - 1 ? { ...u, containsCount: Math.max(2, u.containsCount > 1 ? u.containsCount : 10) } : u,
    );
    const merged = cascadeUnitPrices([...updated, newUnit], 0, 'both', false);
    setPriceDrafts({});
    onChangeUnits(merged);
    syncDefaults(merged);
    setExpanded(true);
  };

  const handleRemoveLevel = (idx: number) => {
    const nextRaw = normalized.filter((_, i) => i !== idx);
    if (nextRaw.length === 0) {
      setPriceDrafts({});
      onChangeUnits([]);
      syncDefaults([]);
      return;
    }
    const recomputed = recalculatePackagingMultipliers(nextRaw);
    const cascaded = cascadeUnitPrices(recomputed, 0, 'both', false);
    setPriceDrafts({});
    onChangeUnits(cascaded);
    syncDefaults(cascaded);
  };

  const handleUnitMetaChange = (
    idx: number,
    patch: Partial<Pick<PackagingUnitConfig, 'name' | 'nameAr' | 'barcode' | 'isSellable' | 'isPurchasable'>>,
  ) => {
    const next = normalized.map((u, i) => (i === idx ? { ...u, ...patch } : u));
    onChangeUnits(next);
  };

  const handleContainsChange = (idx: number, raw: string) => {
    const val = Math.max(1, Math.round(Number(raw) || 1));
    const next = normalized.map((u, i) => (i === idx ? { ...u, containsCount: val } : u));
    // Recompute multipliers and cascade non-overridden child prices from the modified parent
    const recomputed = cascadeUnitPrices(next, idx, 'both', false);
    setPriceDrafts({});
    onChangeUnits(recomputed);
  };

  const handlePriceCommit = (idx: number, field: 'purchase' | 'sale', raw: string) => {
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed < 0) return;
    const minor = Math.round(parsed * 100);
    const next =
      idx === 0 && !normalized[idx][field === 'purchase' ? 'purchasePriceOverridden' : 'salePriceOverridden']
        ? cascadeUnitPrices(
            normalized.map((u, i) =>
              i === 0
                ? field === 'purchase'
                  ? { ...u, purchasePriceMinor: minor }
                  : { ...u, salePriceMinor: minor }
                : u,
            ),
            0,
            field,
            false,
          )
        : setManualUnitPrice(normalized, idx, field, minor);
    onChangeUnits(next);
  };

  const handleRecalculateAll = () => {
    if (normalized.length === 0) return;
    const next = cascadeUnitPrices(normalized, 0, 'both', true);
    setPriceDrafts({});
    onChangeUnits(next);
  };

  const draftKey = (id: string, field: 'purchase' | 'sale') => `${id}:${field}`;

  return (
    <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)]/50 overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="w-full px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-start hover:bg-[var(--surface-subtle)] transition-colors cursor-pointer"
      >
        <div className="flex items-center gap-2 min-w-0">
          <Layers className="w-4 h-4 text-[var(--accent)] shrink-0" />
          <span className="text-xs font-bold text-[var(--text-primary)]">
            {isAr ? 'وحدات التعبئة والبيع (Packaging and Sales Units)' : 'Packaging and Sales Units'}
          </span>
          {normalized.length > 0 && equivalence && (
            <span className="text-[11px] font-medium text-[var(--accent)] truncate">
              · {equivalence}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2 text-[11px] text-[var(--text-muted)] shrink-0">
          <span>
            {normalized.length === 0
              ? isAr
                ? 'اختياري (وحدة مفردة افتراضياً)'
                : 'Optional (single unit default)'
              : isAr
                ? `${normalized.length} مستويات`
                : `${normalized.length} levels`}
          </span>
          {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </div>
      </button>

      {expanded && (
        <div className="p-4 pt-3 border-t border-[var(--border-hairline)] space-y-4 bg-[var(--surface)] text-xs">
          {/* Presets row */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-semibold text-[var(--text-muted)] me-1">
                {isAr ? 'قوالب سريعة:' : 'Quick presets:'}
              </span>
              {PACKAGING_UNIT_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => applyPreset(preset.id)}
                  className="h-7 px-2.5 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] hover:border-[var(--accent)] hover:text-[var(--accent)] text-[11px] font-medium cursor-pointer transition-colors"
                >
                  {isAr ? preset.labelAr : preset.labelEn}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              {normalized.length > 1 && (
                <button
                  type="button"
                  onClick={handleRecalculateAll}
                  className="h-7 px-2.5 rounded-md border border-[var(--border-hairline)] hover:border-[var(--accent)] text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
                  title={
                    isAr
                      ? 'إعادة حساب أسعار الوحدات الأصغر من الوحدة الكبرى (يتجاوز التعديلات اليدوية)'
                      : 'Recalculate all smaller unit prices from the largest unit'
                  }
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>{isAr ? 'إعادة حساب الأسعار' : 'Recalculate Prices'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleAddLevel}
                className="h-7 px-2.5 rounded-md bg-[var(--accent)] text-white dark:text-[#0B1117] text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{isAr ? 'إضافة وحدة تعبئة' : 'Add Packaging Unit'}</span>
              </button>
            </div>
          </div>

          {normalized.length === 0 ? (
            <div className="rounded-md border border-dashed border-[var(--border-strong)] p-5 text-center text-[var(--text-muted)] space-y-1">
              <p className="font-medium text-[var(--text-secondary)]">
                {isAr
                  ? 'لم يتم تحديد وحدات تعبئة متعددة لهذا الدواء بعد.'
                  : 'No multi-level packaging units configured for this medicine yet.'}
              </p>
              <p className="text-[11px]">
                {isAr
                  ? 'اختر أحد القوالب السريعة أعلاه (مثل كرتونة ← شريط ← حبة) أو اضغط "إضافة وحدة تعبئة".'
                  : 'Pick a quick preset above (e.g. Carton → Strip → Tablet) or click "Add Packaging Unit".'}
              </p>
            </div>
          ) : (
            <>
              {/* Defaults selector row */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)]">
                <div className="space-y-1">
                  <div className="text-[11px] font-semibold text-[var(--text-muted)]">
                    {isAr ? 'وحدة جرد المخزون الأساسية (الأصغر)' : 'Base Inventory Unit (Smallest)'}
                  </div>
                  <div className="h-8 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface)] flex items-center font-semibold text-[var(--accent)]">
                    {baseUnit ? getUnitDisplayName(baseUnit, language) : '—'}
                  </div>
                </div>
                <label className="space-y-1">
                  <span className="text-[11px] font-semibold text-[var(--text-muted)]">
                    {isAr ? 'وحدة الشراء الافتراضية' : 'Default Purchase Unit'}
                  </span>
                  <select
                    value={defaultPurchaseUnitId || normalized[0]?.id || ''}
                    onChange={(e) => onChangeDefaultPurchaseUnitId(e.target.value)}
                    className="w-full h-8 px-2 rounded border border-[var(--border-hairline)] bg-[var(--surface)] font-medium"
                  >
                    {normalized.map((u) => (
                      <option key={u.id} value={u.id}>
                        {getUnitDisplayName(u, language)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] font-semibold text-[var(--text-muted)]">
                    {isAr ? 'وحدة البيع الافتراضية' : 'Default Selling Unit'}
                  </span>
                  <select
                    value={defaultSaleUnitId || normalized[0]?.id || ''}
                    onChange={(e) => onChangeDefaultSaleUnitId(e.target.value)}
                    className="w-full h-8 px-2 rounded border border-[var(--border-hairline)] bg-[var(--surface)] font-medium"
                  >
                    {normalized.map((u) => (
                      <option key={u.id} value={u.id}>
                        {getUnitDisplayName(u, language)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {/* Packaging hierarchy table */}
              <div className="overflow-x-auto rounded-lg border border-[var(--border-hairline)]">
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-[var(--text-muted)]">
                      <th className="py-2 px-2.5 text-start font-semibold min-w-[140px]">
                        {isAr ? 'وحدة التعبئة' : 'Packaging Unit'}
                      </th>
                      <th className="py-2 px-2.5 text-start font-semibold min-w-[130px]">
                        {isAr ? 'تحتوي على' : 'Contains'}
                      </th>
                      <th className="py-2 px-2.5 text-end font-semibold min-w-[125px]">
                        {isAr ? 'سعر الشراء (SDG)' : 'Purchase Price'}
                      </th>
                      <th className="py-2 px-2.5 text-end font-semibold min-w-[125px]">
                        {isAr ? 'سعر البيع (SDG)' : 'Selling Price'}
                      </th>
                      <th className="py-2 px-2.5 text-end font-semibold min-w-[90px]">
                        {isAr ? 'الربح / الهامش' : 'Profit / Margin'}
                      </th>
                      <th className="py-2 px-2.5 text-start font-semibold min-w-[130px]">
                        {isAr ? 'باركود الوحدة' : 'Unit Barcode'}
                      </th>
                      <th className="py-2 px-2.5 text-center font-semibold min-w-[90px]">
                        {isAr ? 'بيع / شراء' : 'Sell / Buy'}
                      </th>
                      <th className="py-2 px-2 text-end w-[1%]" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-hairline)]">
                    {normalized.map((u, idx) => {
                      const nextUnit = normalized[idx + 1];
                      const isSmallest = idx === normalized.length - 1;
                      const margin = computeUnitMargin(u.purchasePriceMinor, u.salePriceMinor);
                      const pKey = draftKey(u.id, 'purchase');
                      const sKey = draftKey(u.id, 'sale');
                      const purchaseVal =
                        priceDrafts[pKey] !== undefined
                          ? priceDrafts[pKey]
                          : u.purchasePriceMinor > 0
                            ? (u.purchasePriceMinor / 100).toFixed(2)
                            : '';
                      const saleVal =
                        priceDrafts[sKey] !== undefined
                          ? priceDrafts[sKey]
                          : u.salePriceMinor > 0
                            ? (u.salePriceMinor / 100).toFixed(2)
                            : '';

                      return (
                        <tr key={u.id} className="align-top hover:bg-[var(--surface-subtle)]/40">
                          <td className="py-2 px-2.5 space-y-1">
                            <div className="flex items-center gap-1">
                              <input
                                list={`unit-names-ar-${idx}`}
                                value={u.nameAr}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  const preset = COMMON_UNIT_NAMES.find((n) => n.nameAr === val);
                                  handleUnitMetaChange(idx, {
                                    nameAr: val,
                                    ...(preset ? { name: preset.name } : !u.name ? { name: val } : {}),
                                  });
                                }}
                                placeholder={isAr ? 'مثال: كرتونة' : 'Arabic name'}
                                className="h-8 w-full px-2 rounded border border-[var(--border-hairline)] bg-[var(--surface)] font-semibold"
                              />
                              <datalist id={`unit-names-ar-${idx}`}>
                                {COMMON_UNIT_NAMES.map((n) => (
                                  <option key={n.name} value={n.nameAr} />
                                ))}
                              </datalist>
                            </div>
                            <input
                              value={u.name}
                              onChange={(e) => handleUnitMetaChange(idx, { name: e.target.value })}
                              placeholder={isAr ? 'English (e.g. Carton)' : 'English name'}
                              dir="ltr"
                              className="h-7 w-full px-2 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-[11px] font-mono text-[var(--text-secondary)]"
                            />
                          </td>

                          <td className="py-2 px-2.5 space-y-1">
                            {isSmallest ? (
                              <div className="h-8 px-2 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] flex items-center text-[11px] font-semibold text-[var(--accent)]">
                                {isAr ? '1 وحدة (أساسية)' : '1 Unit (Base)'}
                              </div>
                            ) : (
                              <div className="flex items-center gap-1.5">
                                <input
                                  type="number"
                                  min={1}
                                  step={1}
                                  value={u.containsCount}
                                  onChange={(e) => handleContainsChange(idx, e.target.value)}
                                  dir="ltr"
                                  aria-label={isAr ? 'عدد الوحدات الأصغر' : 'Contains count'}
                                  className="h-8 w-16 px-2 rounded border border-[var(--border-hairline)] bg-[var(--surface)] font-mono text-center font-bold"
                                />
                                <span className="text-[11px] text-[var(--text-secondary)] whitespace-nowrap">
                                  {nextUnit ? getUnitDisplayName(nextUnit, language) : ''}
                                </span>
                              </div>
                            )}
                            {!isSmallest && (
                              <div className="text-[10px] font-mono text-[var(--text-muted)]" dir="ltr">
                                = {u.multiplier} {baseUnit ? getUnitDisplayName(baseUnit, language) : ''}
                              </div>
                            )}
                          </td>

                          <td className="py-2 px-2.5 space-y-1 text-end">
                            <input
                              type="number"
                              min={0}
                              step="0.01"
                              value={purchaseVal}
                              onChange={(e) => {
                                const raw = e.target.value;
                                setPriceDrafts((prev) => ({ ...prev, [pKey]: raw }));
                                if (raw !== '') handlePriceCommit(idx, 'purchase', raw);
                              }}
                              onBlur={() => {
                                setPriceDrafts((prev) => {
                                  const next = { ...prev };
                                  delete next[pKey];
                                  return next;
                                });
                              }}
                              placeholder="0.00"
                              dir="ltr"
                              className="h-8 w-full px-2 rounded border border-[var(--border-hairline)] bg-[var(--surface)] font-mono text-end"
                            />
                            {u.purchasePriceOverridden && idx > 0 && (
                              <div className="text-[10px] font-medium text-[#D97706]">
                                {isAr ? 'تعديل يدوي' : 'Manual override'}
                              </div>
                            )}
                          </td>

                          <td className="py-2 px-2.5 space-y-1 text-end">
                            <input
                              type="number"
                              min={0}
                              step="0.01"
                              value={saleVal}
                              onChange={(e) => {
                                const raw = e.target.value;
                                setPriceDrafts((prev) => ({ ...prev, [sKey]: raw }));
                                if (raw !== '') handlePriceCommit(idx, 'sale', raw);
                              }}
                              onBlur={() => {
                                setPriceDrafts((prev) => {
                                  const next = { ...prev };
                                  delete next[sKey];
                                  return next;
                                });
                              }}
                              placeholder="0.00"
                              dir="ltr"
                              className="h-8 w-full px-2 rounded border border-[var(--border-hairline)] bg-[var(--surface)] font-mono text-end font-semibold"
                            />
                            {u.salePriceOverridden && idx > 0 && (
                              <div className="text-[10px] font-medium text-[#D97706]">
                                {isAr ? 'تعديل يدوي' : 'Manual override'}
                              </div>
                            )}
                          </td>

                          <td className="py-2 px-2.5 text-end font-mono tabular-nums whitespace-nowrap" dir="ltr">
                            <div
                              className={`font-semibold ${
                                margin.profitMinor < 0
                                  ? 'text-[#DC2626]'
                                  : margin.profitMinor > 0
                                    ? 'text-[#16A34A]'
                                    : 'text-[var(--text-muted)]'
                              }`}
                            >
                              {formatMoneyMinor(margin.profitMinor)}
                            </div>
                            <div className="text-[10px] text-[var(--text-muted)]">
                              {margin.marginPct.toFixed(1)}%
                            </div>
                          </td>

                          <td className="py-2 px-2.5">
                            <input
                              value={u.barcode}
                              onChange={(e) => handleUnitMetaChange(idx, { barcode: e.target.value })}
                              placeholder={isAr ? 'اختياري' : 'Optional'}
                              dir="ltr"
                              className="h-8 w-full px-2 rounded border border-[var(--border-hairline)] bg-[var(--surface)] font-mono text-[11px]"
                            />
                          </td>

                          <td className="py-2 px-2.5 text-center">
                            <div className="inline-flex items-center gap-2 pt-1.5">
                              <label className="inline-flex items-center gap-1 cursor-pointer" title={isAr ? 'متاح للبيع' : 'Sellable in POS'}>
                                <input
                                  type="checkbox"
                                  checked={u.isSellable}
                                  onChange={(e) => handleUnitMetaChange(idx, { isSellable: e.target.checked })}
                                  className="accent-[var(--accent)]"
                                />
                                <span className="text-[10px] text-[var(--text-muted)]">{isAr ? 'بيع' : 'S'}</span>
                              </label>
                              <label className="inline-flex items-center gap-1 cursor-pointer" title={isAr ? 'متاح للشراء' : 'Purchasable'}>
                                <input
                                  type="checkbox"
                                  checked={u.isPurchasable}
                                  onChange={(e) => handleUnitMetaChange(idx, { isPurchasable: e.target.checked })}
                                  className="accent-[var(--accent)]"
                                />
                                <span className="text-[10px] text-[var(--text-muted)]">{isAr ? 'شراء' : 'P'}</span>
                              </label>
                            </div>
                          </td>

                          <td className="py-2 px-2 text-end">
                            <button
                              type="button"
                              onClick={() => handleRemoveLevel(idx)}
                              aria-label={isAr ? 'حذف مستوى التعبئة' : 'Remove packaging level'}
                              className="h-8 w-8 rounded text-[var(--text-muted)] hover:text-[#DC2626] hover:bg-[#DC2626]/10 inline-flex items-center justify-center cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Equivalence summary strip */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--accent)]/25 bg-[var(--accent-soft)]/50 px-3 py-2 text-[11px]">
                <div className="font-semibold text-[var(--text-primary)]">
                  {isAr ? 'معادلة التحويل التلقائية: ' : 'Conversion hierarchy: '}
                  <span className="text-[var(--accent)] font-mono">{equivalence}</span>
                </div>
                <div className="text-[var(--text-secondary)]">
                  {isAr
                    ? 'تُحسب الأسعار الأصغر تلقائياً ويمكنك تعديل أي وحدة يدوياً دون أن يُعاد الكتابة عليها.'
                    : 'Smaller unit prices auto-calculate; manually overridden prices are protected.'}
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
