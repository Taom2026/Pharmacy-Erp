import { useEffect, useState } from 'react';
import {
  Eye,
  EyeOff,
  KeyRound,
  Moon,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import { nativeLicenseActivatePassword } from '../bridge/desktopBridge';
import {
  formatCooldownLabel,
  formatRemainingCooldown,
  getLicenseStatusBadgeMeta,
  validateInstallPasswordInput,
} from '../store/licensingHelper';
import { PharmacyBranding, resolveBrandName, SYSTEM_BRAND } from '../store/brandingStore';
import { Language, Organization, Theme } from '../types/erp';
import { LicenseStatusDto } from '../types/licensing';
import { BrandLogo } from './BrandLogo';

interface ActivationScreenProps {
  language: Language;
  theme: Theme;
  branding: PharmacyBranding;
  primaryOrg?: Organization;
  status: LicenseStatusDto;
  onRefreshStatus: (options?: { silent?: boolean }) => Promise<void>;
  onActivated: (nextStatus: LicenseStatusDto) => void;
  onToggleLanguage: () => void;
  onToggleTheme: () => void;
}

export function ActivationScreen({
  language,
  theme,
  branding,
  primaryOrg,
  status,
  onRefreshStatus,
  onActivated,
  onToggleLanguage,
  onToggleTheme,
}: ActivationScreenProps) {
  const isAr = language === 'ar';
  const displayName = resolveBrandName(branding, primaryOrg, language);
  const badge = getLicenseStatusBadgeMeta(status.status, isAr);

  const [installPassword, setInstallPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cooldownSecs, setCooldownSecs] = useState<number>(() =>
    formatRemainingCooldown(status.lockedUntilEpochSecs),
  );

  useEffect(() => {
    setCooldownSecs(formatRemainingCooldown(status.lockedUntilEpochSecs));
  }, [status.lockedUntilEpochSecs]);

  useEffect(() => {
    if (cooldownSecs <= 0) return;
    const id = window.setInterval(() => {
      setCooldownSecs(formatRemainingCooldown(status.lockedUntilEpochSecs));
    }, 1000);
    return () => window.clearInterval(id);
  }, [cooldownSecs, status.lockedUntilEpochSecs]);

  const handleActivate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cooldownSecs > 0) return;
    setError(null);

    const check = validateInstallPasswordInput(installPassword);
    if (!check.ok) {
      setError(
        isAr
          ? 'يرجى إدخال كلمة مرور التثبيت المعتمدة.'
          : 'Please enter the approved installation password.',
      );
      return;
    }

    setSubmitting(true);
    try {
      const res = await nativeLicenseActivatePassword(check.cleaned);
      if (!res.ok) {
        const lower = res.reason.toLowerCase();
        if (lower.includes('not found') || lower.includes('unknown command')) {
          setError(
            isAr
              ? 'نسخة تطبيق Windows المثبّتة قديمة ولا تحتوي على أمر التفعيل بكلمة مرور التثبيت بعد. يرجى تثبيت أحدث إصدار مبني من المشروع.'
              : 'This installed Windows build is outdated and does not yet include the installation-password command. Please install the latest rebuilt release.',
          );
        } else {
          setError(res.reason);
        }
        await onRefreshStatus({ silent: true });
        return;
      }
      if (res.data.valid) {
        setInstallPassword('');
        onActivated(res.data);
      } else {
        setError(isAr ? res.data.messageAr : res.data.messageEn);
        onActivated(res.data);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    setError(null);
    try {
      await onRefreshStatus({ silent: true });
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div
      dir={isAr ? 'rtl' : 'ltr'}
      className="min-h-screen bg-[var(--canvas)] flex items-center justify-center p-4 md:p-8"
    >
      <div className="surface-panel w-full max-w-lg rounded-xl border border-[var(--border-strong)] shadow-xl overflow-hidden">
        {/* Top bar */}
        <div className="px-6 py-4 bg-[var(--surface-subtle)] border-b border-[var(--border-hairline)] flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <BrandLogo branding={branding} size="md" />
            <div className="min-w-0">
              <div className="text-sm font-bold text-[var(--text-primary)] truncate">
                {displayName}
              </div>
              <div className="text-[11px] text-[var(--text-muted)] truncate">
                {isAr
                  ? 'حماية تثبيت نسخة Windows Desktop'
                  : 'Windows Desktop Installation Protection'}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onToggleLanguage}
              className="h-8 px-2.5 rounded-md border border-[var(--border-hairline)] bg-[var(--surface)] text-xs font-semibold cursor-pointer hover:border-[var(--border-strong)]"
            >
              {isAr ? 'EN' : 'عربي'}
            </button>
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={isAr ? 'تبديل المظهر' : 'Toggle theme'}
              className="h-8 w-8 rounded-md border border-[var(--border-hairline)] bg-[var(--surface)] flex items-center justify-center cursor-pointer hover:border-[var(--border-strong)]"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </div>

        <div className="p-6 space-y-5">
          {/* Status Banner */}
          <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] p-4 flex items-start gap-3">
            <div className="mt-0.5 shrink-0">
              {status.status === 'active' ? (
                <ShieldCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <ShieldAlert className="w-5 h-5 text-amber-600 dark:text-amber-400" />
              )}
            </div>
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`text-[11px] font-bold px-2 py-0.5 rounded border ${badge.toneClass}`}>
                  {badge.label}
                </span>
                {status.remainingAttempts < 5 && (
                  <span className="text-[11px] text-[var(--text-muted)]">
                    {isAr
                      ? `المحاولات المتبقية: ${status.remainingAttempts}`
                      : `Attempts remaining: ${status.remainingAttempts}`}
                  </span>
                )}
              </div>
              <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                {isAr ? status.messageAr : status.messageEn}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleRefresh()}
              disabled={refreshing}
              className="h-8 px-2.5 rounded-md border border-[var(--border-hairline)] bg-[var(--surface)] text-xs font-medium flex items-center gap-1.5 cursor-pointer shrink-0 disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span>{isAr ? 'فحص' : 'Recheck'}</span>
            </button>
          </div>

          {/* Installation Password Form */}
          <form onSubmit={(e) => void handleActivate(e)} className="space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor="install-password-input"
                className="text-xs font-bold text-[var(--text-primary)] flex items-center gap-1.5"
              >
                <KeyRound className="w-3.5 h-3.5 text-[var(--accent)]" />
                <span>{isAr ? 'كلمة مرور التثبيت المعتمدة' : 'Approved Installation Password'}</span>
              </label>
              <div className="relative">
                <input
                  id="install-password-input"
                  type={showPassword ? 'text' : 'password'}
                  value={installPassword}
                  onChange={(e) => setInstallPassword(e.target.value)}
                  autoComplete="off"
                  autoFocus
                  dir="ltr"
                  placeholder={isAr ? 'أدخل كلمة مرور التثبيت' : 'Enter installation password'}
                  className="w-full h-11 rounded-md border border-[var(--border-hairline)] bg-[var(--surface)] px-3 pe-10 text-sm font-mono text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((p) => !p)}
                  aria-label={showPassword ? (isAr ? 'إخفاء كلمة المرور' : 'Hide password') : (isAr ? 'إظهار كلمة المرور' : 'Show password')}
                  className="absolute inset-y-0 end-0 px-3 flex items-center text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
                {isAr
                  ? 'تُطلب كلمة مرور التثبيت مرة واحدة فقط عند التثبيت الأول على كل جهاز Windows، ويُربط التفعيل تلقائياً بهذا الجهاز.'
                  : 'Required once on first launch for each Windows PC. Activation is then bound locally to this computer.'}
              </p>
            </div>

            {cooldownSecs > 0 && (
              <div className="rounded-md border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
                {isAr
                  ? `تم إيقاف المحاولات مؤقتاً. يرجى الانتظار ${formatCooldownLabel(cooldownSecs, true)}.`
                  : `Attempts temporarily locked. Retry in ${formatCooldownLabel(cooldownSecs, false)}.`}
              </div>
            )}

            {error && (
              <div className="rounded-md border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
                {error}
              </div>
            )}

            {!status.platformSupported && (
              <div className="rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
                {isAr
                  ? 'التفعيل متاح حصرياً داخل تطبيق Windows Desktop المثبّت.'
                  : 'Activation is only available inside the installed Windows Desktop app.'}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || cooldownSecs > 0 || !installPassword.trim() || !status.platformSupported}
              className="w-full h-11 rounded-md bg-[var(--accent)] text-white dark:text-[#0B1117] text-sm font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>
                {submitting
                  ? (isAr ? 'جاري التحقق والتفعيل...' : 'Verifying & Activating...')
                  : (isAr ? 'تفعيل وتثبيت على هذا الجهاز' : 'Activate This Computer')}
              </span>
            </button>
          </form>

          {/* Footer notes */}
          <div className="pt-3 border-t border-[var(--border-hairline)] flex flex-col gap-1 text-[11px] text-[var(--text-muted)]">
            <p>
              {isAr
                ? 'حماية البيانات: التفعيل لا يحذف أي فواتير أو مخزون أو حسابات أو نسخ احتياطية موجودة في الصيدلية.'
                : 'Data protection: Activating never deletes existing pharmacy invoices, inventory, users, or backups.'}
            </p>
            <p>
              {isAr
                ? `عند نسخ التطبيق لجهاز آخر، سيُطلب إدخال كلمة مرور التثبيت مجدداً (${SYSTEM_BRAND.name}).`
                : `Copying the app to another computer requires entering the installation password again (${SYSTEM_BRAND.name}).`}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
