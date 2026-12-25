import {
  nativeCheckAppUpdate,
  nativeInstallAppUpdate,
} from '../bridge/desktopBridge';

export type UpdateChannel = 'stable' | 'beta';

export const APP_VERSION = '0.4.2';
export const UPDATER_STORAGE_KEY = 'pharmacy_erp_updater_v1';
export const DEFAULT_GITHUB_RELEASES_URL =
  'https://api.github.com/repos/Taom2026/Pharmacy-Erp/releases/latest';

export interface UpdaterConfig {
  channel: UpdateChannel;
  sourceUrl: string;
  autoCheckOnStart: boolean;
  lastCheckedAt: string | null;
  lastAvailableVersion: string | null;
}

export interface AvailableUpdateInfo {
  version: string;
  releaseNotes: string;
  publishedAt: string | null;
  downloadUrl: string | null;
  fileName: string | null;
  signaturePresent: boolean;
  sourceType: 'native_tauri' | 'tauri_manifest' | 'github_release';
}

export type UpdateCheckResult =
  | { status: 'up_to_date'; currentVersion: string; checkedAt: string }
  | { status: 'update_available'; currentVersion: string; checkedAt: string; update: AvailableUpdateInfo }
  | { status: 'no_release'; currentVersion: string; checkedAt: string }
  | { status: 'error'; errorAr: string; errorEn: string };

const TRUSTED_DOWNLOAD_HOSTS = new Set([
  'github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
]);

export const DEFAULT_UPDATER_CONFIG: UpdaterConfig = {
  channel: 'stable',
  sourceUrl: DEFAULT_GITHUB_RELEASES_URL,
  autoCheckOnStart: true,
  lastCheckedAt: null,
  lastAvailableVersion: null,
};

export function validateHttpsUpdateUrl(raw: string): { ok: true; url: URL } | { ok: false; errorAr: string; errorEn: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return {
      ok: false,
      errorAr: 'يرجى إدخال رابط HTTPS صالح لمصدر التحديث.',
      errorEn: 'Please enter a valid HTTPS update source URL.',
    };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      ok: false,
      errorAr: 'صيغة الرابط غير صحيحة.',
      errorEn: 'Invalid URL format.',
    };
  }
  if (parsed.protocol !== 'https:') {
    return {
      ok: false,
      errorAr: 'مسموح فقط بروابط HTTPS المشفّرة لضمان أمان التحديثات.',
      errorEn: 'Only encrypted HTTPS URLs are permitted for desktop updates.',
    };
  }
  if (parsed.username || parsed.password) {
    return {
      ok: false,
      errorAr: 'لا يُسمح بتضمين بيانات الدخول داخل رابط التحديث.',
      errorEn: 'Embedded credentials in update URLs are not allowed.',
    };
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host === '0.0.0.0' ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    host.startsWith('169.254.') ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host)
  ) {
    return {
      ok: false,
      errorAr: 'تم حظر عناوين الشبكة المحلية أو الخاصة كمصدر تحديث سحابي.',
      errorEn: 'Local or private network addresses are blocked for cloud updates.',
    };
  }
  return { ok: true, url: parsed };
}

function isAllowedInstallerUrl(raw: string, manifestHost: string): boolean {
  const res = validateHttpsUpdateUrl(raw);
  if (!res.ok) return false;
  const dlHost = res.url.hostname.toLowerCase();
  return dlHost === manifestHost.toLowerCase() || TRUSTED_DOWNLOAD_HOSTS.has(dlHost);
}

export function compareSemver(a: string, b: string): number {
  const parse = (v: string) =>
    v
      .trim()
      .replace(/^v/i, '')
      .split('-')[0]
      .split('.')
      .slice(0, 3)
      .map((n) => (Number.isFinite(Number(n)) ? Number(n) : 0));
  const pa = parse(a);
  const pb = parse(b);
  for (let i = 0; i < 3; i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }
  return 0;
}

export function loadUpdaterConfig(): UpdaterConfig {
  try {
    const raw = localStorage.getItem(UPDATER_STORAGE_KEY);
    if (!raw) return DEFAULT_UPDATER_CONFIG;
    const parsed = JSON.parse(raw) as Partial<UpdaterConfig>;
    if (!parsed || typeof parsed !== 'object') return DEFAULT_UPDATER_CONFIG;
    const channel: UpdateChannel = parsed.channel === 'beta' ? 'beta' : 'stable';
    const rawUrl = typeof parsed.sourceUrl === 'string' ? parsed.sourceUrl.trim() : '';
    const sourceUrl = validateHttpsUpdateUrl(rawUrl).ok
      ? rawUrl
      : DEFAULT_UPDATER_CONFIG.sourceUrl;
    return {
      channel,
      sourceUrl,
      autoCheckOnStart:
        typeof parsed.autoCheckOnStart === 'boolean'
          ? parsed.autoCheckOnStart
          : DEFAULT_UPDATER_CONFIG.autoCheckOnStart,
      lastCheckedAt: typeof parsed.lastCheckedAt === 'string' ? parsed.lastCheckedAt : null,
      lastAvailableVersion:
        typeof parsed.lastAvailableVersion === 'string' ? parsed.lastAvailableVersion : null,
    };
  } catch {
    return DEFAULT_UPDATER_CONFIG;
  }
}

