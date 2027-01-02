import { Language, Organization, RoleId, Theme } from '../types/erp';

/**
 * Unified, immutable system name across desktop, download portal, and settings.
 * Organizations customize their own name and logo separately.
 */
export const SYSTEM_BRAND = Object.freeze({
  name: 'TOM Pharmacy ERP',
  version: '1.0.2',
  releaseType: 'Official Stable Release',
  releaseChannel: 'Production',
} as const);

export const NEUTRAL_APP_NAME_AR = 'نظام إدارة الصيدليات';
export const NEUTRAL_APP_NAME_EN = 'Pharmacy Management System';

const LEGACY_PLACEHOLDER_BRANDS = new Set([
  'مجموعة صيدليات النيل للرعاية',
  'مؤسسة صيدليات النيل النموذجية',
  'nile care pharmacy group',
]);

export function canManageOrgBranding(roleId: RoleId | undefined | null): boolean {
  return roleId === 'owner' || roleId === 'chain_admin';
}

export type LogoPresetId = 'cross' | 'capsule' | 'leaf' | 'shield';
export type AccentPresetId = 'teal' | 'emerald' | 'cobalt' | 'indigo' | 'plum' | 'slate';
export type LoginBackdropStyle = 'photo' | 'gradient' | 'minimal';

export interface PharmacyBranding {
  customNameAr: string;
  customNameEn: string;
  welcomeTitleAr: string;
  welcomeTitleEn: string;
  taglineAr: string;
  taglineEn: string;
  supportNoteAr: string;
  supportNoteEn: string;
  logoDataUrl: string | null;
  logoPreset: LogoPresetId;
  accentPreset: AccentPresetId;
  backdropStyle: LoginBackdropStyle;
  showVersionBadge: boolean;
  addressAr?: string;
  addressEn?: string;
  phone?: string;
  secondaryPhone?: string;
  showDocHeader?: boolean;
  showDocFooter?: boolean;
  updatedAt: string;
}

export interface AccentPalette {
  id: AccentPresetId;
  labelAr: string;
  labelEn: string;
  light: {
    accent: string;
    hover: string;
    soft: string;
    border: string;
  };
  dark: {
    accent: string;
    hover: string;
    soft: string;
    border: string;
  };
}

export const BRANDING_STORAGE_KEY = 'pharmacy_erp_branding_v1';
export const MAX_LOGO_BYTES = 512 * 1024; // 512 KB
export const ALLOWED_LOGO_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

export const LOGIN_BACKDROP_URL = `${import.meta.env?.BASE_URL ?? '/'}assets/images/pharmacy_login_backdrop_1798139557391.jpg`;

export const ACCENT_PRESETS: AccentPalette[] = [
  {
    id: 'teal',
    labelAr: 'أخضر فيروزي طبي',
    labelEn: 'Clinical Teal',
    light: { accent: '#0f766e', hover: '#115e59', soft: '#f0fdfa', border: '#99f6e4' },
    dark: { accent: '#14b8a6', hover: '#2dd4bf', soft: '#102a2a', border: '#1e524e' },
  },
  {
    id: 'emerald',
    labelAr: 'زمردي صيدلاني',
    labelEn: 'Pharmacy Emerald',
    light: { accent: '#047857', hover: '#065f46', soft: '#ecfdf5', border: '#a7f3d0' },
    dark: { accent: '#34d399', hover: '#6ee7b7', soft: '#0f2922', border: '#1e5141' },
  },
  {
    id: 'cobalt',
    labelAr: 'أزرق سريري',
    labelEn: 'Clinical Blue',
    light: { accent: '#1d4ed8', hover: '#1e40af', soft: '#eff6ff', border: '#bfdbfe' },
    dark: { accent: '#60a5fa', hover: '#93c5fd', soft: '#112238', border: '#1e3a5f' },
  },
  {
    id: 'indigo',
    labelAr: 'نيلي مؤسسي',
    labelEn: 'Enterprise Indigo',
    light: { accent: '#4338ca', hover: '#3730a3', soft: '#eef2ff', border: '#c7d2fe' },
    dark: { accent: '#818cf8', hover: '#a5b4fc', soft: '#171d36', border: '#2e3561' },
  },
  {
    id: 'plum',
    labelAr: 'بنفسجي هادئ',
    labelEn: 'Deep Plum',
    light: { accent: '#6d28d9', hover: '#5b21b6', soft: '#f5f3ff', border: '#ddd6fe' },
    dark: { accent: '#a78bfa', hover: '#c4b5fd', soft: '#201836', border: '#3c2e61' },
  },
  {
    id: 'slate',
    labelAr: 'رمادي فولاذي',
    labelEn: 'Steel Slate',
    light: { accent: '#334155', hover: '#1e293b', soft: '#f1f5f9', border: '#cbd5e1' },
    dark: { accent: '#94a3b8', hover: '#cbd5e1', soft: '#1c2430', border: '#334155' },
  },
];

