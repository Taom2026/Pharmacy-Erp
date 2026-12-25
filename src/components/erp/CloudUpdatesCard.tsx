import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  CloudDownload,
  Download,
  HardDrive,
  RefreshCw,
  ShieldCheck,
  ShieldAlert,
} from 'lucide-react';
import {
  isNativeTauriRuntime,
  nativeDbBackupSnapshot,
  nativeGetAppInfo,
} from '../../bridge/desktopBridge';
import {
  APP_VERSION,
  checkForCloudUpdate,
  DEFAULT_GITHUB_RELEASES_URL,
  installVerifiedUpdateViaShell,
  loadUpdaterConfig,
  saveUpdaterConfig,
  triggerSafeInstallerDownload,
  UpdateChannel,
  UpdateCheckResult,
  UpdaterConfig,
  validateHttpsUpdateUrl,
} from '../../store/updaterStore';
import { Language } from '../../types/erp';

interface CloudUpdatesCardProps {
  language: Language;
  isOnline: boolean;
  onUpdateFound?: (version: string | null) => void;
}

export function CloudUpdatesCard({ language, isOnline, onUpdateFound }: CloudUpdatesCardProps) {
  const isAr = language === 'ar';
  const [config, setConfig] = useState<UpdaterConfig>(() => loadUpdaterConfig());
  const [urlDraft, setUrlDraft] = useState<string>(() => loadUpdaterConfig().sourceUrl);
  const [urlError, setUrlError] = useState<string | null>(null);
  const [currentVersion, setCurrentVersion] = useState<string>(APP_VERSION);
  const [platformLabel, setPlatformLabel] = useState<string>(
    isNativeTauriRuntime() ? 'Windows Desktop (Tauri v2)' : 'Web Preview'
  );
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<UpdateCheckResult | null>(null);
  const [actionMsg, setActionMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [backingUp, setBackingUp] = useState(false);

  useEffect(() => {
    void (async () => {
      const info = await nativeGetAppInfo();
      if (info.ok) {
        setCurrentVersion(info.data.version);
        setPlatformLabel(`Tauri v2 · ${info.data.os}-${info.data.arch}`);
      }
    })();
  }, []);

  const persistConfig = (next: UpdaterConfig) => {
    setConfig(next);
    saveUpdaterConfig(next);
  };

  const handleSaveSource = () => {
    const check = validateHttpsUpdateUrl(urlDraft);
    if (!check.ok) {
      setUrlError(isAr ? check.errorAr : check.errorEn);
      return;
    }
    setUrlError(null);
    persistConfig({ ...config, sourceUrl: urlDraft.trim() });
    setActionMsg({
      ok: true,
      text: isAr ? 'تم حفظ مصدر التحديث السحابي الآمن (HTTPS).' : 'Saved secure HTTPS update source.',
    });
  };

  const handleChannelChange = (channel: UpdateChannel) => {
    persistConfig({ ...config, channel });
  };

  const handleCheck = async () => {
    if (!isOnline) {
      setResult({
        status: 'error',
        errorAr: 'أنت حالياً في وضع عدم الاتصال بالإنترنت. فعّل الاتصال لفحص التحديثات.',
        errorEn: 'You are currently offline. Enable connectivity to check for updates.',
      });
      return;
    }
    const urlCheck = validateHttpsUpdateUrl(urlDraft);
    if (!urlCheck.ok) {
      setUrlError(isAr ? urlCheck.errorAr : urlCheck.errorEn);
      return;
    }
    setUrlError(null);
    setActionMsg(null);
    setChecking(true);
    const activeCfg: UpdaterConfig = { ...config, sourceUrl: urlDraft.trim() };
    try {
      const res = await checkForCloudUpdate(activeCfg, currentVersion);
      setResult(res);
      if (res.status === 'update_available') {
        persistConfig({
          ...activeCfg,
          lastCheckedAt: res.checkedAt,
          lastAvailableVersion: res.update.version,
        });
        onUpdateFound?.(res.update.version);
      } else if (res.status === 'up_to_date' || res.status === 'no_release') {
        persistConfig({
          ...activeCfg,
          lastCheckedAt: res.checkedAt,
          lastAvailableVersion: null,
        });
        onUpdateFound?.(null);
      }
    } finally {
      setChecking(false);
    }
  };

  const handleBackupBeforeUpdate = async () => {
    setBackingUp(true);
    setActionMsg(null);
    try {
      const res = await nativeDbBackupSnapshot();
      if (res.ok) {
        setActionMsg({
          ok: true,
          text: isAr
            ? `تم إنشاء لقطة احتياطية آمنة قبل التحديث: ${res.data.file_name}`
            : `Pre-update SQLite snapshot saved: ${res.data.file_name}`,
        });
      } else {
        setActionMsg({
          ok: false,
          text: isAr
            ? 'لقطة SQLite الأصلية تعمل داخل تطبيق Windows. يمكنك تصدير نسخة JSON أعلاه قبل التحديث.'
            : 'Native SQLite snapshot runs inside Windows Tauri. Use Export JSON Backup above before updating.',
        });
      }
    } finally {
      setBackingUp(false);
    }
  };

  const handleDownloadOrInstall = async () => {
    if (!result || result.status !== 'update_available') return;
    setActionMsg(null);
    const { update } = result;

    if (update.sourceType === 'native_tauri') {
      const installRes = await installVerifiedUpdateViaShell();
      if (installRes.ok) {
        setActionMsg({
          ok: true,
          text: isAr
            ? 'تم التحقق من التوقيع وبدء التثبيت الآمن وفق موافقة Windows.'
            : 'Signature verified. Launching Windows installer with user consent.',
        });
      } else {
        setActionMsg({
          ok: false,
          text: installRes.reason ?? (isAr ? 'تعذّر بدء المثبت الأصلي.' : 'Unable to start native installer.'),
        });
      }
      return;
    }

    if (!update.downloadUrl) {
      setActionMsg({
        ok: false,
        text: isAr
          ? 'لا يتوفر ملف تثبيت Windows موثوق (HTTPS) ضمن هذا الإصدار بعد.'
          : 'No trusted HTTPS Windows installer asset was found in this release yet.',
      });
      return;
    }

    const ok = triggerSafeInstallerDownload(update.downloadUrl, config.sourceUrl);
    if (!ok) {
      setActionMsg({
        ok: false,
        text: isAr
          ? 'تم حظر رابط التنزيل لأنه لا يطابق نطاق تحديث موثوقاً (HTTPS).'
          : 'Blocked download URL because it failed trusted HTTPS host checks.',
      });
      return;
    }
    setActionMsg({
      ok: true,
      text: isAr
        ? 'بدأ تنزيل المثبت عبر HTTPS. يُرجى حفظ نسخة احتياطية قبل تشغيل التثبيت.'
        : 'Installer download started over HTTPS. Keep a backup before running setup.',
    });
  };

  return (
    <section className="surface-panel rounded-lg p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h3 className="text-sm font-semibold flex items-center gap-2">
            <CloudDownload className="w-4 h-4 text-[var(--accent)]" />
            {isAr ? 'التحديث السحابي لنسخة سطح المكتب' : 'Cloud Desktop Auto-Update'}
          </h3>
          <div className="text-xs text-[var(--text-muted)] flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span>
              {isAr ? 'الإصدار المثبت:' : 'Installed:'}{' '}
              <span className="font-mono tabular-nums text-[var(--text-primary)] font-semibold" dir="ltr">
                v{currentVersion}
              </span>
            </span>
            <span aria-hidden="true">·</span>
            <span>{platformLabel}</span>
            {config.lastCheckedAt && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums" dir="ltr">
                  {config.lastCheckedAt.slice(0, 16).replace('T', ' ')}
                </span>
              </>
            )}
          </div>
        </div>

        <button
          type="button"
          disabled={checking}
          onClick={() => void handleCheck()}
          className="h-9 px-4 rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60 text-white dark:text-[#0B1117] text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} />
          <span>{checking ? (isAr ? 'جاري الفحص...' : 'Checking...') : isAr ? 'فحص التحديثات الآن' : 'Check for Updates'}</span>
        </button>
      </div>

      {/* Source & Channel Config */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 text-xs pt-2 border-t border-[var(--border-hairline)]">
        <div className="lg:col-span-7 space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label htmlFor="updater-source-url" className="font-semibold text-[var(--text-secondary)]">
              {isAr ? 'مصدر التحديث السحابي (HTTPS فقط)' : 'Cloud Update Source (HTTPS Only)'}
            </label>
            <button
              type="button"
              onClick={() => {
                setUrlDraft(DEFAULT_GITHUB_RELEASES_URL);
                setUrlError(null);
              }}
              className="text-[11px] text-[var(--accent)] hover:underline cursor-pointer"
            >
              {isAr ? 'استخدام GitHub Releases' : 'Use GitHub Releases'}
            </button>
          </div>
          <div className="flex items-center gap-2">
            <input
              id="updater-source-url"
              type="url"
              dir="ltr"
              value={urlDraft}
              onChange={(e) => {
                setUrlDraft(e.target.value);
                setUrlError(null);
              }}
              placeholder="https://api.pharmacychain.sd/api/v1/updates/windows/latest.json"
              className="flex-1 h-9 px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-mono text-xs text-[var(--text-primary)]"
            />
            <button
              type="button"
              onClick={handleSaveSource}
              className="h-9 px-3 rounded border border-[var(--border-hairline)] hover:bg-[var(--surface-subtle)] text-xs font-medium cursor-pointer whitespace-nowrap"
            >
              {isAr ? 'حفظ الرابط' : 'Save'}
            </button>
          </div>
          {urlError && <p className="text-xs font-medium text-[#DC2626]">{urlError}</p>}
        </div>

        <div className="lg:col-span-5 flex flex-col justify-between gap-3">
          <div className="space-y-1.5">
            <div className="font-semibold text-[var(--text-secondary)]">
              {isAr ? 'قناة التحديثات' : 'Release Channel'}
            </div>
            <div className="flex items-center gap-1 p-1 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] w-fit">
              {(['stable', 'beta'] as const).map((ch) => (
                <button
                  key={ch}
                  type="button"
                  onClick={() => handleChannelChange(ch)}
                  className={`h-7 px-3 rounded text-xs font-medium cursor-pointer whitespace-nowrap transition-colors ${
                    config.channel === ch
                      ? 'bg-[var(--surface)] text-[var(--accent)] font-semibold'
                      : 'text-[var(--text-secondary)]'
                  }`}
                >
                  {ch === 'stable' ? (isAr ? 'مستقر (Stable)' : 'Stable') : isAr ? 'تجريبي (Beta)' : 'Beta'}
                </button>
              ))}
            </div>
          </div>

          <label className="flex items-center justify-between gap-3 cursor-pointer select-none">
            <span className="text-[var(--text-secondary)]">
              {isAr ? 'فحص التحديثات تلقائياً عند تشغيل البرنامج' : 'Check automatically on startup'}
            </span>
            <input
              type="checkbox"
              checked={config.autoCheckOnStart}
              onChange={(e) => persistConfig({ ...config, autoCheckOnStart: e.target.checked })}
              className="w-4 h-4 accent-[var(--accent)] cursor-pointer"
            />
          </label>
        </div>
      </div>

      {/* Result State */}
      {result && result.status === 'up_to_date' && (
        <div className="flex items-center gap-2 text-xs font-medium text-[#16A34A] dark:text-[#22C55E] pt-1">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>
            {isAr
              ? `أنت تستخدم أحدث إصدار متاح (v${result.currentVersion}).`
              : `You are running the latest available version (v${result.currentVersion}).`}
          </span>
        </div>
      )}

      {result && result.status === 'no_release' && (
        <div className="text-xs text-[var(--text-secondary)] pt-1">
          {isAr
            ? 'لا توجد إصدارات منشورة بعد على مصدر التحديث المحدد. يمكنك نشر إصدار عبر الوسم v* في GitHub.'
            : 'No published releases found at this update source yet. Push a v* tag to publish one.'}
        </div>
      )}

      {result && result.status === 'error' && (
        <div className="text-xs font-medium text-[#DC2626] dark:text-[#EF4444] pt-1">
          {isAr ? result.errorAr : result.errorEn}
        </div>
      )}

      {result && result.status === 'update_available' && (
        <div className="border border-[var(--accent-border)] bg-[var(--accent-soft)] rounded-lg p-4 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-semibold text-[var(--text-primary)] flex items-center gap-2">
              <CloudDownload className="w-4 h-4 text-[var(--accent)]" />
              <span>
                {isAr
                  ? `يتوفر إصدار جديد: v${result.update.version}`
                  : `New version available: v${result.update.version}`}
              </span>
            </div>
            <div className="flex items-center gap-1.5 text-[11px]">
              {result.update.signaturePresent ? (
                <>
                  <ShieldCheck className="w-3.5 h-3.5 text-[#16A34A]" />
                  <span className="text-[#16A34A] font-medium">
                    {isAr ? 'موقّع رقمياً' : 'Signed release'}
                  </span>
                </>
              ) : (
                <>
                  <ShieldAlert className="w-3.5 h-3.5 text-[#D97706]" />
                  <span className="text-[#D97706] font-medium">
                    {isAr ? 'بدون ملف توقيع (.sig)' : 'Unsigned (.sig missing)'}
                  </span>
                </>
              )}
            </div>
          </div>

          {result.update.releaseNotes && (
            <pre className="whitespace-pre-wrap font-sans text-xs text-[var(--text-secondary)] bg-[var(--surface)] border border-[var(--border-hairline)] rounded p-3 max-h-36 overflow-y-auto leading-relaxed">
              {result.update.releaseNotes}
            </pre>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={backingUp}
                onClick={() => void handleBackupBeforeUpdate()}
                className="h-9 px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface)] text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <HardDrive className="w-3.5 h-3.5" />
                <span>
                  {backingUp
                    ? isAr ? 'جاري النسخ...' : 'Backing up...'
                    : isAr ? 'نسخة احتياطية قبل التحديث' : 'Backup First'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => void handleDownloadOrInstall()}
                className="h-9 px-4 rounded bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white dark:text-[#0B1117] text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>
                  {result.update.sourceType === 'native_tauri'
                    ? isAr ? 'التحقق والتثبيت الآمن' : 'Verify & Install'
                    : isAr ? 'تنزيل مثبت Windows' : 'Download Windows Installer'}
                </span>
              </button>
            </div>
            {result.update.fileName && (
              <span className="font-mono text-[11px] text-[var(--text-muted)]" dir="ltr">
                {result.update.fileName}
              </span>
            )}
          </div>
        </div>
      )}

      {actionMsg && (
        <div className={`text-xs font-medium ${actionMsg.ok ? 'text-[var(--accent)]' : 'text-[#D97706]'}`}>
          {actionMsg.text}
        </div>
      )}

      <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
        {isAr
          ? 'سياسة الأمان: يُسمح فقط بالاتصالات المشفّرة عبر HTTPS. لا يتم تثبيت أي تحديث بصمت دون موافقة Windows، ويُحفظ سجل الفرع وقاعدة SQLite محلياً عند الترقية المتوافقة.'
          : 'Security policy: Only HTTPS sources are allowed. Updates never bypass Windows installation consent, and branch SQLite records remain preserved across compatible upgrades.'}
      </p>
    </section>
  );
}
