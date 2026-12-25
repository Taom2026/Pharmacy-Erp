import { useRef, useState } from 'react';
import {
  Eye,
  EyeOff,
  Languages,
  Lock,
  Moon,
  ShieldCheck,
  Sun,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  createInitialAdminAccount,
  StoredAdminAccount,
  validateAdminPassword,
  validateAdminUsername,
} from '../store/adminAuthStore';
import {
  PharmacyBranding,
  SYSTEM_BRAND,
  validateAndReadLogoFile,
} from '../store/brandingStore';
import { Language, Organization, Theme } from '../types/erp';
import { BrandLogo } from './BrandLogo';

interface FirstRunSetupScreenProps {
  language: Language;
  theme: Theme;
  branding: PharmacyBranding;
  initialOrg: Organization | undefined;
  initialBranchId: string;
  onToggleLanguage: () => void;
  onToggleTheme: () => void;
  onSetupComplete: (payload: {
    account: StoredAdminAccount;
    updatedBranding: PharmacyBranding;
  }) => void;
}

export function FirstRunSetupScreen({
  language,
  theme,
  branding,
  initialOrg,
  initialBranchId,
  onToggleLanguage,
  onToggleTheme,
  onSetupComplete,
}: FirstRunSetupScreenProps) {
  const isAr = language === 'ar';
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Optional initial organization name & logo configured by the admin
  const [orgNameAr, setOrgNameAr] = useState(branding.customNameAr);
  const [orgNameEn, setOrgNameEn] = useState(branding.customNameEn);
  const [logoDataUrl, setLogoDataUrl] = useState<string | null>(branding.logoDataUrl);
  const [logoError, setLogoError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (fullName.trim().length < 2) {
      setError(isAr ? 'أدخل الاسم الكامل لمدير النظام.' : 'Enter the administrator full name.');
      return;
    }
    const uCheck = validateAdminUsername(username);
    if (!uCheck.ok) {
      setError(isAr ? uCheck.errorAr : uCheck.errorEn);
      return;
    }
    const pCheck = validateAdminPassword(password);
    if (!pCheck.ok) {
      setError(isAr ? pCheck.errorAr : pCheck.errorEn);
      return;
    }
    if (password !== confirmPassword) {
      setError(
        isAr
          ? 'تأكيد كلمة المرور غير مطابق.'
          : 'Password confirmation does not match.',
      );
      return;
    }

    setSubmitting(true);
    try {
      const orgId = initialOrg?.id ?? 'org-nile';
      const created = await createInitialAdminAccount({
        userId: 'emp-1',
        orgId,
        branchId: initialBranchId || 'br-krt-01',
        username: uCheck.username,
        fullName: fullName.trim(),
        password,
      });
      if (!created.ok) {
        setError(isAr ? created.errorAr : created.errorEn);
        return;
      }

      onSetupComplete({
        account: created.account,
        updatedBranding: {
          ...branding,
          customNameAr: orgNameAr.trim(),
          customNameEn: orgNameEn.trim(),
          logoDataUrl,
          updatedAt: new Date().toISOString(),
        },
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[var(--canvas)] text-[var(--text-primary)] flex flex-col">
      {/* Minimal Desktop Utility Bar */}
      <header className="h-14 px-5 md:px-8 border-b border-[var(--border-hairline)] bg-[var(--surface)] flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <BrandLogo branding={previewBranding} size="sm" alt={SYSTEM_BRAND.name} />
          <span className="text-sm font-bold truncate whitespace-nowrap" dir="ltr">
            {SYSTEM_BRAND.name}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onToggleLanguage}
            className="h-9 px-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] hover:bg-[var(--surface)] text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
          >
            <Languages className="w-3.5 h-3.5" />
            <span>{isAr ? 'English' : 'العربية'}</span>
          </button>
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={isAr ? 'تبديل المظهر' : 'Toggle theme'}
            className="h-9 w-9 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] hover:bg-[var(--surface)] flex items-center justify-center cursor-pointer transition-colors"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-4 sm:p-6 md:p-10">
        <form
          onSubmit={handleSubmit}
          className="w-full max-w-[720px] surface-panel rounded-xl border border-[var(--border-hairline)] overflow-hidden shadow-sm"
        >
          {/* Header */}
          <div className="px-7 py-6 border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] space-y-2">
            <div className="flex items-center gap-2 text-xs font-medium text-[var(--accent)]">
              <ShieldCheck className="w-4 h-4" />
              <span>{isAr ? 'الإعداد الأول للنظام' : 'First-Time System Setup'}</span>
            </div>
            <h1 className="text-xl md:text-2xl font-bold tracking-tight">
              {isAr
                ? 'إنشاء حساب مدير النظام'
                : 'Create System Administrator Account'}
            </h1>
            <p className="text-xs md:text-sm text-[var(--text-secondary)] leading-relaxed">
              {isAr
                ? 'في المرة الأولى للتشغيل يجب تعيين اسم مستخدم وكلمة مرور قوية لمدير النظام. يمكنك أيضاً إضافة اسم وشعار مؤسستك الآن أو تعديلهما لاحقاً من الإعدادات.'
                : 'On first launch, create a dedicated administrator username and strong password. You may optionally add your organization name and logo now or update them later in Settings.'}
            </p>
          </div>

          <div className="p-7 space-y-6">
            {/* Immutable System Name Display */}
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

            {/* Required Admin Credentials */}
            <div className="space-y-4">
              <h2 className="text-xs font-bold text-[var(--text-secondary)] uppercase tracking-wide">
                {isAr ? 'بيانات مدير النظام (مطلوبة)' : 'Administrator Credentials (Required)'}
              </h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label htmlFor="setup-fullname" className="block text-xs font-semibold text-[var(--text-secondary)]">
                    {isAr ? 'الاسم الكامل للمدير' : 'Administrator Full Name'}
                  </label>
                  <input
                    id="setup-fullname"
                    type="text"
                    required
                    maxLength={80}
                    value={fullName}
                    onChange={(e) => {
                      setFullName(e.target.value);
                      setError(null);
                    }}
                    placeholder={isAr ? 'مثال: د. أحمد محمد' : 'e.g. Dr. Ahmed Mohamed'}
                    className="w-full h-11 px-3.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-sm text-[var(--text-primary)]"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="setup-username" className="block text-xs font-semibold text-[var(--text-secondary)]">
                    {isAr ? 'اسم المستخدم' : 'Username'}
                  </label>
                  <input
                    id="setup-username"
                    type="text"
                    required
                    maxLength={32}
                    dir="ltr"
                    autoComplete="username"
                    value={username}
                    onChange={(e) => {
                      setUsername(e.target.value);
                      setError(null);
                    }}
                    placeholder="admin"
                    className="w-full h-11 px-3.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-sm font-mono text-[var(--text-primary)]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label htmlFor="setup-password" className="block text-xs font-semibold text-[var(--text-secondary)]">
                    {isAr ? 'كلمة المرور (8 أحرف + أرقام)' : 'Password (8+ chars, letters & numbers)'}
                  </label>
                  <div className="relative">
                    <input
                      id="setup-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      dir="ltr"
                      autoComplete="new-password"
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        setError(null);
                      }}
                      className="w-full h-11 ps-3.5 pe-11 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-sm font-mono text-[var(--text-primary)]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((p) => !p)}
                      aria-label={showPassword ? (isAr ? 'إخفاء كلمة المرور' : 'Hide password') : (isAr ? 'إظهار كلمة المرور' : 'Show password')}
                      className="h-9 w-9 rounded-md absolute top-1/2 -translate-y-1/2 end-1 flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="setup-confirm" className="block text-xs font-semibold text-[var(--text-secondary)]">
                    {isAr ? 'تأكيد كلمة المرور' : 'Confirm Password'}
                  </label>
                  <input
                    id="setup-confirm"
                    type={showPassword ? 'text' : 'password'}
                    required
                    dir="ltr"
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => {
                      setConfirmPassword(e.target.value);
                      setError(null);
                    }}
                    className="w-full h-11 px-3.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-sm font-mono text-[var(--text-primary)]"
                  />
                </div>
              </div>
            </div>

            {/* Optional Organization Name & Logo */}
            <div className="border-t border-[var(--border-hairline)] pt-5 space-y-4">
              <div className="space-y-0.5">
                <h2 className="text-xs font-bold text-[var(--text-secondary)] uppercase tracking-wide">
                  {isAr ? 'هوية المؤسسة (اختياري — خاص بالمدير)' : 'Organization Identity (Optional · Admin Only)'}
                </h2>
                <p className="text-xs text-[var(--text-muted)]">
                  {isAr
                    ? 'يمكنك إضافة اسم وشعار صيدليتك أو مؤسستك ليظهر بجانب اسم النظام الموحد.'
                    : 'Add your organization name and logo to display alongside the unified system name.'}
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
                    <span>{logoDataUrl ? (isAr ? 'تغيير الشعار' : 'Replace Logo') : (isAr ? 'رفع شعار المؤسسة' : 'Upload Org Logo')}</span>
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

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label htmlFor="setup-org-ar" className="block text-xs font-semibold text-[var(--text-secondary)]">
                    {isAr ? 'اسم المؤسسة / الصيدلية (عربي)' : 'Organization Name (Arabic)'}
                  </label>
                  <input
                    id="setup-org-ar"
                    type="text"
                    maxLength={80}
                    dir="rtl"
                    value={orgNameAr}
                    onChange={(e) => setOrgNameAr(e.target.value)}
                    placeholder={initialOrg?.nameAr ?? (isAr ? 'مثال: صيدليات الشفاء' : 'e.g. Al-Shifa Pharmacies')}
                    className="w-full h-10 px-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-sm text-[var(--text-primary)]"
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="setup-org-en" className="block text-xs font-semibold text-[var(--text-secondary)]">
                    {isAr ? 'اسم المؤسسة / الصيدلية (إنجليزي)' : 'Organization Name (English)'}
                  </label>
                  <input
                    id="setup-org-en"
                    type="text"
                    maxLength={80}
                    dir="ltr"
                    value={orgNameEn}
                    onChange={(e) => setOrgNameEn(e.target.value)}
                    placeholder={initialOrg?.nameEn ?? 'e.g. Al-Shifa Pharmacies'}
                    className="w-full h-10 px-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-sm text-[var(--text-primary)]"
                  />
                </div>
              </div>
            </div>

            {error && (
              <div
                role="alert"
                className="text-xs font-medium text-[#DC2626] dark:text-[#EF4444] bg-[#DC2626]/8 border border-[#DC2626]/25 rounded-lg px-3.5 py-2.5"
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full h-11 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60 text-white dark:text-[#0B1117] text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              {submitting
                ? isAr ? 'جاري التشفير والإنشاء...' : 'Securing & Creating Account...'
                : isAr ? 'إنشاء حساب المدير وبدء التشغيل' : 'Create Admin Account & Start'}
            </button>
          </div>
        </form>
      </main>
    </div>
  );
}