export const LOGO_PRESETS: { id: LogoPresetId; labelAr: string; labelEn: string }[] = [
  { id: 'cross', labelAr: 'صليب طبي', labelEn: 'Medical Cross' },
  { id: 'capsule', labelAr: 'كبسولة دوائية', labelEn: 'Capsule' },
  { id: 'leaf', labelAr: 'رعاية نباتية', labelEn: 'Botanical Care' },
  { id: 'shield', labelAr: 'درع الثقة', labelEn: 'Care Shield' },
];

export const DEFAULT_BRANDING: PharmacyBranding = {
  customNameAr: '',
  customNameEn: '',
  welcomeTitleAr: 'مرحباً بكم في محطة الصيدلية',
  welcomeTitleEn: 'Welcome to Pharmacy Terminal',
  taglineAr:
    'إدارة متكاملة لسلاسل الصيدليات تشمل العمل دون إنترنت، محاسبة القيد المزدوج، وتتبع الصلاحية بنظام FEFO.',
  taglineEn:
    'Unified pharmacy chain operations with offline continuity, double-entry SDG accounting, and FEFO expiry control.',
  supportNoteAr: '',
  supportNoteEn: '',
  logoDataUrl: null,
  logoPreset: 'cross',
  accentPreset: 'teal',
  backdropStyle: 'photo',
  showVersionBadge: true,
  addressAr: '',
  addressEn: '',
  phone: '',
  secondaryPhone: '',
  showDocHeader: true,
  showDocFooter: true,
  updatedAt: new Date(0).toISOString(),
};

function sanitizeRasterDataUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const isAllowedPrefix =
    trimmed.startsWith('data:image/png;base64,') ||
    trimmed.startsWith('data:image/jpeg;base64,') ||
    trimmed.startsWith('data:image/webp;base64,') ||
    trimmed.startsWith('data:image/gif;base64,');
  // Cap serialized DataURL length safely (~720 KB text for 512 KB raw image)
  if (!isAllowedPrefix || trimmed.length > 750_000) return null;
  return trimmed;
}

function sanitizeText(value: unknown, maxLen: number, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  return value.slice(0, maxLen);
}

