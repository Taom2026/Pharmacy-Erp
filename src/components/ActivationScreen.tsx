import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  KeyRound,
  Moon,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sun,
  Upload,
} from 'lucide-react';
import {
  nativeLicenseActivateKey,
  nativeLicenseGetDeviceRequest,
} from '../bridge/desktopBridge';
import {
  formatCooldownLabel,
  formatRemainingCooldown,
  getLicenseStatusBadgeMeta,
  serializeDeviceRequestForExport,
  validateLicenseTokenFormat,
} from '../store/licensingHelper';
import { PharmacyBranding, resolveBrandName, SYSTEM_BRAND } from '../store/brandingStore';
import { Language, Organization, Theme } from '../types/erp';
import { DeviceRequestDto, LicenseStatusDto } from '../types/licensing';
import { BrandLogo } from './BrandLogo';

interface ActivationScreenProps {
  language: Language;
  theme: Theme;
  branding: PharmacyBranding;
  primaryOrg?: Organization;
  status: LicenseStatusDto;
  onRefreshStatus: () => Promise<void>;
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

  const [deviceRequest, setDeviceRequest] = useState<DeviceRequestDto | null>(null);
  const [reqLoading, setReqLoading] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  const [licenseKey, setLicenseKey] = useState('');
  const [activationPassword, setActivationPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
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

  useEffect(() => {
    let cancelled = false;
    setReqLoading(true);
    void (async () => {
      const res = await nativeLicenseGetDeviceRequest();
      if (!cancelled) {
        if (res.ok) setDeviceRequest(res.data);
        setReqLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const requestCode = deviceRequest?.deviceRequestCode || status.deviceRequestCode || '';

  const handleCopyCode = async () => {
    if (!requestCode) return;
    try {
      await navigator.clipboard.writeText(requestCode);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      setError(
        isAr
          ? 'تعذر النسخ التلقائي. يمكنك تحديد الرمز ونسخه يدوياً.'
          : 'Automatic copy failed. Please select and copy the code manually.',
      );
    }
  };

  const handleDownloadRequest = () => {
    if (!deviceRequest) return;
    const content = serializeDeviceRequestForExport(deviceRequest);
    const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `device_request_${deviceRequest.deviceKeyFingerprint}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setInfo(
      isAr
        ? 'تم تنزيل ملف طلب التفعيل (لا يحتوي على أي مفاتيح خاصة أو أسماء مستخدمين).'
        : 'Device request file downloaded (contains only the public key, no private data).',
    );
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    setInfo(null);
    try {
      const text = (await file.text()).trim();
      const check = validateLicenseTokenFormat(text);
      if (!check.ok) {
        setError(
          isAr
            ? `ملف الترخيص غير صالح: ${check.error}`
            : check.error || 'Invalid license file.',
        );
        return;
      }
      setLicenseKey(check.cleaned);
      setInfo(
        isAr
          ? `تم تحميل ملف الترخيص (${file.name}). اضغط "تفعيل هذا الكمبيوتر".`
          : `Loaded license file (${file.name}). Click "Activate This Computer".`,
      );
    } catch {
      setError(isAr ? 'تعذرت قراءة ملف الترخيص.' : 'Unable to read the selected license file.');
    }
  };

  const handleActivate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cooldownSecs > 0) return;
    setError(null);
    setInfo(null);

    const check = validateLicenseTokenFormat(licenseKey);
    if (!check.ok) {
      setError(
        isAr
          ? 'صيغة مفتاح التفعيل غير صالحة. يجب أن يبدأ بـ TOMLIC1.'
          : check.error || 'Invalid activation license key format.',
      );
      return;
    }

    setSubmitting(true);
    try {
      const res = await nativeLicenseActivateKey(check.cleaned, activationPassword || undefined);
      if (!res.ok) {
        setError(res.reason);
        await onRefreshStatus();
        return;
      }
      if (res.data.valid) {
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
      await onRefreshStatus();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div
      dir={isAr ? 'rtl' : 'ltr'}
      className="min-h-screen bg-[var(--canvas)] flex items-center justify-center p-4 md:p-8"
    >
      <div className="surface-panel w-full max-w-2xl rounded-xl border border-[var(--border-strong)] shadow-xl overflow-hidden">
        {/* Top bar */}
        <div className="px-6 py-4 bg-[var(--surface-subtle)] border-b border-[var(--border-hairline)] flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <BrandLogo branding={branding} size="md" />
            <div className="min-w-0">
              <div className="text-sm font-bold text-[var(--text-primary)] truncate">
                {displayName}
              </div>
              <div className="text-[11px] text-[var(--text-muted)] truncate">
                {isAr ? 'تفعيل وحماية نسخة Windows Desktop' : 'Windows Desktop Device-Bound Activation'}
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

          {/* Step 1: Device Request */}
          <section className="space-y-2.5">
            <div className="text-xs font-bold text-[var(--text-primary)]">
              {isAr ? '1. رمز طلب هذا الجهاز (Device Request)' : '1. This Computer’s Device Request'}
            </div>
            <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
              {isAr
                ? 'أرسل ملف طلب الجهاز إلى مسؤول النظام أو مزود الترخيص لإصدار ترخيص رقمي مرتبط بمفتاح الحماية المشفّر لهذا الكمبيوتر (Windows CNG).'
                : 'Send this device request file to the system administrator to receive a signed license bound to this computer’s non-exportable Windows CNG key.'}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <code className="flex-1 min-w-[220px] h-10 px-3 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] flex items-center text-xs font-mono text-[var(--text-primary)] select-all">
                {reqLoading ? (isAr ? 'جاري التهيئة...' : 'Initializing...') : requestCode || '—'}
              </code>
              <button
                type="button"
                onClick={() => void handleCopyCode()}
                disabled={!requestCode}
                className="h-10 px-3 rounded-md border border-[var(--border-hairline)] bg-[var(--surface)] text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {copiedCode ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedCode ? (isAr ? 'تم النسخ' : 'Copied') : (isAr ? 'نسخ' : 'Copy')}</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadRequest}
                disabled={!deviceRequest}
                className="h-10 px-3 rounded-md border border-[var(--border-hairline)] bg-[var(--surface)] text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{isAr ? 'تنزيل device_request.json' : 'Download Request'}</span>
              </button>
            </div>
          </section>

          {/* Step 2: Activation Form */}
          <form onSubmit={(e) => void handleActivate(e)} className="space-y-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="activation-license-input"
                  className="text-xs font-bold text-[var(--text-primary)] flex items-center gap-1.5"
                >
                  <KeyRound className="w-3.5 h-3.5 text-[var(--accent)]" />
                  <span>{isAr ? '2. مفتاح أو ملف الترخيص الموقّع (.tomlic)' : '2. Signed Activation Key or .tomlic File'}</span>
                </label>
                <label className="h-8 px-2.5 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer hover:border-[var(--border-strong)]">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{isAr ? 'استيراد ملف .tomlic' : 'Import .tomlic'}</span>
                  <input
                    type="file"
                    accept=".tomlic,.txt"
                    className="sr-only"
                    onChange={(e) => void handleImportFile(e)}
                  />
                </label>
              </div>
              <textarea
                id="activation-license-input"
                value={licenseKey}
                onChange={(e) => setLicenseKey(e.target.value)}
                rows={4}
                spellCheck={false}
                dir="ltr"
                placeholder="TOMLIC1.<payload>.<signature>"
                className="w-full rounded-md border border-[var(--border-hairline)] bg-[var(--surface)] px-3 py-2 text-xs font-mono text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="activation-password-input"
                className="text-xs font-semibold text-[var(--text-secondary)]"
              >
                {isAr
                  ? 'كلمة مرور التفعيل (اختياري — فقط إذا طُلب منك عند إصدار الترخيص)'
                  : 'Activation Password (Optional — only if issued with your license)'}
              </label>
              <input
                id="activation-password-input"
                type="password"
                value={activationPassword}
                onChange={(e) => setActivationPassword(e.target.value)}
                autoComplete="off"
                placeholder={isAr ? 'أدخل كلمة مرور التفعيل لمرة واحدة' : 'Enter one-time activation password'}
                className="w-full h-10 rounded-md border border-[var(--border-hairline)] bg-[var(--surface)] px-3 text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
              />
            </div>

            {cooldownSecs > 0 && (
              <div className="rounded-md border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
                {isAr
                  ? `تم إيقاف محاولات التفعيل مؤقتاً. يرجى الانتظار ${formatCooldownLabel(cooldownSecs, true)}.`
                  : `Activation attempts temporarily locked. Retry in ${formatCooldownLabel(cooldownSecs, false)}.`}
              </div>
            )}

            {error && (
              <div className="rounded-md border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
                {error}
              </div>
            )}

            {info && (
              <div className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
                {info}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || cooldownSecs > 0 || !licenseKey.trim() || !status.platformSupported}
              className="w-full h-11 rounded-md bg-[var(--accent)] text-white dark:text-[#0B1117] text-sm font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>
                {submitting
                  ? (isAr ? 'جاري التحقق والتشفير...' : 'Verifying & Binding...')
                  : (isAr ? 'تفعيل هذا الكمبيوتر' : 'Activate This Computer')}
              </span>
            </button>
          </form>

          {/* Footer notes */}
          <div className="pt-3 border-t border-[var(--border-hairline)] flex flex-col gap-1.5 text-[11px] text-[var(--text-muted)]">
            <p>
              {isAr
                ? 'حماية البيانات: تفعيل أو إعادة تفعيل هذا الجهاز لا يحذف أي فواتير أو مخزون أو حسابات أو نسخ احتياطية موجودة في الصيدلية.'
                : 'Data protection: Activating or re-activating never deletes existing pharmacy invoices, inventory, users, or backups.'}
            </p>
            <p>
              {isAr
                ? `نقل الجهاز أو إعادة تثبيت Windows: يتطلب إصدار ترخيص جديد من الإدارة (${SYSTEM_BRAND.name}).`
                : `Device replacement or Windows reinstall: request a replacement license from ${SYSTEM_BRAND.name}.`}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
