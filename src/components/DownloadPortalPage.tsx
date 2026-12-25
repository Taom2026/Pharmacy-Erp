import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Languages,
  Moon,
  RefreshCw,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import { PharmacyBranding, resolveBrandName, SYSTEM_BRAND } from '../store/brandingStore';
import {
  APP_VERSION,
  DownloadAssetInfo,
  DownloadCatalogResult,
  fetchLatestDownloadCatalog,
  loadUpdaterConfig,
  triggerSafeInstallerDownload,
} from '../store/updaterStore';
import { Language, Organization, Theme } from '../types/erp';
import { BrandLogo } from './BrandLogo';

const DESKTOP_SHOWCASE_URL = `${import.meta.env.BASE_URL}src/assets/images/pharmacy_desktop_showcase_1798156814091.jpg`;

interface DownloadPortalPageProps {
  language: Language;
  theme: Theme;
  branding: PharmacyBranding;
  primaryOrg: Organization | undefined;
  onToggleLanguage: () => void;
  onToggleTheme: () => void;
}

function formatSizeMb(bytes: number | null): string | null {
  if (!bytes || bytes <= 0) return null;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function DownloadPortalPage({
  language,
  theme,
  branding,
  primaryOrg,
  onToggleLanguage,
  onToggleTheme,
}: DownloadPortalPageProps) {
  const isAr = language === 'ar';
  const orgName = resolveBrandName(branding, primaryOrg, language);
  const supportNote = isAr ? branding.supportNoteAr : branding.supportNoteEn;

  const [catalog, setCatalog] = useState<DownloadCatalogResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [downloadNotice, setDownloadNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [showcaseFailed, setShowcaseFailed] = useState(false);

  const loadCatalog = async () => {
    setLoading(true);
    setDownloadNotice(null);
    const cfg = loadUpdaterConfig();
    const res = await fetchLatestDownloadCatalog(cfg.sourceUrl, cfg.channel);
    setCatalog(res);
    setLoading(false);
  };

  useEffect(() => {
    void loadCatalog();
  }, []);

  const handleDownloadAsset = (asset: DownloadAssetInfo | null) => {
    setDownloadNotice(null);
    if (!asset) {
      setDownloadNotice({
        ok: false,
        text: isAr
          ? 'حزمة التثبيت هذه غير منشورة بعد على خادم التحميل. فور نشر الإصدار سيصبح زر التنزيل متاحاً تلقائياً.'
          : 'This installer package has not been published to the download server yet. Once published, this button unlocks automatically.',
      });
      return;
    }
    const cfg = loadUpdaterConfig();
    const ok = triggerSafeInstallerDownload(asset.url, cfg.sourceUrl);
    if (!ok) {
      setDownloadNotice({
        ok: false,
        text: isAr
          ? 'تم رفض رابط التحميل لأنه لا يطابق مصدر HTTPS موثوقاً.'
          : 'Download link rejected because it failed trusted HTTPS verification.',
      });
      return;
    }
    setDownloadNotice({
      ok: true,
      text: isAr
        ? `بدأ التحميل المباشر للملف ${asset.name}. شغّله بعد اكتمال التنزيل لإكمال التثبيت.`
        : `Direct download started for ${asset.name}. Run the installer once finished.`,
    });
  };

  const readyVersion = catalog?.status === 'ready' ? catalog.version : APP_VERSION;
  const primaryAsset =
    catalog?.status === 'ready' ? (catalog.exeAsset ?? catalog.msiAsset) : null;
  const exeAsset = catalog?.status === 'ready' ? catalog.exeAsset : null;
  const msiAsset = catalog?.status === 'ready' ? catalog.msiAsset : null;

  const requirements = [
    {
      labelAr: 'نظام التشغيل',
      labelEn: 'Operating System',
      value: isAr ? 'Windows 10 / 11 (معمارية 64-bit)' : 'Windows 10 / 11 (64-bit)',
    },
    {
      labelAr: 'الذاكرة العشوائية',
      labelEn: 'Memory (RAM)',
      value: isAr ? '4 جيجابايت كحد أدنى (8 جيجابايت مستحسن)' : '4 GB minimum (8 GB recommended)',
    },
    {
      labelAr: 'المساحة التخزينية',
      labelEn: 'Disk Space',
      value: isAr ? '500 ميجابايت للتطبيق والبيانات الأولية' : '500 MB free space',
    },
    {
      labelAr: 'قاعدة البيانات المحلية',
      labelEn: 'Local Database',
      value: isAr ? 'SQLite WAL مدمجة (لا تتطلب تثبيت خادم)' : 'Embedded SQLite WAL (no server setup)',
    },
    {
      labelAr: 'الأجهزة الملحقة',
      labelEn: 'Peripherals',
      value: isAr
        ? 'قارئ باركود USB وطابعات الإيصالات الحرارية والملصقات'
        : 'USB HID barcode scanners & thermal printers',
    },
    {
      labelAr: 'الاتصال بالإنترنت',
      labelEn: 'Connectivity',
      value: isAr
        ? 'يعمل بالكامل دون إنترنت مع مزامنة سحابية عند التوفر'
        : 'Full offline operation; syncs when online',
    },
  ];

  return (
    <div className="min-h-screen bg-[var(--canvas)] text-[var(--text-primary)] flex flex-col">
      {/* Strict 3-Zone Top Navigation Bar */}
      <header className="sticky top-0 z-30 h-16 border-b border-[var(--border-hairline)] bg-[var(--surface)]/95 backdrop-blur-sm">
        <div className="max-w-[1200px] mx-auto h-full px-5 md:px-8 flex items-center justify-between gap-8">
          <a
            href="#download"
            className="flex items-center gap-2.5 text-base font-bold tracking-tight text-[var(--text-primary)] whitespace-nowrap shrink-0"
          >
            <BrandLogo branding={branding} size="sm" alt={SYSTEM_BRAND.name} />
            <span dir="ltr">{SYSTEM_BRAND.name}</span>
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-[var(--text-secondary)]">
            <a href="#download" className="hover:text-[var(--text-primary)] hover:underline underline-offset-4 whitespace-nowrap shrink-0">
              {isAr ? 'التحميل' : 'Download'}
            </a>
            <a href="#capabilities" className="hover:text-[var(--text-primary)] hover:underline underline-offset-4 whitespace-nowrap shrink-0">
              {isAr ? 'المزايا' : 'Capabilities'}
            </a>
            <a href="#requirements" className="hover:text-[var(--text-primary)] hover:underline underline-offset-4 whitespace-nowrap shrink-0">
              {isAr ? 'المتطلبات' : 'Requirements'}
            </a>
            <a href="#install" className="hover:text-[var(--text-primary)] hover:underline underline-offset-4 whitespace-nowrap shrink-0">
              {isAr ? 'طريقة التثبيت' : 'Install Guide'}
            </a>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onToggleLanguage}
              className="h-9 px-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-[var(--text-primary)] text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Languages className="w-3.5 h-3.5" />
              <span>{isAr ? 'English' : 'العربية'}</span>
            </button>
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={isAr ? 'تبديل المظهر' : 'Toggle theme'}
              className="h-9 w-9 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-[var(--text-primary)] flex items-center justify-center cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero Section */}
        <section
          id="download"
          className="border-b border-[var(--border-hairline)] bg-[var(--surface)]"
        >
          <div className="max-w-[1200px] mx-auto px-5 md:px-8 py-14 md:py-20 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
            {/* Hero Copy & Direct Download Action */}
            <div className="lg:col-span-6 flex flex-col justify-center space-y-6">
              <div className="space-y-4">
                <div className="text-xs font-medium text-[var(--text-muted)] flex flex-wrap items-center gap-2">
                  <span>{isAr ? 'نسخة Windows لسطح المكتب' : 'Windows Desktop Edition'}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums" dir="ltr">
                    v{readyVersion}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{isAr ? 'تحميل مباشر بدون GitHub' : 'Direct download, no GitHub required'}</span>
                </div>

                <h1
                  className="font-bold tracking-tight leading-[1.12] text-balance text-[var(--text-primary)]"
                  style={{ fontSize: 'clamp(2.1rem, 3.8vw, 3.25rem)' }}
                >
                  {isAr
                    ? `حمّل ${SYSTEM_BRAND.name} مباشرة على جهازك`
                    : `Download ${SYSTEM_BRAND.name} directly for Windows`}
                </h1>

                <p className="text-[15px] md:text-base text-[var(--text-secondary)] leading-relaxed max-w-[54ch]">
                  {isAr
                    ? 'برنامج مكتبي سريع يعمل بالكامل دون إنترنت مع قاعدة بيانات SQLite مستقلة لكل فرع، محاسبة قيد مزدوج بعملة SDG، وحماية صارمة لتواريخ الصلاحية بنظام FEFO.'
                    : 'Fast, offline-first desktop ERP built with an isolated SQLite WAL database per branch, double-entry SDG accounting, and strict FEFO expiry protection.'}
                </p>
              </div>

              {/* Primary Direct Download Action */}
              <div className="space-y-3 pt-1">
                <div className="flex flex-wrap items-center gap-3">
                  {primaryAsset ? (
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => handleDownloadAsset(primaryAsset)}
                      className="h-12 px-6 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-65 text-white dark:text-[#0B1117] text-sm font-semibold inline-flex items-center gap-2.5 cursor-pointer whitespace-nowrap transition-colors"
                    >
                      <Download className="w-4 h-4 shrink-0" />
                      <span>
                        {isAr
                          ? `تحميل مباشر لـ Windows (.${primaryAsset.format})`
                          : `Download for Windows (.${primaryAsset.format})`}
                      </span>
                    </button>
                  ) : loading ? (
                    <button
                      type="button"
                      disabled
                      className="h-12 px-6 rounded-lg bg-[var(--surface-subtle)] border border-[var(--border-hairline)] text-[var(--text-muted)] text-sm font-semibold inline-flex items-center gap-2.5 whitespace-nowrap"
                    >
                      <Download className="w-4 h-4 shrink-0" />
                      <span>{isAr ? 'جاري فحص الإصدار المتاح...' : 'Checking installer...'}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled
                      className="h-12 px-5 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-[var(--text-muted)] text-xs font-semibold inline-flex items-center gap-2 cursor-not-allowed whitespace-nowrap"
                    >
                      <Download className="w-4 h-4 shrink-0" />
                      <span>{isAr ? 'مثبّت Windows غير منشور بعد' : 'Windows installer not published yet'}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => void loadCatalog()}
                    className="h-12 px-4 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] hover:bg-[var(--canvas)] text-xs font-medium text-[var(--text-secondary)] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                    <span>{isAr ? 'تحديث الحالة' : 'Refresh'}</span>
                  </button>
                </div>

                {/* Honest live release status line */}
                <div className="text-xs text-[var(--text-muted)] space-y-1.5">
                  {!loading && catalog?.status === 'ready' && (
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="inline-flex items-center gap-1 text-[#16A34A] dark:text-[#22C55E] font-medium">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {isAr ? `الإصدار v${catalog.version} جاهز للتحميل المباشر` : `v${catalog.version} ready for direct download`}
                      </span>
                      {primaryAsset?.sizeBytes && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums" dir="ltr">
                            {formatSizeMb(primaryAsset.sizeBytes)}
                          </span>
                        </>
                      )}
                      {catalog.signed && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1">
                            <ShieldCheck className="w-3.5 h-3.5 text-[var(--accent)]" />
                            {isAr ? 'موقّع رقمياً' : 'Signed'}
                          </span>
                        </>
                      )}
                    </div>
                  )}

                  {!loading && catalog?.status === 'no_release' && (
                    <div className="text-[var(--text-secondary)] leading-relaxed">
                      {isAr
                        ? 'لم يتم نشر ملف التثبيت (exe / msi) من سير عمل بناء Windows بعد. فور نشر الإصدار سيتفعل زر التحميل المباشر تلقائياً.'
                        : 'No Windows installer (.exe / .msi) has been published from the Windows release workflow yet. This download button unlocks automatically once published.'}
                    </div>
                  )}

                  <div className="text-[var(--text-muted)] leading-relaxed pt-1">
                    {isAr
                      ? 'لحماية بيانات الصيدلية، يعمل النظام حصرياً عبر تطبيق سطح المكتب لـ Windows — تم تعطيل تسجيل الدخول من الموقع الإلكتروني.'
                      : 'For pharmacy data security, access is exclusive to the Windows desktop application. Web login is disabled.'}
                  </div>

                  {!loading && catalog?.status === 'error' && (
                    <div className="text-[#D97706] dark:text-[#F59E0B]">
                      {isAr ? catalog.errorAr : catalog.errorEn}
                    </div>
                  )}

                  {downloadNotice && (
                    <div
                      role="status"
                      className={`font-medium ${
                        downloadNotice.ok ? 'text-[var(--accent)]' : 'text-[#D97706] dark:text-[#F59E0B]'
                      }`}
                    >
                      {downloadNotice.text}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Hero Visual Showcase */}
            <div className="lg:col-span-6 flex items-stretch">
              <div className="w-full min-h-[260px] lg:min-h-[380px] rounded-xl border border-[var(--border-hairline)] overflow-hidden bg-[var(--surface-subtle)] relative">
                {!showcaseFailed ? (
                  <img
                    src={DESKTOP_SHOWCASE_URL}
                    alt={
                      isAr
                        ? `محطة عمل صيدلية عصرية تعمل بنظام ${SYSTEM_BRAND.name}`
                        : `Modern pharmacy dispensing desk running ${SYSTEM_BRAND.name}`
                    }
                    referrerPolicy="no-referrer"
                    onError={() => setShowcaseFailed(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div
                    className="w-full h-full flex flex-col items-center justify-center p-8 text-center gap-4"
                    style={{
                      background:
                        'linear-gradient(145deg, var(--accent-soft) 0%, var(--surface-subtle) 100%)',
                    }}
                  >
                    <BrandLogo branding={branding} size="xl" alt={SYSTEM_BRAND.name} />
                    <div className="text-lg font-bold text-[var(--text-primary)]" dir="ltr">{SYSTEM_BRAND.name}</div>
                    <div className="text-xs text-[var(--text-muted)]">Windows 10 / 11 · SQLite WAL</div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* Asymmetric Capabilities Bento Grid */}
        <section id="capabilities" className="max-w-[1200px] mx-auto px-5 md:px-8 py-16 md:py-20 space-y-8">
          <div className="space-y-2 max-w-2xl">
            <h2 className="text-2xl md:text-3xl font-bold tracking-tight text-balance">
              {isAr ? 'مصمم خصيصاً لتشغيل الصيدليات وسلاسل الفروع' : 'Built for reliable pharmacy operations'}
            </h2>
            <p className="text-sm text-[var(--text-secondary)]">
              {isAr
                ? 'كل عملية بيع أو صرف أو قيد محاسبي تُنفذ محلياً بسرعة فائقة وتحفظ سلامة السجل المالي والدوائي.'
                : 'Every sale, dispense, and journal entry commits locally with strict data and patient-safety controls.'}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <article className="md:col-span-2 surface-panel rounded-xl p-7 space-y-3">
              <div className="text-xs font-mono text-[var(--text-muted)]">01</div>
              <h3 className="text-lg font-bold">
                {isAr ? 'العمل الكامل دون إنترنت مع مزامنة آمنة' : 'Offline-first continuity with cloud sync'}
              </h3>
              <p className="text-sm text-[var(--text-secondary)] leading-relaxed max-w-[60ch]">
                {isAr
                  ? 'يمتلك كل فرع قاعدة بيانات SQLite بوضع WAL مستقلة تماماً. يستمر الكاشير في الصرف والطباعة حتى عند انقطاع الشبكة، وتُرسل العمليات عبر طابور مزامنة يمنع التكرار عند عودة الاتصال.'
                  : 'Each branch runs an independent SQLite WAL database. Point-of-sale billing and printing continue uninterrupted offline, queuing idempotent events for cloud sync once connectivity returns.'}
              </p>
            </article>

            <article className="surface-panel rounded-xl p-7 space-y-3">
              <div className="text-xs font-mono text-[var(--text-muted)]">02</div>
              <h3 className="text-lg font-bold">
                {isAr ? 'حماية الصلاحية بنظام FEFO' : 'FEFO expiry protection'}
              </h3>
              <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
                {isAr
                  ? 'صرف التشغيلات الأقرب انتهاءً تلقائياً مع حظر تام لبيع أو تحويل أي دواء منتهي الصلاحية.'
                  : 'Automatically dispenses earliest valid batches first and blocks selling or transferring expired stock.'}
              </p>
            </article>

            <article className="surface-panel rounded-xl p-7 space-y-3">
              <div className="text-xs font-mono text-[var(--text-muted)]">03</div>
              <h3 className="text-lg font-bold">
                {isAr ? 'محاسبة القيد المزدوج (SDG)' : 'Double-entry SDG accounting'}
              </h3>
              <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
                {isAr
                  ? 'قيود يومية متوازنة، ميزان مراجعة، قائمة دخل، مطابقة ورديات الصناديق وكشوف حسابات العملاء والموردين.'
                  : 'Balanced journals, trial balance, P&L statements, cashbox shift reconciliation, and party statements.'}
              </p>
            </article>

            <article className="md:col-span-2 surface-panel rounded-xl p-7 space-y-3">
              <div className="text-xs font-mono text-[var(--text-muted)]">04</div>
              <h3 className="text-lg font-bold">
                {isAr ? 'عزل المؤسسات، الهوية المخصصة، والتدقيق' : 'Tenant isolation, custom branding & audit trail'}
              </h3>
              <p className="text-sm text-[var(--text-secondary)] leading-relaxed max-w-[60ch]">
                {isAr
                  ? 'إدارة عدة مؤسسات وفروع بصلاحيات 8 أدوار وظيفية، سجل تدقيق متسلسل بالتشفير، واجهة عربية وإنجليزية كاملة، وإمكانية تخصيص شعار واسم الصيدلية من الإعدادات.'
                  : 'Manage independent organizations across 8 RBAC roles, hash-chained audit logs, full Arabic RTL and English LTR layouts, and customizable pharmacy logo and login branding.'}
              </p>
            </article>
          </div>
        </section>

        {/* Installer Options & System Requirements */}
        <section
          id="requirements"
          className="border-y border-[var(--border-hairline)] bg-[var(--surface)]"
        >
          <div className="max-w-[1200px] mx-auto px-5 md:px-8 py-16 md:py-20 grid grid-cols-1 lg:grid-cols-12 gap-10">
            <div className="lg:col-span-5 space-y-4">
              <h2 className="text-2xl font-bold tracking-tight">
                {isAr ? 'اختر صيغة المثبت المناسبة' : 'Choose your installer package'}
              </h2>
              <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
                {isAr
                  ? 'كلا الملفين يتضمنان البرنامج كاملاً ويدعمان اللغة العربية والإنجليزية أثناء التثبيت.'
                  : 'Both packages bundle the full desktop application with Arabic and English setup wizards.'}
              </p>

              <div className="space-y-3 pt-2">
                <div className="border border-[var(--border-hairline)] rounded-xl p-5 bg-[var(--surface-subtle)] space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="text-sm font-bold">
                      {isAr ? 'مثبت NSIS القياسي (.exe)' : 'NSIS Standard Installer (.exe)'}
                    </div>
                    <span className="text-xs font-medium text-[var(--accent)] whitespace-nowrap">
                      {isAr ? 'موصى به' : 'Recommended'}
                    </span>
                  </div>
                  <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                    {isAr
                      ? 'أفضل خيار لتثبيت البرنامج على أجهزة الكاشير والفروع الفردية بخطوات بسيطة.'
                      : 'Best for individual pharmacy counters and single-branch Windows PCs.'}
                  </p>
                  <button
                    type="button"
                    disabled={!exeAsset}
                    onClick={() => handleDownloadAsset(exeAsset)}
                    className="h-9 px-4 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:bg-[var(--surface)] disabled:border disabled:border-[var(--border-hairline)] disabled:text-[var(--text-muted)] disabled:cursor-not-allowed text-white dark:text-[#0B1117] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>
                      {exeAsset
                        ? isAr
                          ? `تنزيل .exe مباشرة${formatSizeMb(exeAsset.sizeBytes) ? ` (${formatSizeMb(exeAsset.sizeBytes)})` : ''}`
                          : `Direct .exe Download${formatSizeMb(exeAsset.sizeBytes) ? ` (${formatSizeMb(exeAsset.sizeBytes)})` : ''}`
                        : isAr
                          ? 'غير منشور بعد (.exe)'
                          : 'Not published yet (.exe)'}
                    </span>
                  </button>
                </div>

                <div className="border border-[var(--border-hairline)] rounded-xl p-5 bg-[var(--surface-subtle)] space-y-3">
                  <div className="text-sm font-bold">
                    {isAr ? 'حزمة المؤسسات MSI (.msi)' : 'Enterprise Package (.msi)'}
                  </div>
                  <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                    {isAr
                      ? 'مناسبة لفرق تقنية المعلومات لتوزيع البرنامج عبر سياسات الشبكة لعدة فروع.'
                      : 'Built for IT administrators deploying across multiple branches via Group Policy.'}
                  </p>
                  <button
                    type="button"
                    disabled={!msiAsset}
                    onClick={() => handleDownloadAsset(msiAsset)}
                    className="h-9 px-4 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface)] hover:bg-[var(--canvas)] disabled:text-[var(--text-muted)] disabled:cursor-not-allowed text-xs font-semibold text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>
                      {msiAsset
                        ? isAr
                          ? `تنزيل .msi مباشرة${formatSizeMb(msiAsset.sizeBytes) ? ` (${formatSizeMb(msiAsset.sizeBytes)})` : ''}`
                          : `Direct .msi Download${formatSizeMb(msiAsset.sizeBytes) ? ` (${formatSizeMb(msiAsset.sizeBytes)})` : ''}`
                        : isAr
                          ? 'غير منشور بعد (.msi)'
                          : 'Not published yet (.msi)'}
                    </span>
                  </button>
                </div>
              </div>
            </div>

            <div className="lg:col-span-7 space-y-4">
              <h2 className="text-2xl font-bold tracking-tight">
                {isAr ? 'متطلبات التشغيل' : 'System requirements'}
              </h2>
              <div className="border border-[var(--border-hairline)] rounded-xl overflow-hidden bg-[var(--surface)]">
                <table className="w-full text-sm border-collapse">
                  <tbody className="divide-y divide-[var(--border-hairline)]">
                    {requirements.map((row) => (
                      <tr key={row.labelEn}>
                        <td className="py-3.5 px-5 font-semibold text-[var(--text-primary)] whitespace-nowrap w-[38%]">
                          {isAr ? row.labelAr : row.labelEn}
                        </td>
                        <td className="py-3.5 px-5 text-[var(--text-secondary)]">
                          {row.value}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </section>

        {/* 3-Step Installation Guide */}
        <section id="install" className="max-w-[1200px] mx-auto px-5 md:px-8 py-16 md:py-20 space-y-8">
          <div className="space-y-2 max-w-2xl">
            <h2 className="text-2xl md:text-3xl font-bold tracking-tight">
              {isAr ? 'التثبيت في ثلاث خطوات' : 'Ready in three steps'}
            </h2>
            <p className="text-sm text-[var(--text-secondary)]">
              {isAr
                ? 'لا حاجة لحساب GitHub أو معرفة تقنية متقدمة — يحمل الموظف المثبت ويشغّله مباشرة.'
                : 'No GitHub account or technical setup required for branch staff.'}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {[
              {
                num: '01',
                titleAr: 'التحميل المباشر',
                titleEn: 'Download installer',
                bodyAr: 'اضغط زر التحميل أعلاه للحصول على آخر إصدار من ملف التثبيت عبر اتصال HTTPS مشفّر.',
                bodyEn: 'Click Download above to fetch the latest Windows installer over HTTPS.',
              },
              {
                num: '02',
                titleAr: 'التشغيل والموافقة',
                titleEn: 'Run setup wizard',
                bodyAr: 'افتح الملف واتبع معالج التثبيت بالعربية أو الإنجليزية. تُحفظ بيانات الفروع السابقة عند الترقية.',
                bodyEn: 'Launch the wizard in Arabic or English. Existing branch databases stay preserved during upgrades.',
              },
              {
                num: '03',
                titleAr: 'تسجيل الدخول والعمل',
                titleEn: 'Sign in & operate',
                bodyAr: 'شغّل التطبيق من سطح المكتب، اختر شعار واسم الصيدلية من الإعدادات وابدأ البيع دون إنترنت.',
                bodyEn: 'Open from your desktop shortcut, customize your pharmacy logo and name, and start billing offline.',
              },
            ].map((step) => (
              <div key={step.num} className="space-y-2 border-t border-[var(--border-hairline)] pt-5">
                <div className="text-xs font-mono text-[var(--accent)] font-semibold">{step.num}</div>
                <h3 className="text-base font-bold">{isAr ? step.titleAr : step.titleEn}</h3>
                <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
                  {isAr ? step.bodyAr : step.bodyEn}
                </p>
              </div>
            ))}
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-[var(--border-hairline)] bg-[var(--surface)]">
        <div className="max-w-[1200px] mx-auto px-5 md:px-8 py-8 flex flex-wrap items-center justify-between gap-4 text-xs text-[var(--text-muted)]">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-semibold text-[var(--text-primary)]" dir="ltr">{SYSTEM_BRAND.name}</span>
            {orgName !== SYSTEM_BRAND.name && (
              <>
                <span aria-hidden="true">·</span>
                <span>{orgName}</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums" dir="ltr">v{readyVersion}</span>
            {supportNote && (
              <>
                <span aria-hidden="true">·</span>
                <span>{supportNote}</span>
              </>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onToggleLanguage}
              className="h-8 px-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-[var(--text-primary)] font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Languages className="w-3.5 h-3.5" />
              <span>{isAr ? 'English' : 'العربية'}</span>
            </button>
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={isAr ? 'تبديل المظهر' : 'Toggle theme'}
              className="h-8 w-8 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-[var(--text-primary)] flex items-center justify-center cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