export function loadBranding(): PharmacyBranding {
  try {
    const raw = localStorage.getItem(BRANDING_STORAGE_KEY);
    if (!raw) return DEFAULT_BRANDING;
    const parsed = JSON.parse(raw) as Partial<PharmacyBranding>;
    if (!parsed || typeof parsed !== 'object') return DEFAULT_BRANDING;

    const validLogoPreset = LOGO_PRESETS.some((p) => p.id === parsed.logoPreset)
      ? (parsed.logoPreset as LogoPresetId)
      : DEFAULT_BRANDING.logoPreset;
    const validAccentPreset = ACCENT_PRESETS.some((p) => p.id === parsed.accentPreset)
      ? (parsed.accentPreset as AccentPresetId)
      : DEFAULT_BRANDING.accentPreset;
    const validBackdrop: LoginBackdropStyle =
      parsed.backdropStyle === 'photo' ||
      parsed.backdropStyle === 'gradient' ||
      parsed.backdropStyle === 'minimal'
        ? parsed.backdropStyle
        : DEFAULT_BRANDING.backdropStyle;

    return {
      customNameAr: sanitizeText(parsed.customNameAr, 80, ''),
      customNameEn: sanitizeText(parsed.customNameEn, 80, ''),
      welcomeTitleAr: sanitizeText(parsed.welcomeTitleAr, 90, DEFAULT_BRANDING.welcomeTitleAr),
      welcomeTitleEn: sanitizeText(parsed.welcomeTitleEn, 90, DEFAULT_BRANDING.welcomeTitleEn),
      taglineAr: sanitizeText(parsed.taglineAr, 220, DEFAULT_BRANDING.taglineAr),
      taglineEn: sanitizeText(parsed.taglineEn, 220, DEFAULT_BRANDING.taglineEn),
      supportNoteAr: sanitizeText(parsed.supportNoteAr, 120, ''),
      supportNoteEn: sanitizeText(parsed.supportNoteEn, 120, ''),
      logoDataUrl: sanitizeRasterDataUrl(parsed.logoDataUrl),
      logoPreset: validLogoPreset,
      accentPreset: validAccentPreset,
      backdropStyle: validBackdrop,
      showVersionBadge:
        typeof parsed.showVersionBadge === 'boolean'
          ? parsed.showVersionBadge
          : DEFAULT_BRANDING.showVersionBadge,
      addressAr: sanitizeText(parsed.addressAr, 160, ''),
      addressEn: sanitizeText(parsed.addressEn, 160, ''),
      phone: sanitizeText(parsed.phone, 40, ''),
      secondaryPhone: sanitizeText(parsed.secondaryPhone, 40, ''),
      showDocHeader: typeof parsed.showDocHeader === 'boolean' ? parsed.showDocHeader : true,
      showDocFooter: typeof parsed.showDocFooter === 'boolean' ? parsed.showDocFooter : true,
      updatedAt:
        typeof parsed.updatedAt === 'string' ? parsed.updatedAt : DEFAULT_BRANDING.updatedAt,
    };
  } catch {
    return DEFAULT_BRANDING;
  }
}

export function saveBranding(branding: PharmacyBranding): void {
  const safe: PharmacyBranding = {
    ...branding,
    customNameAr: sanitizeText(branding.customNameAr, 80, '').trim(),
    customNameEn: sanitizeText(branding.customNameEn, 80, '').trim(),
    welcomeTitleAr: sanitizeText(branding.welcomeTitleAr, 90, DEFAULT_BRANDING.welcomeTitleAr).trim() || DEFAULT_BRANDING.welcomeTitleAr,
    welcomeTitleEn: sanitizeText(branding.welcomeTitleEn, 90, DEFAULT_BRANDING.welcomeTitleEn).trim() || DEFAULT_BRANDING.welcomeTitleEn,
    taglineAr: sanitizeText(branding.taglineAr, 220, DEFAULT_BRANDING.taglineAr).trim(),
    taglineEn: sanitizeText(branding.taglineEn, 220, DEFAULT_BRANDING.taglineEn).trim(),
    supportNoteAr: sanitizeText(branding.supportNoteAr, 120, '').trim(),
    supportNoteEn: sanitizeText(branding.supportNoteEn, 120, '').trim(),
    addressAr: sanitizeText(branding.addressAr, 160, '').trim(),
    addressEn: sanitizeText(branding.addressEn, 160, '').trim(),
    phone: sanitizeText(branding.phone, 40, '').trim(),
    secondaryPhone: sanitizeText(branding.secondaryPhone, 40, '').trim(),
    showDocHeader: branding.showDocHeader !== false,
    showDocFooter: branding.showDocFooter !== false,
    logoDataUrl: sanitizeRasterDataUrl(branding.logoDataUrl),
    updatedAt: new Date().toISOString(),
  };
  try {
    localStorage.setItem(BRANDING_STORAGE_KEY, JSON.stringify(safe));
  } catch {
    // Ignore storage quota errors
  }
}

