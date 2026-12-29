import { useEffect, useState } from 'react';
import { RefreshCw, ShieldAlert, ShieldCheck } from 'lucide-react';
import { isNativeTauriRuntime, nativeLicenseGetStatus } from '../../bridge/desktopBridge';
import { getLicenseStatusBadgeMeta } from '../../store/licensingHelper';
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
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadStatus = async () => {
    if (!isDesktop) return;
    setLoading(true);
    setFeedback(null);
    try {
      const res = await nativeLicenseGetStatus();
      if (res.ok) {
        setStatus(res.data);
        onLicenseStatusChanged?.(res.data);
      } else {
        setFeedback(res.reason);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadStatus();
  }, [isDesktop]);

  if (!isDesktop) {
    return (
      <section className="surface-panel rounded-lg p-5 space-y-2">
        <div className="flex items-center gap-2 text-sm font-bold text-[var(--text-primary)]">
          <ShieldCheck className="w-4 h-4 text-[var(--accent)]" />
          <span>{isAr ? 'حماية التثبيت على Windows Desktop' : 'Windows Desktop Installation Protection'}</span>
        </div>
        <p className="text-xs text-[var(--text-secondary)]">
          {isAr
            ? 'يُطلب إدخال كلمة مرور التثبيت المعتمدة مرة واحدة عند أول تشغيل داخل تطبيق Windows Desktop المثبّت، ثم يُربط التفعيل بالجهاز محلياً عبر Windows CNG وDPAPI.'
            : 'The approved installation password is requested once on first launch inside the installed Windows Desktop app, then bound locally using Windows CNG and DPAPI.'}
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
            <span>
              {isAr
                ? 'حالة تفعيل هذا الكمبيوتر (كلمة مرور التثبيت + Windows CNG/DPAPI)'
                : 'Device Activation Status (Install Password + Windows CNG/DPAPI)'}
            </span>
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

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] p-3 space-y-1">
            <div className="text-[var(--text-muted)]">{isAr ? 'طريقة التفعيل' : 'Activation Method'}</div>
            <div className="font-semibold text-[var(--text-primary)]">
              {isAr ? 'كلمة مرور التثبيت المعتمدة' : 'Approved Installation Password'}
            </div>
          </div>
          <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] p-3 space-y-1">
            <div className="text-[var(--text-muted)]">{isAr ? 'بصمة مفتاح الجهاز' : 'Device Key Fingerprint'}</div>
            <div className="font-mono font-semibold text-[var(--text-primary)]">
              {status?.deviceKeyFingerprint ?? '—'}
            </div>
          </div>
          <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] p-3 space-y-1">
            <div className="text-[var(--text-muted)]">{isAr ? 'تاريخ التفعيل' : 'Activated On'}</div>
            <div className="font-mono font-semibold text-[var(--text-primary)]">
              {status?.issuedAt ? status.issuedAt.slice(0, 10) : '—'}
            </div>
          </div>
        </div>

        {feedback && (
          <div className="rounded-md border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
            {feedback}
          </div>
        )}
      </section>

      <section className="surface-panel rounded-lg p-5 space-y-2 text-xs text-[var(--text-secondary)]">
        <div className="font-bold text-[var(--text-primary)]">
          {isAr ? 'حماية النقل بين الأجهزة' : 'Transfer Protection'}
        </div>
        <p className="leading-relaxed">
          {isAr
            ? 'لا تُحفظ كلمة مرور التثبيت كنص صريح داخل التطبيق أو قاعدة البيانات، بل يُتحقق منها عبر هاش مشفّر ومملّح. وبعد التفعيل الأول يُحفظ ملف التفعيل مختوماً بـ Windows DPAPI ومربوطاً بمفتاح هذا الجهاز؛ وعند نسخ التطبيق أو قاعدة البيانات لجهاز آخر يُطلب إدخال كلمة مرور التثبيت مجدداً دون التأثير على بيانات الصيدلية.'
            : 'The installation password is never stored in plaintext inside the app or database. After first-run activation, a DPAPI-sealed record is bound to this PC’s CNG key. Copying the app or database to another computer prompts for the installation password again without affecting pharmacy records.'}
        </p>
      </section>
    </div>
  );
}
