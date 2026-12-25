import { useState } from 'react';
import {
  Download,
  Eye,
  EyeOff,
  Languages,
  Lock,
  Moon,
  Palette,
  Sun,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { hashEmployeePin } from '../bridge/desktopBridge';
import { ROLES } from '../data/architectureData';
import {
  ACCENT_PRESETS,
  LOGIN_BACKDROP_URL,
  PharmacyBranding,
  resolveBrandName,
} from '../store/brandingStore';
import { ErpState, Language, RoleId, Theme } from '../types/erp';
import { BrandingCustomizerModal } from './BrandingCustomizerModal';
import { BrandLogo } from './BrandLogo';

interface LoginScreenProps {
  state: ErpState;
  language: Language;
  theme: Theme;
  isOnline: boolean;
  branding: PharmacyBranding;
  onUpdateBranding: (next: PharmacyBranding) => void;
  onOpenDownloadPortal?: () => void;
  onToggleLanguage: () => void;
  onToggleTheme: () => void;
  onToggleOnline: () => void;
  onLogin: (session: {
    orgId: string;
    branchId: string;
    userId: string;
    username: string;
    fullName: string;
    roleId: RoleId;
  }) => void;
}

export function LoginScreen({
  state,
  language,
  theme,
  isOnline,
  branding,
  onUpdateBranding,
  onOpenDownloadPortal,
  onToggleLanguage,
  onToggleTheme,
  onToggleOnline,
  onLogin,
}: LoginScreenProps) {
  const isAr = language === 'ar';
  const [orgId, setOrgId] = useState(state.organizations[0]?.id ?? 'org-nile');
  const orgBranches = state.branches.filter((b) => b.orgId === orgId);
  const [branchId, setBranchId] = useState(orgBranches[0]?.id ?? 'br-krt-01');
  const orgEmployees = state.employees.filter((e) => e.orgId === orgId && e.isActive);
  const [selectedUserId, setSelectedUserId] = useState(orgEmployees[0]?.id ?? '');
  const [pin, setPin] = useState('1234');
  const [showPin, setShowPin] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [failedAttempts, setFailedAttempts] = useState(0);
  const [lockedUntil, setLockedUntil] = useState<number>(0);
  const [submitting, setSubmitting] = useState(false);
  const [customizerOpen, setCustomizerOpen] = useState(false);
  const [backdropFailed, setBackdropFailed] = useState(false);

  const selectedOrg = state.organizations.find((o) => o.id === orgId) ?? state.organizations[0];
  const selectedBranch = orgBranches.find((b) => b.id === branchId) ?? orgBranches[0];
  const brandName = resolveBrandName(branding, selectedOrg, language);
  const welcomeTitle = isAr ? branding.welcomeTitleAr : branding.welcomeTitleEn;
  const tagline = isAr ? branding.taglineAr : branding.taglineEn;
  const supportNote = isAr ? branding.supportNoteAr : branding.supportNoteEn;
  const activeAccent =
    ACCENT_PRESETS.find((p) => p.id === branding.accentPreset) ?? ACCENT_PRESETS[0];

  const usePhotoBackdrop = branding.backdropStyle === 'photo' && !backdropFailed;
  const useGradientBackdrop =
    branding.backdropStyle === 'gradient' || (branding.backdropStyle === 'photo' && backdropFailed);
  const isDarkBrandPanel = usePhotoBackdrop || useGradientBackdrop;

  const handleOrgChange = (nextOrgId: string) => {
    setOrgId(nextOrgId);
    const nextBranches = state.branches.filter((b) => b.orgId === nextOrgId);
    setBranchId(nextBranches[0]?.id ?? '');
    const nextEmps = state.employees.filter((e) => e.orgId === nextOrgId && e.isActive);
    setSelectedUserId(nextEmps[0]?.id ?? '');
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const now = Date.now();
    if (lockedUntil > now) {
      const secs = Math.ceil((lockedUntil - now) / 1000);
      setError(
        isAr
          ? `تم قفل الدخول مؤقتاً بسبب محاولات خاطئة. حاول بعد ${secs} ثانية.`
          : `Login temporarily locked due to failed attempts. Retry in ${secs}s.`
      );
      return;
    }
    if (!orgId || !branchId) {
      setError(isAr ? 'يرجى اختيار المؤسسة والفرع.' : 'Please select an organization and branch.');
      return;
    }
    const emp = orgEmployees.find((u) => u.id === selectedUserId) ?? orgEmployees[0];
    if (!emp) {
      setError(isAr ? 'لا يوجد مستخدم نشط لهذه المؤسسة.' : 'No active user found for this organization.');
      return;
    }
    if (pin.trim().length < 4) {
      setError(isAr ? 'أدخل رمز الدخول (4 أرقام على الأقل).' : 'Enter a valid access PIN (at least 4 digits).');
      return;
    }

    setSubmitting(true);
    try {
      const expectedHash = emp.pinHash
        ? emp.pinHash
        : await hashEmployeePin('1234', emp.orgId, emp.username);
      const enteredHash = (await hashEmployeePin(pin, emp.orgId, emp.username)).slice(0, expectedHash.length);
      const matches = enteredHash === expectedHash.slice(0, enteredHash.length);
      if (!matches) {
        const nextFails = failedAttempts + 1;
        setFailedAttempts(nextFails);
        if (nextFails >= 5) {
          setLockedUntil(Date.now() + 30_000);
          setFailedAttempts(0);
          setError(
            isAr
              ? 'تجاوزت 5 محاولات خاطئة. تم إيقاف المحاولة لمدة 30 ثانية.'
              : 'Too many failed attempts (5). Terminal locked for 30 seconds.'
          );
        } else {
          setError(
            isAr
              ? `رمز الدخول غير صحيح (المحاولة ${nextFails}/5).`
              : `Invalid access PIN (attempt ${nextFails}/5).`
          );
        }
        return;
      }

      setFailedAttempts(0);
      setLockedUntil(0);
      onLogin({
        orgId,
        branchId,
        userId: emp.id,
        username: emp.username,
        fullName: emp.fullName,
        roleId: emp.roleId,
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
          <BrandLogo branding={branding} size="sm" alt={brandName} />
          <span className="text-sm font-bold truncate whitespace-nowrap">{brandName}</span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {onOpenDownloadPortal && (
            <button
              type="button"
              onClick={onOpenDownloadPortal}
              className="h-9 px-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface)] hover:bg-[var(--surface-subtle)] text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
            >
              <Download className="w-3.5 h-3.5 text-[var(--accent)]" />
              <span className="hidden sm:inline">{isAr ? 'تحميل البرنامج' : 'Download App'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setCustomizerOpen(true)}
            className="h-9 px-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface)] hover:bg-[var(--surface-subtle)] text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
          >
            <Palette className="w-3.5 h-3.5 text-[var(--accent)]" />
            <span className="hidden sm:inline">{isAr ? 'تخصيص الهوية' : 'Customize'}</span>
          </button>
          <button
            type="button"
            onClick={onToggleOnline}
            className="h-9 px-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] hover:bg-[var(--surface)] text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
          >
            {isOnline ? (
              <>
                <Wifi className="w-3.5 h-3.5 text-[#16A34A] dark:text-[#22C55E]" />
                <span className="hidden sm:inline">{isAr ? 'متصل' : 'Online'}</span>
              </>
            ) : (
              <>
                <WifiOff className="w-3.5 h-3.5 text-[#D97706] dark:text-[#F59E0B]" />
                <span className="hidden sm:inline">{isAr ? 'دون إنترنت' : 'Offline'}</span>
              </>
            )}
          </button>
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

      {/* Main Balanced Two-Column Desktop Sign-In Stage */}
      <main className="flex-1 flex items-center justify-center p-4 sm:p-6 md:p-10">
        <div className="w-full max-w-[1040px] grid grid-cols-1 lg:grid-cols-12 items-stretch border border-[var(--border-hairline)] rounded-xl bg-[var(--surface)] overflow-hidden shadow-sm">
          {/* Brand Identity Showcase Panel */}
          <section
            className={`relative lg:col-span-5 flex flex-col justify-between p-8 md:p-10 overflow-hidden min-h-[280px] lg:min-h-[600px] ${
              isDarkBrandPanel
                ? 'text-white'
                : 'bg-[var(--sidebar-bg)] text-[var(--text-primary)] border-b lg:border-b-0 lg:border-e border-[var(--border-hairline)]'
            }`}
            style={
              useGradientBackdrop
                ? {
                    background: `linear-gradient(155deg, ${activeAccent.light.hover} 0%, ${activeAccent.light.accent} 52%, #0b1117 100%)`,
                  }
                : undefined
            }
          >
            {/* Editorial Pharmacy Backdrop Image */}
            {usePhotoBackdrop && (
              <>
                <img
                  src={LOGIN_BACKDROP_URL}
                  alt={isAr ? 'تصميم داخلي حديث للصيدلية' : 'Modern pharmacy interior'}
                  referrerPolicy="no-referrer"
                  onError={() => setBackdropFailed(true)}
                  className="absolute inset-0 w-full h-full object-cover"
                />
                <div
                  aria-hidden="true"
                  className="absolute inset-0"
                  style={{
                    background: `linear-gradient(180deg, rgba(11,17,23,0.62) 0%, rgba(11,17,23,0.72) 48%, rgba(11,17,23,0.92) 100%)`,
                  }}
                />
                <div
                  aria-hidden="true"
                  className="absolute inset-0 opacity-25 mix-blend-multiply"
                  style={{ backgroundColor: activeAccent.light.accent }}
                />
              </>
            )}

            {/* Top Logo + Pharmacy Name Lockup */}
            <div className="relative z-10 flex items-start justify-between gap-4">
              <div className="flex items-center gap-3.5 min-w-0">
                <BrandLogo
                  branding={branding}
                  size="lg"
                  inverted={isDarkBrandPanel}
                  alt={brandName}
                />
                <div className="min-w-0">
                  <div className="text-base font-bold leading-snug text-balance">
                    {brandName}
                  </div>
                  <div
                    className={`text-xs mt-0.5 truncate ${
                      isDarkBrandPanel ? 'text-white/75' : 'text-[var(--text-muted)]'
                    }`}
                  >
                    {selectedBranch
                      ? `${selectedBranch.code} · ${isAr ? selectedBranch.nameAr : selectedBranch.nameEn}`
                      : isAr
                        ? 'محطة سطح المكتب'
                        : 'Desktop Terminal'}
                  </div>
                </div>
              </div>
            </div>

            {/* Center Welcome Message */}
            <div className="relative z-10 my-8 lg:my-0 space-y-3.5">
              <h1 className="text-2xl md:text-[28px] font-bold leading-tight text-balance tracking-tight">
                {welcomeTitle}
              </h1>
              {tagline && (
                <p
                  className={`text-sm leading-relaxed max-w-[38ch] ${
                    isDarkBrandPanel ? 'text-white/85' : 'text-[var(--text-secondary)]'
                  }`}
                >
                  {tagline}
                </p>
              )}
            </div>

            {/* Quiet Unboxed Footer Metadata */}
            <div
              className={`relative z-10 pt-4 border-t space-y-2 text-xs ${
                isDarkBrandPanel
                  ? 'border-white/20 text-white/75'
                  : 'border-[var(--border-hairline)] text-[var(--text-muted)]'
              }`}
            >
              {supportNote && <div className="font-medium">{supportNote}</div>}
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span>{isAr ? 'Windows Desktop First' : 'Windows Desktop First'}</span>
                <span aria-hidden="true">·</span>
                <span>{isAr ? 'العمل دون إنترنت' : 'Offline-First'}</span>
                {branding.showVersionBadge && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums" dir="ltr">
                      v0.4.1
                    </span>
                  </>
                )}
              </div>
            </div>
          </section>

          {/* Sign-In Form Panel */}
          <form
            onSubmit={handleSubmit}
            className="lg:col-span-7 p-7 sm:p-10 md:p-12 flex flex-col justify-center space-y-6"
          >
            <div className="flex items-start justify-between gap-4 pb-4 border-b border-[var(--border-hairline)]">
              <div className="space-y-1 min-w-0">
                <h2 className="text-xl font-bold text-[var(--text-primary)]">
                  {isAr ? 'تسجيل الدخول' : 'Sign in'}
                </h2>
                <p className="text-xs text-[var(--text-muted)]">
                  {isAr
                    ? 'اختر المؤسسة والفرع وحساب الموظف لفتح مساحة العمل.'
                    : 'Select your organization, active branch, and staff account to continue.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCustomizerOpen(true)}
                className="text-xs font-medium text-[var(--accent)] hover:underline whitespace-nowrap shrink-0 cursor-pointer pt-1"
              >
                {isAr ? 'تغيير الشعار والاسم' : 'Edit branding'}
              </button>
            </div>

            <div className="space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="login-org"
                  className="block text-xs font-semibold text-[var(--text-secondary)]"
                >
                  {isAr ? 'المؤسسة / سلسلة الصيدليات' : 'Organization / Pharmacy Chain'}
                </label>
                <select
                  id="login-org"
                  value={orgId}
                  onChange={(e) => handleOrgChange(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-sm text-[var(--text-primary)] cursor-pointer transition-colors hover:border-[var(--border-strong)]"
                >
                  {state.organizations.map((org) => (
                    <option key={org.id} value={org.id}>
                      {isAr ? org.nameAr : org.nameEn}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label
                    htmlFor="login-branch"
                    className="block text-xs font-semibold text-[var(--text-secondary)]"
                  >
                    {isAr ? 'الفرع التشغيلي' : 'Active Branch'}
                  </label>
                  <select
                    id="login-branch"
                    value={branchId}
                    onChange={(e) => setBranchId(e.target.value)}
                    className="w-full h-11 px-3.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-sm text-[var(--text-primary)] cursor-pointer transition-colors hover:border-[var(--border-strong)]"
                  >
                    {orgBranches.map((br) => (
                      <option key={br.id} value={br.id}>
                        {br.code} — {isAr ? br.nameAr : br.nameEn}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="login-user"
                    className="block text-xs font-semibold text-[var(--text-secondary)]"
                  >
                    {isAr ? 'المستخدم والدور' : 'Staff Account & Role'}
                  </label>
                  <select
                    id="login-user"
                    value={selectedUserId}
                    onChange={(e) => setSelectedUserId(e.target.value)}
                    className="w-full h-11 px-3.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-sm text-[var(--text-primary)] cursor-pointer transition-colors hover:border-[var(--border-strong)]"
                  >
                    {orgEmployees.map((emp) => {
                      const role = ROLES.find((r) => r.id === emp.roleId);
                      return (
                        <option key={emp.id} value={emp.id}>
                          {emp.fullName} — {role ? role.label[language] : emp.roleId}
                        </option>
                      );
                    })}
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="login-pin"
                    className="block text-xs font-semibold text-[var(--text-secondary)]"
                  >
                    {isAr ? 'رمز الدخول السري' : 'Access PIN'}
                  </label>
                  <span className="text-[11px] text-[var(--text-muted)] font-mono" dir="ltr">
                    {isAr ? 'التجريبي: 1234' : 'Demo: 1234'}
                  </span>
                </div>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[var(--text-muted)] absolute top-1/2 -translate-y-1/2 start-3.5 pointer-events-none" />
                  <input
                    id="login-pin"
                    type={showPin ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={pin}
                    onChange={(e) => {
                      setPin(e.target.value);
                      setError(null);
                    }}
                    dir="ltr"
                    className="w-full h-11 ps-10 pe-11 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-sm font-mono tracking-widest text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPin((p) => !p)}
                    aria-label={showPin ? (isAr ? 'إخفاء الرمز' : 'Hide PIN') : (isAr ? 'إظهار الرمز' : 'Show PIN')}
                    className="h-9 w-9 rounded-md absolute top-1/2 -translate-y-1/2 end-1 flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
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
                ? isAr
                  ? 'جاري التحقق...'
                  : 'Verifying...'
                : isAr
                  ? 'دخول إلى مساحة العمل'
                  : 'Sign In to Workspace'}
            </button>

            <div className="pt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
              <span>
                {isAr ? 'حماية محلية: قفل مؤقت بعد 5 محاولات خاطئة' : 'Protected: 30s lockout after 5 failed attempts'}
              </span>
              <span className="font-mono" dir="ltr">
                Enter ↵
              </span>
            </div>
          </form>
        </div>
      </main>

      <BrandingCustomizerModal
        open={customizerOpen}
        language={language}
        branding={branding}
        activeOrg={selectedOrg}
        onClose={() => setCustomizerOpen(false)}
        onSave={onUpdateBranding}
      />
    </div>
  );
}
