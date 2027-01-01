import { useState } from 'react';
import { CheckCircle2, Minus, Plus, RotateCcw, Shield, Type } from 'lucide-react';
import {
  FONT_SCALE_DEFAULT,
  FONT_SCALE_MAX,
  FONT_SCALE_MIN,
  FONT_SCALE_STEP,
  FONT_SIZE_PRESETS,
  FontScalePreference,
  formatFontScalePercent,
  normalizeFontScale,
  resolveFontSizePreset,
  stepFontScale,
} from '../../store/fontScaleStore';
import { Language } from '../../types/erp';

interface FontSizeSettingsCardProps {
  language: Language;
  preference: FontScalePreference;
  adminDefaultScale: number;
  isSystemAdmin: boolean;
  canManageDefault: boolean;
  onChangeScale: (scale: number) => void;
  onSaveAsAdminDefault: (scale: number) => void;
  onResetToAdminDefault: () => void;
}

export function FontSizeSettingsCard({
  language,
  preference,
  adminDefaultScale,
  isSystemAdmin,
  canManageDefault,
  onChangeScale,
  onSaveAsAdminDefault,
  onResetToAdminDefault,
}: FontSizeSettingsCardProps) {
  const isAr = language === 'ar';
  const [notice, setNotice] = useState<string | null>(null);
  const currentScale = normalizeFontScale(preference.scale);
  const activePreset = resolveFontSizePreset(currentScale);
  const pctLabel = formatFontScalePercent(currentScale);

  const showNotice = (text: string) => {
    setNotice(text);
    setTimeout(() => setNotice((prev) => (prev === text ? null : prev)), 3500);
  };

  return (
    <section className="surface-panel rounded-lg p-5 space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border-hairline)] pb-3.5">
        <div className="space-y-1">
          <h2 className="text-base font-bold flex items-center gap-2">
            <Type className="w-4 h-4 text-[var(--accent)] shrink-0" />
            <span>{isAr ? 'حجم الخط في كامل النظام' : 'Global Font Size'}</span>
          </h2>
          <p className="text-xs text-[var(--text-secondary)]">
            {isAr
              ? 'يتحكم هذا الإعداد في حجم النصوص عبر جميع الشاشات والجداول والنماذج والفواتير فوراً مع الحفاظ على التسلسل البصري وحجم الأيقونات.'
              : 'Controls text scale across every screen, table, form, dialog, and invoice preview immediately while preserving visual hierarchy and icon sizes.'}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span
            className="px-2.5 py-1 rounded border border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent)] font-mono font-bold text-xs tabular-nums"
            dir="ltr"
          >
            {pctLabel}
          </span>
          <span className="text-[11px] text-[var(--text-muted)]">
            {activePreset === 'custom'
              ? isAr ? 'مخصص' : 'Custom'
              : isAr
                ? FONT_SIZE_PRESETS.find((p) => p.id === activePreset)?.labelAr
                : FONT_SIZE_PRESETS.find((p) => p.id === activePreset)?.labelEn}
          </span>
        </div>
      </div>

      {/* Predefined Levels */}
      <div className="space-y-2">
        <div className="text-xs font-semibold text-[var(--text-secondary)]">
          {isAr ? 'المستويات الجاهزة' : 'Preset Levels'}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {FONT_SIZE_PRESETS.map((preset) => {
            const selected = activePreset === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                aria-pressed={selected}
                onClick={() => onChangeScale(preset.scale)}
                className={`p-3 rounded-lg border text-start transition-colors cursor-pointer space-y-1 ${
                  selected
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                    : 'border-[var(--border-hairline)] bg-[var(--surface-subtle)] hover:border-[var(--border-strong)]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className={`text-xs font-bold ${selected ? 'text-[var(--accent)]' : 'text-[var(--text-primary)]'}`}>
                    {isAr ? preset.labelAr : preset.labelEn}
                  </span>
                  <span className="font-mono text-[11px] text-[var(--text-muted)] tabular-nums" dir="ltr">
                    {formatFontScalePercent(preset.scale)}
                  </span>
                </div>
                <p className="text-[11px] text-[var(--text-muted)] leading-snug">
                  {isAr ? preset.descAr : preset.descEn}
                </p>
              </button>
            );
          })}
        </div>
      </div>

      {/* Slider + +/-/Default Controls */}
      <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label htmlFor="global-font-scale-slider" className="text-xs font-semibold text-[var(--text-primary)]">
            {isAr ? 'ضبط دقيق لحجم الخط (80% – 150% بخطوات 5%)' : 'Precise Adjustment (80% – 150%, 5% steps)'}
          </label>
          <span className="text-[11px] text-[var(--text-muted)] font-mono" dir="ltr">
            --app-font-scale: {currentScale.toFixed(2)}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => onChangeScale(stepFontScale(currentScale, 'dec'))}
            disabled={currentScale <= FONT_SCALE_MIN}
            aria-label={isAr ? 'تصغير حجم الخط' : 'Decrease font size'}
            className="h-9 px-3 rounded-md border border-[var(--border-hairline)] bg-[var(--surface)] hover:bg-[var(--canvas)] disabled:opacity-40 text-xs font-bold flex items-center gap-1 cursor-pointer shrink-0"
          >
            <Minus className="w-3.5 h-3.5" />
            <span>A-</span>
          </button>

          <input
            id="global-font-scale-slider"
            type="range"
            min={FONT_SCALE_MIN}
            max={FONT_SCALE_MAX}
            step={FONT_SCALE_STEP}
            value={currentScale}
            onChange={(e) => onChangeScale(Number(e.target.value))}
            className="flex-1 min-w-[160px] accent-[var(--accent)] cursor-pointer"
            dir="ltr"
          />

          <button
            type="button"
            onClick={() => onChangeScale(stepFontScale(currentScale, 'inc'))}
            disabled={currentScale >= FONT_SCALE_MAX}
            aria-label={isAr ? 'تكبير حجم الخط' : 'Increase font size'}
            className="h-9 px-3 rounded-md border border-[var(--border-hairline)] bg-[var(--surface)] hover:bg-[var(--canvas)] disabled:opacity-40 text-xs font-bold flex items-center gap-1 cursor-pointer shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>A+</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onChangeScale(FONT_SCALE_DEFAULT);
              showNotice(isAr ? 'تمت استعادة الحجم الافتراضي (100%).' : 'Restored default font size (100%).');
            }}
            className="h-9 px-3 rounded-md border border-[var(--border-hairline)] bg-[var(--surface)] hover:bg-[var(--canvas)] text-xs font-semibold flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{isAr ? 'الافتراضي (100%)' : 'Default (100%)'}</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)] pt-1">
          <span>
            {preference.source === 'user'
              ? isAr
                ? `تفضيل شخصي محفوظ لحسابك الحالي (الافتراضي العام: ${formatFontScalePercent(adminDefaultScale)}).`
                : `Saved as your personal preference (global default: ${formatFontScalePercent(adminDefaultScale)}).`
              : preference.source === 'admin_default'
                ? isAr
                  ? `يطبق الحجم الافتراضي المعتمد من مدير النظام (${formatFontScalePercent(adminDefaultScale)}).`
                  : `Using administrator global default (${formatFontScalePercent(adminDefaultScale)}).`
                : isAr
                  ? 'يطبق الحجم القياسي للنظام (100%). يُحفظ تلقائياً ولا يتغير عند التبديل بين الفاتح والداكن.'
                  : 'Using system default (100%). Persists automatically and survives Light/Dark switching.'}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {preference.source === 'user' && (
              <button
                type="button"
                onClick={() => {
                  onResetToAdminDefault();
                  showNotice(isAr ? 'تمت العودة للحجم الافتراضي للنظام.' : 'Reverted to global default.');
                }}
                className="text-[var(--accent)] hover:underline font-semibold cursor-pointer"
              >
                {isAr ? 'استخدام الافتراضي العام' : 'Use global default'}
              </button>
            )}
            {(isSystemAdmin || canManageDefault) && (
              <button
                type="button"
                onClick={() => {
                  onSaveAsAdminDefault(currentScale);
                  showNotice(
                    isAr
                      ? `تم اعتماد ${pctLabel} كحجم افتراضي لجميع المستخدمين الجدد.`
                      : `Saved ${pctLabel} as global default for all users.`,
                  );
                }}
                className="h-7 px-2.5 rounded border border-[var(--accent)] text-[var(--accent)] hover:bg-[var(--accent-soft)] text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <Shield className="w-3 h-3" />
                <span>{isAr ? 'تعيين كافتراضي للمستخدمين' : 'Set as Global Default'}</span>
              </button>
            )}
          </div>
        </div>
        {notice && (
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#16A34A] dark:text-[#4ADE80]">
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>{notice}</span>
          </div>
        )}
      </div>

      {/* Live Bilingual Hierarchy Preview */}
      <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface)] p-4 space-y-4">
        <div className="flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] pb-2">
          <span className="text-xs font-bold text-[var(--text-secondary)]">
            {isAr ? 'معاينة مباشرة للتسلسل البصري (عربي / إنجليزي)' : 'Live Typography Hierarchy Preview (Arabic / English)'}
          </span>
          <span className="text-[11px] text-[var(--text-muted)] font-mono" dir="ltr">
            {pctLabel}
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Arabic RTL Preview */}
          <div dir="rtl" className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] p-4 space-y-2.5">
            <div className="text-lg font-bold text-[var(--text-primary)]">
              عنوان الصفحة: لوحة المبيعات والصيدلية
            </div>
            <div className="text-sm font-semibold text-[var(--text-secondary)]">
              عنوان القسم: ملخص الفواتير والتحصيل اليومي
            </div>
            <div className="flex flex-wrap items-baseline justify-between gap-2 py-2 border-y border-[var(--border-hairline)]">
              <span className="text-xs text-[var(--text-muted)]">صافي المبيعات (SDG)</span>
              <span className="text-xl font-bold font-mono tabular-nums text-[var(--accent)]" dir="ltr">
                125,400.00 SDG
              </span>
            </div>
            <div className="space-y-1">
              <div className="text-[11px] font-semibold text-[var(--text-secondary)]">تسمية الحقل: اسم الدواء التجاري *</div>
              <div className="px-3 py-1.5 rounded border border-[var(--border-hairline)] bg-[var(--surface)] text-xs text-[var(--text-primary)]">
                أموكسيسيلين 500 ملغ — شريط 10 كبسولات
              </div>
            </div>
          </div>

          {/* English LTR Preview */}
          <div dir="ltr" className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] p-4 space-y-2.5">
            <div className="text-lg font-bold text-[var(--text-primary)]">
              Page Title: Pharmacy Sales Dashboard
            </div>
            <div className="text-sm font-semibold text-[var(--text-secondary)]">
              Section Heading: Daily Invoices & Reconciliation
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-b border-[var(--border-hairline)] text-[var(--text-muted)]">
                    <th className="py-1.5 text-start font-semibold">Medicine</th>
                    <th className="py-1.5 text-end font-semibold">Qty</th>
                    <th className="py-1.5 text-end font-semibold">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-hairline)]">
                  <tr>
                    <td className="py-1.5 font-medium">Amoxicillin 500mg</td>
                    <td className="py-1.5 text-end font-mono tabular-nums">4</td>
                    <td className="py-1.5 text-end font-mono font-bold tabular-nums text-[var(--accent)]">12,800.00</td>
                  </tr>
                  <tr>
                    <td className="py-1.5 font-medium">Paracetamol Syrup</td>
                    <td className="py-1.5 text-end font-mono tabular-nums">2</td>
                    <td className="py-1.5 text-end font-mono font-bold tabular-nums text-[var(--accent)]">4,200.00</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
