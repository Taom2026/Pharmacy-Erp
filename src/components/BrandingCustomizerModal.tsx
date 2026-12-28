import { useEffect, useRef, useState } from 'react';
import { Check, Image as ImageIcon, Lock, Palette, RotateCcw, Trash2, Upload, X } from 'lucide-react';
import {
  ACCENT_PRESETS,
  DEFAULT_BRANDING,
  LOGO_PRESETS,
  LoginBackdropStyle,
  PharmacyBranding,
  resolveBrandName,
  SYSTEM_BRAND,
  validateAndReadLogoFile,
} from '../store/brandingStore';
import { Language, Organization } from '../types/erp';
import { BrandLogo } from './BrandLogo';

interface BrandingCustomizerModalProps {
  open: boolean;
  language: Language;
  branding: PharmacyBranding;
  activeOrg: Organization | undefined;
  onClose: () => void;
  onSave: (next: PharmacyBranding) => void;
}

export function BrandingCustomizerModal({
  open,
  language,
  branding,
  activeOrg,
  onClose,
  onSave,
}: BrandingCustomizerModalProps) {
  const isAr = language === 'ar';
  const [draft, setDraft] = useState<PharmacyBranding>(branding);
  const [tab, setTab] = useState<'identity' | 'appearance'>('identity');
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setDraft(branding);
      setUploadError(null);
      setTab('identity');
    }
  }, [open, branding]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const previewAccent =
    ACCENT_PRESETS.find((a) => a.id === draft.accentPreset) ?? ACCENT_PRESETS[0];
  const previewName = resolveBrandName(draft, activeOrg, language);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadError(null);
    const res = await validateAndReadLogoFile(file);
    if (!res.ok) {
      setUploadError(isAr ? res.errorAr : res.errorEn);
      return;
    }
    setDraft((prev) => ({ ...prev, logoDataUrl: res.dataUrl }));
  };

  const backdropOptions: { id: LoginBackdropStyle; labelAr: string; labelEn: string; descAr: string; descEn: string }[] = [
    {
      id: 'photo',
      labelAr: 'صورة معمارية',
      labelEn: 'Editorial Photo',
      descAr: 'خلفية صيدلية عصرية مع تظليل تباين عالٍ',
      descEn: 'Modern pharmacy interior with contrast scrim',
    },
    {
      id: 'gradient',
      labelAr: 'تدرج لوني هادئ',
      labelEn: 'Brand Gradient',
      descAr: 'خلفية متدرجة متناغمة مع لون الهوية المختار',
      descEn: 'Architectural gradient tinted to your accent',
    },
    {
      id: 'minimal',
      labelAr: 'سطح سريري نقي',
      labelEn: 'Minimal Surface',
      descAr: 'مظهر مكتبي هادئ بدون صور أو تدرجات',
      descEn: 'Quiet desktop slate/white panel',
    },
  ];

  return (
    <div
      className="no-print fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="branding-customizer-title"
      onClick={onClose}
    >
      <div
        className="surface-panel rounded-xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-[var(--border-hairline)] flex items-center justify-between gap-4">
          <div>
            <h2 id="branding-customizer-title" className="text-base font-bold text-[var(--text-primary)]">
              {isAr ? 'تخصيص هوية الصيدلية وشاشة الدخول' : 'Customize Pharmacy Identity & Login'}
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              {isAr
                ? 'أضف شعار الصيدلية، اسم المؤسسة، الرسالة الترحيبية ولون الهوية.'
                : 'Configure your pharmacy logo, organization name, welcome message, and theme accent.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isAr ? 'إغلاق' : 'Close'}
            className="h-8 w-8 rounded-lg border border-[var(--border-hairline)] flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Live Identity Preview Strip */}
        <div
          className="px-6 py-4 border-b border-[var(--border-hairline)] flex items-center justify-between gap-4"
          style={{
            background: `linear-gradient(135deg, ${previewAccent.light.accent} 0%, ${previewAccent.light.hover} 100%)`,
          }}
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <BrandLogo branding={draft} size="lg" inverted alt={previewName} />
            <div className="min-w-0 text-white">
              <div className="text-base font-bold truncate">{previewName}</div>
              <div className="text-xs text-white/85 truncate">
                {isAr ? draft.welcomeTitleAr : draft.welcomeTitleEn}
              </div>
            </div>
          </div>
          <span className="text-xs text-white/80 whitespace-nowrap shrink-0">
            {isAr ? 'معاينة فورية' : 'Live preview'}
          </span>
        </div>

        {/* Segmented Tabs */}
        <div className="px-6 pt-4">
          <div className="flex items-center gap-1 p-1 bg-[var(--surface-subtle)] border border-[var(--border-hairline)] rounded-lg w-fit">
            <button
              type="button"
              onClick={() => setTab('identity')}
              className={`h-8 px-3.5 rounded-md text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                tab === 'identity'
                  ? 'bg-[var(--surface)] text-[var(--accent)] font-semibold shadow-sm'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <ImageIcon className="w-3.5 h-3.5" />
              <span>{isAr ? 'الشعار والاسم' : 'Logo & Identity'}</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('appearance')}
              className={`h-8 px-3.5 rounded-md text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                tab === 'appearance'
                  ? 'bg-[var(--surface)] text-[var(--accent)] font-semibold shadow-sm'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Palette className="w-3.5 h-3.5" />
              <span>{isAr ? 'الألوان والخلفية' : 'Colors & Backdrop'}</span>
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {tab === 'identity' ? (
            <>
              {/* Immutable unified system name */}
              <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)]">
                <div className="space-y-0.5 min-w-0">
                  <div className="text-[11px] font-medium text-[var(--text-muted)]">
                    {isAr ? 'اسم النظام الموحد (ثابت ولا يمكن تغييره)' : 'Unified System Name (immutable)'}
                  </div>
                  <div className="text-sm font-bold text-[var(--text-primary)]" dir="ltr">
                    {SYSTEM_BRAND.name}
                  </div>
                </div>
                <Lock className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
              </div>

              {/* Logo upload & preset selector */}
              <div className="space-y-3">
                <div className="text-xs font-semibold text-[var(--text-secondary)]">
                  {isAr ? 'شعار الصيدلية / المؤسسة (صلاحية مدير النظام)' : 'Pharmacy / Organization Logo (Admin Only)'}
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <BrandLogo branding={draft} size="lg" alt={previewName} />
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="h-9 px-3.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white dark:text-[#0B1117] text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>{draft.logoDataUrl ? (isAr ? 'تغيير الشعار' : 'Replace Logo') : (isAr ? 'رفع شعار' : 'Upload Logo')}</span>
                    </button>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      onChange={handleFileChange}
                      className="sr-only"
                    />
                    {draft.logoDataUrl && (
                      <button
                        type="button"
                        onClick={() => {
                          setDraft((prev) => ({ ...prev, logoDataUrl: null }));
                          setUploadError(null);
                        }}
                        className="h-9 px-3 rounded-lg border border-[#DC2626]/40 text-[#DC2626] text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap hover:bg-[#DC2626]/5"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>{isAr ? 'حذف الشعار' : 'Remove'}</span>
                      </button>
                    )}
                  </div>
                </div>
                <p className="text-xs text-[var(--text-muted)]">
                  {isAr
                    ? 'يدعم PNG أو JPEG أو WebP أو GIF بحد أقصى 512 كيلوبايت (خلفية شفافة مفضلة).'
                    : 'Supports PNG, JPEG, WebP, or GIF up to 512 KB (transparent background recommended).'}
                </p>
                {uploadError && (
                  <p className="text-xs font-medium text-[#DC2626] dark:text-[#EF4444]">
                    {uploadError}
                  </p>
                )}

                <div className="pt-1 space-y-2">
                  <div className="text-xs text-[var(--text-muted)]">
                    {isAr ? 'أو اختر أيقونة احترافية جاهزة:' : 'Or choose a built-in pharmacy emblem:'}
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {LOGO_PRESETS.map((preset) => {
                      const active = !draft.logoDataUrl && draft.logoPreset === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() =>
                            setDraft((prev) => ({ ...prev, logoDataUrl: null, logoPreset: preset.id }))
                          }
                          className={`p-2.5 rounded-lg border text-xs flex flex-col items-center gap-2 cursor-pointer transition-colors ${
                            active
                              ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
                              : 'border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                          }`}
                        >
                          <BrandLogo presetOverride={preset.id} size="md" alt={isAr ? preset.labelAr : preset.labelEn} />
                          <span className="whitespace-nowrap">{isAr ? preset.labelAr : preset.labelEn}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="border-t border-[var(--border-hairline)] pt-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[var(--text-secondary)]">
                    {isAr ? 'اسم الصيدلية / المؤسسة (عربي)' : 'Pharmacy / Org Name (Arabic)'}
                  </label>
                  <input
                    type="text"
                    maxLength={80}
                    dir="rtl"
                    value={draft.customNameAr}
                    onChange={(e) => setDraft((prev) => ({ ...prev, customNameAr: e.target.value }))}
                    placeholder={activeOrg?.nameAr ?? (isAr ? 'يستخدم اسم المؤسسة المختارة تلقائياً' : 'Uses selected org name')}
                    className="w-full h-10 px-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-sm text-[var(--text-primary)]"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[var(--text-secondary)]">
                    {isAr ? 'اسم الصيدلية / المؤسسة (إنجليزي)' : 'Pharmacy / Org Name (English)'}
                  </label>
                  <input
                    type="text"
                    maxLength={80}
                    dir="ltr"
                    value={draft.customNameEn}
                    onChange={(e) => setDraft((prev) => ({ ...prev, customNameEn: e.target.value }))}
                    placeholder={activeOrg?.nameEn ?? 'Uses selected org name'}
                    className="w-full h-10 px-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-sm text-[var(--text-primary)]"
                  />
                </div>
              </div>

              {/* Unified printed document identity fields */}
              <div className="border-t border-[var(--border-hairline)] pt-4 space-y-3">
                <div className="text-xs font-semibold text-[var(--text-secondary)]">
                  {isAr ? 'بيانات هوية الصيدلية على الفواتير وكشوف الحساب الشهرية' : 'Pharmacy Identity for Invoices & Monthly Statements'}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="block text-[11px] font-medium text-[var(--text-muted)]">
                      {isAr ? 'العنوان (عربي)' : 'Address (Arabic)'}
                    </label>
                    <input
                      type="text"
                      maxLength={160}
                      dir="rtl"
                      value={draft.addressAr ?? ''}
                      onChange={(e) => setDraft((prev) => ({ ...prev, addressAr: e.target.value }))}
                      placeholder={isAr ? 'المدينة / الشارع / المبنى' : 'City / Street'}
                      className="w-full h-9 px-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-[11px] font-medium text-[var(--text-muted)]">
                      {isAr ? 'العنوان (إنجليزي)' : 'Address (English)'}
                    </label>
                    <input
                      type="text"
                      maxLength={160}
                      dir="ltr"
                      value={draft.addressEn ?? ''}
                      onChange={(e) => setDraft((prev) => ({ ...prev, addressEn: e.target.value }))}
                      placeholder="City / Street"
                      className="w-full h-9 px-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-[11px] font-medium text-[var(--text-muted)]">
                      {isAr ? 'رقم الهاتف الرئيسي' : 'Primary Phone'}
                    </label>
                    <input
                      type="text"
                      maxLength={40}
                      dir="ltr"
                      value={draft.phone ?? ''}
                      onChange={(e) => setDraft((prev) => ({ ...prev, phone: e.target.value }))}
                      placeholder="+249 ..."
                      className="w-full h-9 px-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-xs font-mono"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-[11px] font-medium text-[var(--text-muted)]">
                      {isAr ? 'رقم تواصل إضافي (اختياري)' : 'Secondary Phone (optional)'}
                    </label>
                    <input
                      type="text"
                      maxLength={40}
                      dir="ltr"
                      value={draft.secondaryPhone ?? ''}
                      onChange={(e) => setDraft((prev) => ({ ...prev, secondaryPhone: e.target.value }))}
                      placeholder="+249 ..."
                      className="w-full h-9 px-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-xs font-mono"
                    />
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-5 pt-1 text-xs">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draft.showDocHeader !== false}
                      onChange={(e) => setDraft((prev) => ({ ...prev, showDocHeader: e.target.checked }))}
                    />
                    <span>{isAr ? 'إظهار ترويسة الصيدلية في المطبوعات' : 'Show pharmacy header on printed docs'}</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draft.showDocFooter !== false}
                      onChange={(e) => setDraft((prev) => ({ ...prev, showDocFooter: e.target.checked }))}
                    />
                    <span>{isAr ? 'إظهار تذييل النظام والشركة المطوّرة' : 'Show system & developer footer'}</span>
                  </label>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[var(--text-secondary)]">
                    {isAr ? 'عنوان الترحيب (عربي)' : 'Welcome Headline (Arabic)'}
                  </label>
                  <input
                    type="text"
                    maxLength={90}
                    dir="rtl"
                    value={draft.welcomeTitleAr}
                    onChange={(e) => setDraft((prev) => ({ ...prev, welcomeTitleAr: e.target.value }))}
                    className="w-full h-10 px-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-sm text-[var(--text-primary)]"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[var(--text-secondary)]">
                    {isAr ? 'عنوان الترحيب (إنجليزي)' : 'Welcome Headline (English)'}
                  </label>
                  <input
                    type="text"
                    maxLength={90}
                    dir="ltr"
                    value={draft.welcomeTitleEn}
                    onChange={(e) => setDraft((prev) => ({ ...prev, welcomeTitleEn: e.target.value }))}
                    className="w-full h-10 px-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-sm text-[var(--text-primary)]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[var(--text-secondary)]">
                    {isAr ? 'وصف قصير (عربي)' : 'Tagline (Arabic)'}
                  </label>
                  <textarea
                    rows={2}
                    maxLength={220}
                    dir="rtl"
                    value={draft.taglineAr}
                    onChange={(e) => setDraft((prev) => ({ ...prev, taglineAr: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-xs leading-relaxed text-[var(--text-primary)] resize-none"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[var(--text-secondary)]">
                    {isAr ? 'وصف قصير (إنجليزي)' : 'Tagline (English)'}
                  </label>
                  <textarea
                    rows={2}
                    maxLength={220}
                    dir="ltr"
                    value={draft.taglineEn}
                    onChange={(e) => setDraft((prev) => ({ ...prev, taglineEn: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-xs leading-relaxed text-[var(--text-primary)] resize-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[var(--text-secondary)]">
                    {isAr ? 'معلومة التواصل / الترخيص (عربي — اختياري)' : 'Support / License Footer (Arabic)'}
                  </label>
                  <input
                    type="text"
                    maxLength={120}
                    dir="rtl"
                    value={draft.supportNoteAr}
                    onChange={(e) => setDraft((prev) => ({ ...prev, supportNoteAr: e.target.value }))}
                    placeholder={isAr ? 'مثال: الخرطوم · هاتف الدعم: 249-183-000000' : 'e.g. Khartoum · Support line'}
                    className="w-full h-10 px-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-xs text-[var(--text-primary)]"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[var(--text-secondary)]">
                    {isAr ? 'معلومة التواصل / الترخيص (إنجليزي — اختياري)' : 'Support / License Footer (English)'}
                  </label>
                  <input
                    type="text"
                    maxLength={120}
                    dir="ltr"
                    value={draft.supportNoteEn}
                    onChange={(e) => setDraft((prev) => ({ ...prev, supportNoteEn: e.target.value }))}
                    placeholder="e.g. Khartoum · Hotline: +249-183-000000"
                    className="w-full h-10 px-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-xs text-[var(--text-primary)]"
                  />
                </div>
              </div>
            </>
          ) : (
            <>
              {/* Accent Palette */}
              <div className="space-y-2.5">
                <div className="text-xs font-semibold text-[var(--text-secondary)]">
                  {isAr ? 'لون الهوية الأساسي' : 'Primary Brand Accent'}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  {ACCENT_PRESETS.map((preset) => {
                    const active = draft.accentPreset === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => setDraft((prev) => ({ ...prev, accentPreset: preset.id }))}
                        className={`p-3 rounded-lg border flex items-center gap-2.5 text-xs cursor-pointer transition-colors ${
                          active
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text-primary)] font-semibold'
                            : 'border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                        }`}
                      >
                        <span
                          className="w-5 h-5 rounded-md shrink-0 flex items-center justify-center"
                          style={{ backgroundColor: preset.light.accent }}
                        >
                          {active && <Check className="w-3.5 h-3.5 text-white" strokeWidth={2.5} />}
                        </span>
                        <span className="truncate">{isAr ? preset.labelAr : preset.labelEn}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Backdrop style */}
              <div className="space-y-2.5 border-t border-[var(--border-hairline)] pt-4">
                <div className="text-xs font-semibold text-[var(--text-secondary)]">
                  {isAr ? 'نمط خلفية اللوحة الجانبية' : 'Brand Panel Backdrop Style'}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {backdropOptions.map((opt) => {
                    const active = draft.backdropStyle === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setDraft((prev) => ({ ...prev, backdropStyle: opt.id }))}
                        className={`p-3.5 rounded-lg border text-start cursor-pointer transition-colors space-y-1 ${
                          active
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
                            : 'border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                        }`}
                      >
                        <div className="text-xs font-semibold">
                          {isAr ? opt.labelAr : opt.labelEn}
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)] leading-snug">
                          {isAr ? opt.descAr : opt.descEn}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Display options */}
              <div className="border-t border-[var(--border-hairline)] pt-4">
                <label className="flex items-center justify-between gap-4 cursor-pointer select-none">
                  <div>
                    <div className="text-xs font-semibold text-[var(--text-primary)]">
                      {isAr ? 'إظهار رقم الإصدار في شاشة الدخول' : 'Show Version Label on Login'}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      {isAr
                        ? `يعرض v${SYSTEM_BRAND.version} بهدوء أسفل اللوحة التعريفية.`
                        : `Quietly displays v${SYSTEM_BRAND.version} in the panel footer.`}
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={draft.showVersionBadge}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, showVersionBadge: e.target.checked }))
                    }
                    className="w-4 h-4 accent-[var(--accent)] cursor-pointer"
                  />
                </label>
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-[var(--border-hairline)] bg-[var(--surface-subtle)] flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => {
              setDraft(DEFAULT_BRANDING);
              setUploadError(null);
            }}
            className="h-9 px-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{isAr ? 'استعادة الافتراضي' : 'Reset Defaults'}</span>
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-4 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface)] text-xs font-medium text-[var(--text-primary)] cursor-pointer whitespace-nowrap"
            >
              {isAr ? 'إلغاء' : 'Cancel'}
            </button>
            <button
              type="button"
              onClick={() => {
                onSave(draft);
                onClose();
              }}
              className="h-9 px-5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white dark:text-[#0B1117] text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              {isAr ? 'حفظ الهوية' : 'Save Branding'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
