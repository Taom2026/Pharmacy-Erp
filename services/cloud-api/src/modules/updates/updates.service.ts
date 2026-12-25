import { Injectable } from '@nestjs/common';

export interface TauriUpdateManifest {
  version: string;
  notes: string;
  pub_date: string;
  platforms: {
    'windows-x86_64': {
      signature: string;
      url: string;
    };
  };
}

export interface UpdateStatusResponse {
  configured: boolean;
  channel: 'stable' | 'beta';
  latestVersion: string | null;
  pubDate: string | null;
  signed: boolean;
  updateAvailable: boolean;
}

const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

function parseCoreSemver(raw: string): [number, number, number] | null {
  const cleaned = raw.trim().replace(/^v/i, '');
  const base = cleaned.split('-')[0];
  const parts = base.split('.');
  if (parts.length !== 3) return null;
  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => !Number.isInteger(n) || n < 0)) return null;
  return [nums[0], nums[1], nums[2]];
}

function isNewerSemver(latest: string, current: string): boolean {
  const a = parseCoreSemver(latest);
  const b = parseCoreSemver(current);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] > b[i];
  }
  return false;
}

function isSafeHttpsUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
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
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

@Injectable()
export class UpdatesService {
  private readChannelConfig(channel: 'stable' | 'beta') {
    const prefix = channel === 'beta' ? 'UPDATE_BETA_' : 'UPDATE_';
    const version = (process.env[`${prefix}LATEST_VERSION`] ?? '').trim().replace(/^v/i, '');
    const url = (process.env[`${prefix}WINDOWS_URL`] ?? '').trim();
    const msiUrl = (process.env[`${prefix}WINDOWS_MSI_URL`] ?? '').trim();
    const signature = (process.env[`${prefix}WINDOWS_SIGNATURE`] ?? '').trim();
    const notes = (process.env[`${prefix}RELEASE_NOTES`] ?? '').trim().slice(0, 4000);
    const pubDate = (process.env[`${prefix}PUB_DATE`] ?? new Date().toISOString()).trim();

    const validVersion = SEMVER_RE.test(version);
    const validUrl = isSafeHttpsUrl(url);
    const validMsiUrl = isSafeHttpsUrl(msiUrl);
    const configured = validVersion && validUrl;

    return {
      configured,
      version: validVersion ? version : null,
      url: validUrl ? url : null,
      msiUrl: validMsiUrl ? msiUrl : null,
      signature,
      notes,
      pubDate,
    };
  }

  getDirectDownloadUrl(
    channel: 'stable' | 'beta' = 'stable',
    format: 'exe' | 'msi' = 'exe',
  ): { version: string; url: string; format: 'exe' | 'msi' } | null {
    const cfg = this.readChannelConfig(channel);
    if (!cfg.version) return null;
    const chosen = format === 'msi' ? cfg.msiUrl : cfg.url;
    if (!chosen) return null;
    return { version: cfg.version, url: chosen, format };
  }

  getManifest(
    channel: 'stable' | 'beta' = 'stable',
    currentVersion?: string,
  ): TauriUpdateManifest | null {
    const cfg = this.readChannelConfig(channel);
    if (!cfg.configured || !cfg.version || !cfg.url) return null;
    if (!cfg.signature) return null;
    if (currentVersion && !isNewerSemver(cfg.version, currentVersion)) return null;

    return {
      version: cfg.version,
      notes: cfg.notes,
      pub_date: cfg.pubDate,
      platforms: {
        'windows-x86_64': {
          signature: cfg.signature,
          url: cfg.url,
        },
      },
    };
  }

  getStatus(
    channel: 'stable' | 'beta' = 'stable',
    currentVersion?: string,
  ): UpdateStatusResponse {
    const cfg = this.readChannelConfig(channel);
    if (!cfg.configured || !cfg.version) {
      return {
        configured: false,
        channel,
        latestVersion: null,
        pubDate: null,
        signed: false,
        updateAvailable: false,
      };
    }

    return {
      configured: true,
      channel,
      latestVersion: cfg.version,
      pubDate: cfg.pubDate,
      signed: Boolean(cfg.signature),
      updateAvailable: currentVersion ? isNewerSemver(cfg.version, currentVersion) : false,
    };
  }
}
