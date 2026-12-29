import { DeviceRequestDto, LicenseStatusKind } from '../types/licensing';

export const LICENSE_FORMAT_PREFIX = 'TOMLIC1';
export const REVOCATION_FORMAT_PREFIX = 'TOMREV1';
export const MAX_LICENSE_BYTES = 16 * 1024;
export const MAX_REVOCATION_BYTES = 256 * 1024;

export interface EnvelopeValidationResult {
  ok: boolean;
  cleaned: string;
  error?: string;
}

function validateEnvelope(
  raw: string,
  expectedPrefix: string,
  maxBytes: number,
  kindLabel: string,
): EnvelopeValidationResult {
  const cleaned = raw.trim();
  if (!cleaned) {
    return { ok: false, cleaned: '', error: `${kindLabel} is empty.` };
  }
  const byteLen = new TextEncoder().encode(cleaned).length;
  if (byteLen > maxBytes) {
    return { ok: false, cleaned: '', error: `${kindLabel} exceeds maximum allowed size (${maxBytes} bytes).` };
  }
  const parts = cleaned.split('.');
  if (parts.length !== 3 || parts[0] !== expectedPrefix || !parts[1] || !parts[2]) {
    return {
      ok: false,
      cleaned: '',
      error: `Invalid ${kindLabel.toLowerCase()} format. Expected ${expectedPrefix}.<payload>.<signature>.`,
    };
  }
  const b64UrlRe = /^[A-Za-z0-9_-]+$/;
  if (!b64UrlRe.test(parts[1]) || !b64UrlRe.test(parts[2])) {
    return { ok: false, cleaned: '', error: `${kindLabel} contains invalid base64url characters.` };
  }
  return { ok: true, cleaned };
}

export function validateLicenseTokenFormat(raw: string): EnvelopeValidationResult {
  return validateEnvelope(raw, LICENSE_FORMAT_PREFIX, MAX_LICENSE_BYTES, 'Activation license');
}

export function validateRevocationTokenFormat(raw: string): EnvelopeValidationResult {
  return validateEnvelope(raw, REVOCATION_FORMAT_PREFIX, MAX_REVOCATION_BYTES, 'Revocation list');
}

export function validateInstallPasswordInput(raw: string): {
  ok: boolean;
  cleaned: string;
  error?: string;
} {
  const cleaned = raw.trim();
  if (!cleaned) {
    return {
      ok: false,
      cleaned: '',
      error: 'يرجى إدخال كلمة مرور التثبيت. / Please enter the installation password.',
    };
  }
  if (cleaned.length > 256) {
    return {
      ok: false,
      cleaned: '',
      error: 'كلمة المرور تتجاوز الحد المسموح. / Password exceeds maximum length.',
    };
  }
  return { ok: true, cleaned };
}

export function serializeDeviceRequestForExport(request: DeviceRequestDto): string {
  return `${JSON.stringify(request, null, 2)}\n`;
}

export function formatRemainingCooldown(lockedUntilEpochSecs: number | null, nowMs = Date.now()): number {
  if (!lockedUntilEpochSecs) return 0;
  const nowSecs = Math.floor(nowMs / 1000);
  return Math.max(0, lockedUntilEpochSecs - nowSecs);
}

export function formatCooldownLabel(seconds: number, isAr: boolean): string {
  if (seconds <= 0) return '';
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  if (mins > 0) {
    return isAr ? `${mins} د ${secs} ث` : `${mins}m ${secs}s`;
  }
  return isAr ? `${secs} ثانية` : `${secs}s`;
}

export function getLicenseStatusBadgeMeta(
  status: LicenseStatusKind,
  isAr: boolean,
): { label: string; toneClass: string } {
  switch (status) {
    case 'active':
      return {
        label: isAr ? 'مفعّل ومرتبط بالجهاز' : 'Activated & Bound',
        toneClass: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
      };
    case 'activation_required':
      return {
        label: isAr ? 'يتطلب كلمة مرور التثبيت' : 'Installation Password Required',
        toneClass: 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30',
      };
    case 'wrong_device':
      return {
        label: isAr ? 'جهاز غير مفعّل' : 'Different Computer',
        toneClass: 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/30',
      };
    case 'revoked':
      return {
        label: isAr ? 'ترخيص ملغى' : 'License Revoked',
        toneClass: 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/30',
      };
    case 'expired':
      return {
        label: isAr ? 'منتهي الصلاحية' : 'Expired',
        toneClass: 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30',
      };
    case 'rate_limited':
      return {
        label: isAr ? 'مقفل مؤقتاً' : 'Temporarily Locked',
        toneClass: 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/30',
      };
    case 'vendor_key_unconfigured':
      return {
        label: isAr ? 'مفتاح التحقق غير مهيأ' : 'Verification Key Missing',
        toneClass: 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30',
      };
    case 'keystore_unavailable':
    case 'invalid_signature':
    default:
      return {
        label: isAr ? 'خطأ في التحقق' : 'Verification Error',
        toneClass: 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/30',
      };
  }
}

const FORBIDDEN_LICENSE_KEYS = new Set([
  'deviceLicense',
  'licenseToken',
  'activationPassword',
  'dpapiBlob',
  'cngPrivateKey',
  'vendorPrivateKey',
]);

/** Ensures ERP backup JSON payloads never carry or transfer device-bound license artifacts. */
export function containsForbiddenLicenseFields(jsonObject: Record<string, unknown>): boolean {
  return Object.keys(jsonObject).some((k) => FORBIDDEN_LICENSE_KEYS.has(k));
}