export function applyBrandingAccent(presetId: AccentPresetId, theme: Theme): void {
  const palette = ACCENT_PRESETS.find((p) => p.id === presetId) ?? ACCENT_PRESETS[0];
  const tokens = theme === 'dark' ? palette.dark : palette.light;
  const root = document.documentElement;
  root.style.setProperty('--accent', tokens.accent);
  root.style.setProperty('--accent-hover', tokens.hover);
  root.style.setProperty('--accent-soft', tokens.soft);
  root.style.setProperty('--accent-border', tokens.border);
}

export function resolveBrandName(
  branding: PharmacyBranding,
  org: Organization | undefined,
  language: Language
): string {
  if (language === 'ar') {
    if (branding.customNameAr.trim()) return branding.customNameAr.trim();
    const orgName = org?.nameAr?.trim();
    if (orgName && !LEGACY_PLACEHOLDER_BRANDS.has(orgName.toLowerCase())) return orgName;
    return NEUTRAL_APP_NAME_AR;
  }
  if (branding.customNameEn.trim()) return branding.customNameEn.trim();
  const orgName = org?.nameEn?.trim();
  if (orgName && !LEGACY_PLACEHOLDER_BRANDS.has(orgName.toLowerCase())) return orgName;
  return NEUTRAL_APP_NAME_EN;
}

export interface ResolvedDocumentIdentity {
  pharmacyName: string;
  logoDataUrl: string | null;
  address: string;
  phone: string;
  secondaryPhone: string;
  showHeader: boolean;
  showFooter: boolean;
}

/**
 * Single source of truth for printed document headers & footers (invoices, statements, vouchers).
 * Falls back cleanly to printer config address/phone only when branding fields are blank.
 */
export function resolveDocumentIdentity(
  branding: PharmacyBranding,
  org: Organization | undefined,
  language: Language,
  fallback?: { pharmacyAddress?: string; pharmacyPhone?: string }
): ResolvedDocumentIdentity {
  const isAr = language === 'ar';
  const address = (isAr ? branding.addressAr : branding.addressEn)?.trim()
    || (isAr ? branding.addressEn : branding.addressAr)?.trim()
    || fallback?.pharmacyAddress?.trim()
    || '';
  const phone = branding.phone?.trim() || fallback?.pharmacyPhone?.trim() || '';
  const secondaryPhone = branding.secondaryPhone?.trim() || '';
  return {
    pharmacyName: resolveBrandName(branding, org, language),
    logoDataUrl: branding.logoDataUrl,
    address,
    phone,
    secondaryPhone,
    showHeader: branding.showDocHeader !== false,
    showFooter: branding.showDocFooter !== false,
  };
}

export function validateAndReadLogoFile(
  file: File
): Promise<{ ok: true; dataUrl: string } | { ok: false; errorAr: string; errorEn: string }> {
  return new Promise((resolve) => {
    if (!ALLOWED_LOGO_MIMES.has(file.type)) {
      resolve({
        ok: false,
        errorAr: 'يُسمح فقط بصور الشعار من نوع PNG أو JPEG أو WebP أو GIF (تم حظر SVG لأسباب أمنية).',
        errorEn: 'Only PNG, JPEG, WebP, or GIF logo images are allowed (SVG uploads are blocked for security).',
      });
      return;
    }
    if (file.size > MAX_LOGO_BYTES) {
      resolve({
        ok: false,
        errorAr: 'حجم الشعار كبير جداً. الحد الأقصى هو 512 كيلوبايت.',
        errorEn: 'Logo file is too large. Maximum allowed size is 512 KB.',
      });
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => {
      resolve({
        ok: false,
        errorAr: 'تعذّر قراءة ملف الصورة.',
        errorEn: 'Failed to read the image file.',
      });
    };
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const safe = sanitizeRasterDataUrl(result);
      if (!safe) {
        resolve({
          ok: false,
          errorAr: 'ملف الصورة غير صالح أو يتجاوز الحجم الآمن.',
          errorEn: 'Invalid image payload or exceeds safe storage limit.',
        });
        return;
      }
      resolve({ ok: true, dataUrl: safe });
    };
    reader.readAsDataURL(file);
  });
}
