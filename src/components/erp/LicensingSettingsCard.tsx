import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import {
  isNativeTauriRuntime,
  nativeLicenseCheckOnlineRevocation,
  nativeLicenseGetDeviceRequest,
  nativeLicenseGetStatus,
  nativeLicenseImportRevocationList,
} from '../../bridge/desktopBridge';
import {
  getLicenseStatusBadgeMeta,
  serializeDeviceRequestForExport,
  validateRevocationTokenFormat,
} from '../../store/licensingHelper';
import { Language } from '../../types/erp';
import { LicenseStatusDto } from '../../types/licensing';

interface LicensingSettingsCardProps {
  language: Language;
  onLicenseStatusChanged?: (status: LicenseStatusDto) => void;
}

export function LicensingSettingsCard({
  language,
  onLicenseStatusChanged,
}: LicensingSettingsCardProps) {
  const isAr = language === 'ar';
  const isDesktop = isNativeTauriRuntime();

  const [status, setStatus] = useState<LicenseStatusDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const loadStatus = async () => {
    if (!isDesktop) return;
    setLoading(true);
    try {
      const res = await nativeLicenseGetStatus();
      if (res.ok) {
        setStatus(res.data);
        onLicenseStatusChanged?.(res.data);
      } else {
        setFeedback({ ok: false, text: res.reason });
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadStatus();
  }, [isDesktop]);

  const handleDownloadRequest = async () => {
    const res = await nativeLicenseGetDeviceRequest();
    if (!res.ok) {
      setFeedback({ ok: false, text: res.reason });
      return;
    }
    const content = serializeDeviceRequestForExport(res.data);
    const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `device_request_${res.data.deviceKeyFingerprint}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setFeedback({
      ok: true,
      text: isAr
        ? 'تم تصدير طلب الجهاز بنجاح (المفتاح العام فقط).'
        : 'Device request exported successfully (public key only).',
    });
  };

  const handleImportRevocation = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    setFeedback(null);
    try {
      const text = (await file.text()).trim();
      const check = validateRevocationTokenFormat(text);
      if (!check.ok) {
        setFeedback({
          ok: false,
          text: isAr ? `ملف قائمة الإلغاء غير صالح: ${check.error}` : check.error || 'Invalid revocation file.',
        });
        return;
      }
      const res = await nativeLicenseImportRevocationList(check.cleaned);
      if (!res.ok) {
        setFeedback({ ok: false, text: res.reason });
        return;
      }
      setFeedback({
        ok: !res.data.currentDeviceRevoked,
        text: isAr ? res.data.messageAr : res.data.messageEn,
      });
      await loadStatus();
    } catch {
      setFeedback({
        ok: false,
        text: isAr ? 'تعذرت قراءة ملف قائمة الإلغاء.' : 'Unable to read revocation list file.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleOnlineCheck = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await nativeLicenseCheckOnlineRevocation();
      if (!res.ok) {
        setFeedback({ ok: false, text: res.reason });
        return;
      }
      setFeedback({
        ok: !res.data.revoked,
        text: isAr ? res.data.messageAr : res.data.messageEn,
      });
    } finally {
      setBusy(false);
    }
  };

  if (!isDesktop) {
    return (
      <section className="surface-panel rounded-lg p-5 space-y-2">
        <div className="flex items-center gap-2 text-sm font-bold text-[var(--text-primary)]">
          <ShieldCheck className="w-4 h-4 text-[var(--accent)]" />
          <span>{isAr ? 'ترخيص جهاز Windows Desktop' : 'Windows Desktop Device Licensing'}</span>
        </div>
        <p className="text-xs text-[var(--text-secondary)]">
          {isAr
            ? 'حماية الترخيص المرتبط بالجهاز (Windows CNG / DPAPI) متاحة حصرياً داخل تطبيق Windows Desktop المثبّت.'
            : 'Device-bound licensing (Windows CNG / DPAPI) is exclusively active inside the installed Windows Desktop application.'}
        </p>
      </section>
    );
  }

  const badge = status ? getLicenseStatusBadgeMeta(status.status, isAr) : null;

  return (
    <div className="space-y-4">
      <section className="surface-panel rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm font-bold text-[var(--text-primary)]">
            {status?.valid ? (
              <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <ShieldAlert className="w-4 h-4 text-amber-600 dark:text-amber-400" />
            )}
            <span>{isAr ? 'حالة ترخيص هذا الكمبيوتر (Windows CNG + DPAPI)' : 'Device License Status (Windows CNG + DPAPI)'}</span>
          </div>
          <div className="flex items-center gap-2">
            {badge && (
              <span className={`text-[11px] font-bold px-2 py-0.5 rounded border ${badge.toneClass}`}>
                {badge.label}
              </span>
            )}
            <button
              type="button"
              onClick={() => void loadStatus()}
              disabled={loading}
              className="h-8 px-3 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{isAr ? 'إعادة التحقق' : 'Re-verify'}</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
          <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] p-3 space-y-1">
            <div className="text-[var(--text-muted)]">{isAr ? 'معرّف الترخيص' : 'License ID'}</div>
            <div className="font-mono font-semibold text-[var(--text-primary)]">
              {status?.licenseId ?? '—'}
            </div>
          </div>
          <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] p-3 space-y-1">
            <div className="text-[var(--text-muted)]">{isAr ? 'الجهة المرخّصة' : 'Licensed Organization'}</div>
            <div className="font-semibold text-[var(--text-primary)]">
              {status?.customerName ?? '—'}
            </div>
          </div>
          <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] p-3 space-y-1">
            <div className="text-[var(--text-muted)]">{isAr ? 'الإصدار / الصلاحية' : 'Edition / Expiry'}</div>
            <div className="font-semibold text-[var(--text-primary)]">
              {status?.edition ?? '—'} ·{' '}
              {status?.expiresAt
                ? status.expiresAt.slice(0, 10)
                : (isAr ? 'دائم (قابل للإلغاء)' : 'Perpetual (revocable)')}
            </div>
          </div>
          <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] p-3 space-y-1">
            <div className="text-[var(--text-muted)]">{isAr ? 'رمز طلب الجهاز' : 'Device Request Code'}</div>
            <div className="font-mono font-semibold text-[var(--text-primary)] select-all">
              {status?.deviceRequestCode ?? '—'}
            </div>
          </div>
          <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] p-3 space-y-1">
            <div className="text-[var(--text-muted)]">{isAr ? 'بصمة مفتاح الجهاز' : 'Key Fingerprint'}</div>
            <div className="font-mono font-semibold text-[var(--text-primary)]">
              {status?.deviceKeyFingerprint ?? '—'}
            </div>
          </div>
          <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] p-3 space-y-1">
            <div className="text-[var(--text-muted)]">{isAr ? 'إصدار قائمة الإلغاء المحلية' : 'Revocation List Sequence'}</div>
            <div className="font-mono font-semibold text-[var(--text-primary)]">
              #{status?.revocationSequence ?? 0}{' '}
              <span className="text-[var(--text-muted)] font-sans font-normal">
                ({isAr ? 'تحقق دون اتصال' : 'Offline'})
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--border-hairline)]">
          <button
            type="button"
            onClick={() => void handleDownloadRequest()}
            className="h-9 px-3 rounded-md border border-[var(--border-hairline)] bg-[var(--surface)] text-xs font-semibold flex items-center gap-1.5 cursor-pointer hover:border-[var(--border-strong)]"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{isAr ? 'تصدير طلب الجهاز' : 'Export Device Request'}</span>
          </button>

          <label className="h-9 px-3 rounded-md border border-[var(--border-hairline)] bg-[var(--surface)] text-xs font-semibold flex items-center gap-1.5 cursor-pointer hover:border-[var(--border-strong)]">
            <Upload className="w-3.5 h-3.5" />
            <span>{isAr ? 'استيراد قائمة إلغاء (.tomrev)' : 'Import Revocation List (.tomrev)'}</span>
            <input
              type="file"
              accept=".tomrev,.txt"
              className="sr-only"
              disabled={busy}
              onChange={(e) => void handleImportRevocation(e)}
            />
          </label>

          <button
            type="button"
            onClick={() => void handleOnlineCheck()}
            disabled={busy}
            className="h-9 px-3 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>{isAr ? 'فحص حالة الإلغاء السحابي' : 'Check Online Revocation'}</span>
          </button>
        </div>

        {feedback && (
          <div
            className={`rounded-md border px-3 py-2 text-xs ${
              feedback.ok
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                : 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300'
            }`}
          >
            {feedback.text}
          </div>
        )}
      </section>

      <section className="surface-panel rounded-lg p-5 space-y-2 text-xs text-[var(--text-secondary)]">
        <div className="font-bold text-[var(--text-primary)]">
          {isAr ? 'استرداد الترخيص ونقل الجهاز' : 'License Recovery & Hardware Replacement'}
        </div>
        <p className="leading-relaxed">
          {isAr
            ? 'الترخيص مرتبط بمفتاح تشفير غير قابل للتصدير داخل Windows CNG ومحمي بـ DPAPI خارج قاعدة بيانات الصيدلية والنسخ الاحتياطية. عند تغيير اسم الكمبيوتر أو التحديث لإصدار جديد يبقى التفعيل سليماً. أما عند نقل النظام لكمبيوتر آخر أو إعادة تثبيت Windows، فيتم إلغاء الترخيص القديم وإصدار ترخيص جديد باستخدام ملف طلب الجهاز الجديد دون المساس ببيانات الصيدلية.'
            : 'Activation is bound to a non-exportable Windows CNG key and DPAPI blob stored strictly outside SQLite and backups. Renaming the PC or applying compatible app updates preserves activation. Moving to a new computer or reinstalling Windows requires revoking the old license ID and issuing a new signed license for the new device request; pharmacy records remain unaffected.'}
        </p>
      </section>
    </div>
  );
}