export function saveUpdaterConfig(config: UpdaterConfig): void {
  try {
    localStorage.setItem(UPDATER_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage quota errors
  }
}

export async function checkForCloudUpdate(
  config: UpdaterConfig,
  currentVersion: string = APP_VERSION,
): Promise<UpdateCheckResult> {
  const checkedAt = new Date().toISOString();

  // 1. Prefer native signed Tauri updater command when compiled with the updater plugin
  const nativeRes = await nativeCheckAppUpdate();
  if (nativeRes.ok && nativeRes.data) {
    const nv = nativeRes.data;
    if (nv.available && nv.version && compareSemver(nv.version, currentVersion) > 0) {
      return {
        status: 'update_available',
        currentVersion,
        checkedAt,
        update: {
          version: nv.version.replace(/^v/i, ''),
          releaseNotes: (nv.notes ?? '').slice(0, 4000),
          publishedAt: nv.pub_date ?? null,
          downloadUrl: null,
          fileName: null,
          signaturePresent: true,
          sourceType: 'native_tauri',
        },
      };
    }
    return { status: 'up_to_date', currentVersion, checkedAt };
  }

  // 2. HTTPS cloud manifest check (Tauri latest.json or GitHub Releases API)
  const urlCheck = validateHttpsUpdateUrl(config.sourceUrl);
  if (!urlCheck.ok) {
    return { status: 'error', errorAr: urlCheck.errorAr, errorEn: urlCheck.errorEn };
  }

  const targetUrl = new URL(urlCheck.url.toString());
  if (!targetUrl.hostname.toLowerCase().includes('api.github.com')) {
    targetUrl.searchParams.set('channel', config.channel);
    targetUrl.searchParams.set('currentVersion', currentVersion);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);

  try {
    const response = await fetch(targetUrl.toString(), {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      signal: controller.signal,
    });

    if (response.status === 204) {
      return { status: 'up_to_date', currentVersion, checkedAt };
    }
    if (response.status === 404) {
      return { status: 'no_release', currentVersion, checkedAt };
    }
    if (!response.ok) {
      return {
        status: 'error',
        errorAr: `تعذّر فحص التحديثات (رمز الخادم: ${response.status}).`,
        errorEn: `Update check failed (HTTP ${response.status}).`,
      };
    }

    const data = (await response.json()) as Record<string, unknown>;
    const manifestHost = urlCheck.url.hostname;

    // Format A: Tauri v2 updater manifest ({ version, notes, pub_date, platforms: { 'windows-x86_64': { url, signature } } })
    if (typeof data.version === 'string' && data.platforms && typeof data.platforms === 'object') {
      const latestVersion = data.version.trim().replace(/^v/i, '');
      if (compareSemver(latestVersion, currentVersion) <= 0) {
        return { status: 'up_to_date', currentVersion, checkedAt };
      }
      const platforms = data.platforms as Record<string, { url?: unknown; signature?: unknown } | undefined>;
      const win = platforms['windows-x86_64'];
      const rawDlUrl = typeof win?.url === 'string' ? win.url.trim() : '';
      const safeDlUrl = rawDlUrl && isAllowedInstallerUrl(rawDlUrl, manifestHost) ? rawDlUrl : null;
      const sigPresent = typeof win?.signature === 'string' && win.signature.trim().length > 20;

      return {
        status: 'update_available',
        currentVersion,
        checkedAt,
        update: {
          version: latestVersion,
          releaseNotes: typeof data.notes === 'string' ? data.notes.slice(0, 4000) : '',
          publishedAt: typeof data.pub_date === 'string' ? data.pub_date : null,
          downloadUrl: safeDlUrl,
          fileName: safeDlUrl ? safeDlUrl.split('/').pop()?.split('?')[0] ?? null : null,
          signaturePresent: sigPresent,
          sourceType: 'tauri_manifest',
        },
      };
    }

    // Format B: GitHub Releases API ({ tag_name, body, published_at, assets: [...] })
    if (typeof data.tag_name === 'string') {
      const latestVersion = data.tag_name.trim().replace(/^v/i, '');
      if (compareSemver(latestVersion, currentVersion) <= 0) {
        return { status: 'up_to_date', currentVersion, checkedAt };
      }
      const assets = Array.isArray(data.assets)
        ? (data.assets as Array<{ name?: unknown; browser_download_url?: unknown }>)
        : [];
      const winAsset = assets.find((a) => {
        const name = typeof a.name === 'string' ? a.name.toLowerCase() : '';
        return name.endsWith('.exe') || name.endsWith('.msi');
      });
      const sigAsset = assets.find((a) => {
        const name = typeof a.name === 'string' ? a.name.toLowerCase() : '';
        return name.endsWith('.sig');
      });
      const rawAssetUrl =
        typeof winAsset?.browser_download_url === 'string'
          ? winAsset.browser_download_url.trim()
          : '';
      const safeAssetUrl =
        rawAssetUrl && isAllowedInstallerUrl(rawAssetUrl, manifestHost) ? rawAssetUrl : null;

      return {
        status: 'update_available',
        currentVersion,
        checkedAt,
        update: {
          version: latestVersion,
          releaseNotes: typeof data.body === 'string' ? data.body.slice(0, 4000) : '',
          publishedAt: typeof data.published_at === 'string' ? data.published_at : null,
          downloadUrl: safeAssetUrl,
          fileName: typeof winAsset?.name === 'string' ? winAsset.name : null,
          signaturePresent: Boolean(sigAsset),
          sourceType: 'github_release',
        },
      };
    }

    return { status: 'up_to_date', currentVersion, checkedAt };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return {
        status: 'error',
        errorAr: 'انتهت مهلة الاتصال بخادم التحديثات. تحقق من اتصال الإنترنت.',
        errorEn: 'Update check timed out. Please verify your internet connection.',
      };
    }
    return {
      status: 'error',
      errorAr: 'تعذّر الوصول إلى خادم التحديثات السحابي حالياً.',
      errorEn: 'Unable to reach the cloud update server right now.',
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function installVerifiedUpdateViaShell(): Promise<{ ok: boolean; reason?: string }> {
  const res = await nativeInstallAppUpdate();
  if (res.ok) return { ok: true };
  return { ok: false, reason: res.reason };
}

export function triggerSafeInstallerDownload(downloadUrl: string, manifestSourceUrl: string): boolean {
  const manifestCheck = validateHttpsUpdateUrl(manifestSourceUrl);
  const manifestHost = manifestCheck.ok ? manifestCheck.url.hostname : '';
  if (!isAllowedInstallerUrl(downloadUrl, manifestHost)) {
    return false;
  }
  const a = document.createElement('a');
  a.href = downloadUrl;
  a.rel = 'noopener noreferrer';
  a.download = '';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  return true;
}

export interface DownloadAssetInfo {
  name: string;
  url: string;
  sizeBytes: number | null;
  format: 'exe' | 'msi';
}

export type DownloadCatalogResult =
  | {
      status: 'ready';
      version: string;
      publishedAt: string | null;
      releaseNotes: string;
      signed: boolean;
      exeAsset: DownloadAssetInfo | null;
      msiAsset: DownloadAssetInfo | null;
    }
  | { status: 'no_release' }
  | { status: 'error'; errorAr: string; errorEn: string };

export async function fetchLatestDownloadCatalog(
  sourceUrl: string,
  channel: UpdateChannel = 'stable',
): Promise<DownloadCatalogResult> {
  const urlCheck = validateHttpsUpdateUrl(sourceUrl);
  if (!urlCheck.ok) {
    return { status: 'error', errorAr: urlCheck.errorAr, errorEn: urlCheck.errorEn };
  }

  const targetUrl = new URL(urlCheck.url.toString());
  const isGithubLatestEndpoint =
    targetUrl.hostname.toLowerCase() === 'api.github.com' &&
    /\/releases\/latest\/?$/i.test(targetUrl.pathname);

  if (isGithubLatestEndpoint && channel === 'beta') {
    targetUrl.pathname = targetUrl.pathname.replace(/\/releases\/latest\/?$/i, '/releases');
    targetUrl.searchParams.set('per_page', '10');
  } else if (!targetUrl.hostname.toLowerCase().includes('api.github.com')) {
    targetUrl.searchParams.set('channel', channel);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);

  try {
    const response = await fetch(targetUrl.toString(), {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      signal: controller.signal,
    });

    if (response.status === 204 || response.status === 404) {
      return { status: 'no_release' };
    }
    if (!response.ok) {
      return {
        status: 'error',
        errorAr: `تعذّر التحقق من توفر حزمة التثبيت حالياً (HTTP ${response.status}).`,
        errorEn: `Unable to check installer availability right now (HTTP ${response.status}).`,
      };
    }

    const rawJson = (await response.json()) as unknown;
    const manifestHost = urlCheck.url.hostname;

    let data: Record<string, unknown> | null = null;
    if (Array.isArray(rawJson)) {
      const candidate = rawJson.find((item) => {
        if (!item || typeof item !== 'object') return false;
        const rec = item as Record<string, unknown>;
        if (rec.draft === true) return false;
        if (typeof rec.tag_name !== 'string') return false;
        const assets = Array.isArray(rec.assets) ? rec.assets : [];
        return assets.some((a) => {
          const name =
            a && typeof a === 'object' && typeof (a as { name?: unknown }).name === 'string'
              ? (a as { name: string }).name.toLowerCase()
              : '';
          return name.endsWith('.exe') || name.endsWith('.msi');
        });
      });
      if (!candidate) {
        return { status: 'no_release' };
      }
      data = candidate as Record<string, unknown>;
    } else if (rawJson && typeof rawJson === 'object') {
      data = rawJson as Record<string, unknown>;
    }

    if (!data) {
      return { status: 'no_release' };
    }

    // Tauri v2 manifest format
    if (typeof data.version === 'string' && data.platforms && typeof data.platforms === 'object') {
      const version = data.version.trim().replace(/^v/i, '');
      const platforms = data.platforms as Record<string, { url?: unknown; signature?: unknown } | undefined>;
      const win = platforms['windows-x86_64'];
      const rawUrl = typeof win?.url === 'string' ? win.url.trim() : '';
      const validUrl = rawUrl && isAllowedInstallerUrl(rawUrl, manifestHost) ? rawUrl : '';
      const fileName = validUrl ? validUrl.split('/').pop()?.split('?')[0] ?? 'Pharmacy-Chain-ERP-Setup.exe' : '';
      const isMsi = fileName.toLowerCase().endsWith('.msi');
      const asset: DownloadAssetInfo | null = validUrl
        ? {
            name: fileName,
            url: validUrl,
            sizeBytes: null,
            format: isMsi ? 'msi' : 'exe',
          }
        : null;
      return {
        status: 'ready',
        version,
        publishedAt: typeof data.pub_date === 'string' ? data.pub_date : null,
        releaseNotes: typeof data.notes === 'string' ? data.notes.slice(0, 4000) : '',
        signed: typeof win?.signature === 'string' && win.signature.trim().length > 20,
        exeAsset: asset?.format === 'exe' ? asset : null,
        msiAsset: asset?.format === 'msi' ? asset : null,
      };
    }

    // Release API asset format (invisible to end users — direct file download only)
    if (typeof data.tag_name === 'string') {
      const version = data.tag_name.trim().replace(/^v/i, '');
      const assets = Array.isArray(data.assets)
        ? (data.assets as Array<{ name?: unknown; browser_download_url?: unknown; size?: unknown }>)
        : [];
      const toAsset = (format: 'exe' | 'msi'): DownloadAssetInfo | null => {
        const match = assets.find((a) => {
          const name = typeof a.name === 'string' ? a.name.toLowerCase() : '';
          return name.endsWith(`.${format}`);
        });
        const raw = typeof match?.browser_download_url === 'string' ? match.browser_download_url.trim() : '';
        if (!raw || !isAllowedInstallerUrl(raw, manifestHost)) return null;
        return {
          name: typeof match?.name === 'string' ? match.name : `Pharmacy-Chain-ERP.${format}`,
          url: raw,
          sizeBytes: typeof match?.size === 'number' && Number.isFinite(match.size) ? match.size : null,
          format,
        };
      };
      const exeAsset = toAsset('exe');
      const msiAsset = toAsset('msi');
      const signed = assets.some((a) => {
        const name = typeof a.name === 'string' ? a.name.toLowerCase() : '';
        return name.endsWith('.sig');
      });
      if (!exeAsset && !msiAsset) {
        return { status: 'no_release' };
      }
      return {
        status: 'ready',
        version,
        publishedAt: typeof data.published_at === 'string' ? data.published_at : null,
        releaseNotes: typeof data.body === 'string' ? data.body.slice(0, 4000) : '',
        signed,
        exeAsset,
        msiAsset,
      };
    }

    return { status: 'no_release' };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return {
        status: 'error',
        errorAr: 'انتهت مهلة الاتصال بخادم التحميل. يرجى المحاولة لاحقاً.',
        errorEn: 'Connection to the download server timed out. Please retry.',
      };
    }
    return {
      status: 'error',
      errorAr: 'تعذّر الاتصال بخادم التحميل المباشر حالياً.',
      errorEn: 'Unable to reach the direct download server right now.',
    };
  } finally {
    clearTimeout(timer);
  }
}
