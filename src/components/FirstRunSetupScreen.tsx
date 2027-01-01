import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  KeyRound,
  Lock,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  provisionDefaultSystemAdmin,
  StoredAdminAccount,
} from '../store/adminAuthStore';
import {
  PharmacyBranding,
  SYSTEM_BRAND,
  validateAndReadLogoFile,
} from '../store/brandingStore';
import { Language, Organization } from '../types/erp';
import { BrandLogo } from './BrandLogo';

interface FirstRunSetupScreenProps {
  language: Language;
  branding: PharmacyBranding;
  initialOrg: Organization | undefined;
  initialBranchId: string;
  onSetupComplete: (payload: {
    account: StoredAdminAccount;
    updatedBranding: PharmacyBranding;
  }) => void;
}

export function FirstRunSetupScreen({
  language,
  branding,
  initialOrg,
  initialBranchId,
  onSetupComplete,
}: FirstRunSetupScreenProps) {
  const isAr = language === 'ar';
  const provisionedRef = useRef(false);

  const [account, setAccount] = useState<StoredAdminAccount | null>(null);
  const [temporaryPassword, setTemporaryPassword] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [acknowledged, setAcknowledged] = useState(false);
  const [initError, setInitError] = useState<string | null>(null);

  const [orgNameAr, setOrgNameAr] = useState(branding.customNameAr);
  const [orgNameEn, setOrgNameEn] = useState(branding.customNameEn);
  const [logoDataUrl, setLogoDataUrl] = useState<string | null>(branding.logoDataUrl);
  const [logoError, setLogoError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (provisionedRef.current) return;
    provisionedRef.current = true;
    void (async () => {
      const orgId = initialOrg?.id ?? 'org-main';
      const branchId = initialBranchId || 'br-main-01';
      const res = await provisionDefaultSystemAdmin({ orgId, branchId });
      if (!res.ok) {
        setInitError(isAr ? res.errorAr : res.errorEn);
        return;
      }
      setAccount(res.account);
      setTemporaryPassword(res.temporaryPassword);
    })();
  }, [initialOrg?.id, initialBranchId, isAr]);

  const previewBranding: PharmacyBranding = {
    ...branding,
    customNameAr: orgNameAr,
    customNameEn: orgNameEn,
    logoDataUrl,
  };

  const handleLogoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setLogoError(null);
    const res = await validateAndReadLogoFile(file);
    if (!res.ok) {
      setLogoError(isAr ? res.errorAr : res.errorEn);
      return;
    }
    setLogoDataUrl(res.dataUrl);
  };

  const handleCopy = async () => {
    if (!temporaryPassword) return;
    try {
      await navigator.clipboard.writeText(temporaryPassword);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard API unavailable in restricted environments
    }
  };

  const handleContinue = (e: React.FormEvent) => {
    e.preventDefault();
    if (!account || !acknowledged) return;
    // Clear the one-time password from component state immediately on proceed
    setTemporaryPassword(null);
    onSetupComplete({
      account,
      updatedBranding: {
        ...branding,
        customNameAr: orgNameAr.trim(),
        customNameEn: orgNameEn.trim(),
        logoDataUrl,
        updatedAt: new Date().toISOString(),
      },
    });
  };

  return (
    <div className="min-h-screen bg-[var(--canvas)] text-[var(--text-primary)] flex items-center justify-center p-4 sm:p-6">
      <form
        onSubmit={handleContinue}
        className="w-full max-w-[620px] surface-panel rounded-xl border border-[var(--border-hairline)] overflow-hidden shadow-sm"
      >
        <div className="px-7 py-6 border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] flex items-center justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <div className="flex items-center gap-2 text-xs font-semibold text-[var(--accent)]">
              <ShieldCheck className="w-4 h-4" />
              <span>{isAr ? 'التثبيت الأول للنظام' : 'Initial Installation Setup'}</span>
            </div>
            <h1 className="text-xl font-bold tracking-tight">
              {isAr ? 'تم إنشاء حساب مدير النظام' : 'System Administrator Provisioned'}
            </h1>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              {isAr
                ? 'تم إنشاء كلمة مرور مؤقتة فريدة تلقائياً وتظهر هذه المرة فقط. يجب تغييرها فور تسجيل الدخول الأول.'
                : 'A unique temporary password was generated automatically and is shown only once. You will be required to change it on first login.'}
            </p>
          </div>
          <BrandLogo branding={previewBranding} size="md" alt={SYSTEM_BRAND.name} />
        </div>

        <div className="p-7 space-y-6">
          {/* Immutable System Name */}
          <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)]">
            <div className="min-w-0">
              <div className="text-[11px] font-medium text-[var(--text-muted)]">
                {isAr ? 'اسم النظام الموحد (ثابت)' : 'Unified System Name (immutable)'}
              </div>
              <div className="text-sm font-bold text-[var(--text-primary)]" dir="ltr">
                {SYSTEM_BRAND.name}
              </div>
            </div>
            <Lock className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
          </div>

          {initError ? (
            <div
              role="alert"
              className="text-xs font-medium text-[#DC2626] dark:text-[#EF4444] bg-[#DC2626]/8 border border-[#DC2626]/25 rounded-lg px-4 py-3"
            >
              {initError}
            </div>
          ) : !account || !temporaryPassword ? (
            <div className="py-8 text-center text-sm text-[var(--text-secondary)]">
              {isAr ? 'جاري توليد بيانات الدخول المشفرة...' : 'Generating encrypted administrator credentials...'}
            </div>
          ) : (
            <div className="rounded-lg border border-[var(--accent)]/35 bg-[var(--accent-soft)] p-5 space-y-4">
              <div className="flex items-center gap-2 text-xs font-semibold text-[var(--accent)]">
                <KeyRound className="w-4 h-4" />
                <span>{isAr ? 'بيانات الدخول المؤقتة (تظهر مرة واحدة فقط)' : 'One-Time Temporary Credentials'}</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="rounded-md border border-[var(--border-hairline)] bg-[var(--surface)] px-3.5 py-2.5">
                  <div className="text-[11px] text-[var(--text-muted)]">
                    {isAr ? 'اسم المستخدم' : 'Username'}
                  </div>
                  <div className="text-sm font-mono font-bold text-[var(--text-primary)] mt-0.5" dir="ltr">
                    {account.username}
                  </div>
                </div>

                <div className="rounded-md border border-[var(--border-hairline)] bg-[var(--surface)] px-3.5 py-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[11px] text-[var(--text-muted)]">
                      {isAr ? 'كلمة المرور المؤقتة' : 'Temporary Password'}
                    </div>
                    <div
                      className="text-sm font-mono font-bold text-[var(--text-primary)] mt-0.5 select-all truncate"
                      dir="ltr"
                    >
                      {temporaryPassword}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleCopy}
                    aria-label={isAr ? 'نسخ كلمة المرور' : 'Copy password'}
                    className="h-8 w-8 shrink-0 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] hover:bg-[var(--canvas)] flex items-center justify-center cursor-pointer"
                  >
                    {copied ? (
                      <Check className="w-3.5 h-3.5 text-[#16A34A]" />
                    ) : (
                      <Copy className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                    )}
                  </button>
                </div>
              </div>

              <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                {isAr
                  ? 'لا يتم تخزين كلمة المرور هذه كنص واضح في قاعدة البيانات أو السجلات. احفظها مؤقتاً لتسجيل الدخول الأول وتعيين كلمتك الخاصة.'
                  : 'This password is never stored in plain text in the database or audit logs. Copy it now to complete your first login and choose your own password.'}
              </p>
            </div>
          )}

          {/* Optional Organization Name & Logo */}
          <div className="border-t border-[var(--border-hairline)] pt-5 space-y-4">
            <div className="space-y-0.5">
              <h2 className="text-xs font-bold text-[var(--text-secondary)] uppercase tracking-wide">
                {isAr ? 'اسم وشعار الصيدلية / المؤسسة (اختياري)' : 'Pharmacy / Organization Identity (Optional)'}
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                {isAr
                  ? 'يبدأ النظام بوضع الصيدلية الواحدة تلقائياً ويمكنك تفعيل الفروع لاحقاً من الإعدادات.'
                  : 'Starts in Single Pharmacy Mode by default. Multi-Branch Mode can be enabled later in Settings.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <BrandLogo branding={previewBranding} size="lg" alt={orgNameAr || orgNameEn || SYSTEM_BRAND.name} />
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="h-9 px-3.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] hover:bg-[var(--canvas)] text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>{logoDataUrl ? (isAr ? 'تغيير الشعار' : 'Replace Logo') : (isAr ? 'رفع الشعار' : 'Upload Logo')}</span>
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  onChange={handleLogoChange}
                  className="sr-only"
                />
                {logoDataUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      setLogoDataUrl(null);
                      setLogoError(null);
                    }}
                    className="h-9 px-3 rounded-lg border border-[#DC2626]/40 text-[#DC2626] text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{isAr ? 'إزالة' : 'Remove'}</span>
                  </button>
                )}
              </div>
            </div>
            {logoError && (
              <p className="text-xs font-medium text-[#DC2626] dark:text-[#EF4444]">
                {logoError}
              </p>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label htmlFor="setup-org-ar" className="block text-xs font-semibold text-[var(--text-secondary)]">
                  {isAr ? 'اسم الصيدلية / المؤسسة (عربي)' : 'Pharmacy Name (Arabic)'}
                </label>
                <input
                  id="setup-org-ar"
                  type="text"
                  maxLength={80}
                  dir="rtl"
                  value={orgNameAr}
                  onChange={(e) => setOrgNameAr(e.target.value)}
                  placeholder={initialOrg?.nameAr ?? (isAr ? 'مثال: صيدلية الشفاء' : 'e.g. Al-Shifa Pharmacy')}
                  className="w-full h-10 px-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-sm text-[var(--text-primary)]"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="setup-org-en" className="block text-xs font-semibold text-[var(--text-secondary)]">
                  {isAr ? 'اسم الصيدلية / المؤسسة (إنجليزي)' : 'Pharmacy Name (English)'}
                </label>
                <input
                  id="setup-org-en"
                  type="text"
                  maxLength={80}
                  dir="ltr"
                  value={orgNameEn}
                  onChange={(e) => setOrgNameEn(e.target.value)}
                  placeholder={initialOrg?.nameEn ?? 'e.g. Al-Shifa Pharmacy'}
                  className="w-full h-10 px-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-sm text-[var(--text-primary)]"
                />
              </div>
            </div>
          </div>

          <label className="flex items-start gap-2.5 text-xs text-[var(--text-secondary)] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={acknowledged}
              onChange={(e) => setAcknowledged(e.target.checked)}
              className="mt-0.5 rounded border-[var(--border-strong)]"
            />
            <span>
              {isAr
                ? 'أؤكد أنني قمت بحفظ كلمة المرور المؤقتة وأدرك أنه يجب تغييرها عند أول تسجيل دخول.'
                : 'I confirm I have saved the temporary password and understand I must change it upon first login.'}
            </span>
          </label>

          <button
            type="submit"
            disabled={!account || !acknowledged}
            className="w-full h-11 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-white dark:text-[#0B1117] text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
          >
            {isAr ? 'المتابعة إلى شاشة تسجيل الدخول' : 'Continue to Login'}
          </button>
        </div>
      </form>
    </div>
  );
}
