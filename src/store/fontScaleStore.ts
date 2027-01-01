export type FontSizePresetId = 'small' | 'normal' | 'large' | 'extra_large' | 'custom';

export const FONT_SCALE_MIN = 0.8;
export const FONT_SCALE_MAX = 1.5;
export const FONT_SCALE_STEP = 0.05;
export const FONT_SCALE_DEFAULT = 1.0;

export const FONT_SCALE_DEFAULT_KEY = 'pharmacy_erp_font_scale_default_v1';
export const FONT_SCALE_USERS_KEY = 'pharmacy_erp_font_scale_users_v1';

export interface FontSizePresetOption {
  id: Exclude<FontSizePresetId, 'custom'>;
  scale: number;
  labelAr: string;
  labelEn: string;
  descAr: string;
  descEn: string;
}

export const FONT_SIZE_PRESETS: FontSizePresetOption[] = [
  {
    id: 'small',
    scale: 0.85,
    labelAr: 'صغير',
    labelEn: 'Small',
    descAr: 'كثافة أعلى لعرض مزيد من الصفوف',
    descEn: 'Higher density for more rows',
  },
  {
    id: 'normal',
    scale: 1.0,
    labelAr: 'عادي (الافتراضي)',
    labelEn: 'Normal (Default)',
    descAr: 'الحجم القياسي المتوازن للنظام',
    descEn: 'Balanced standard system scale',
  },
  {
    id: 'large',
    scale: 1.15,
    labelAr: 'كبير',
    labelEn: 'Large',
    descAr: 'أكثر وضوحاً للقراءة اليومية المريحة',
    descEn: 'Improved clarity for daily use',
  },
  {
    id: 'extra_large',
    scale: 1.3,
    labelAr: 'كبير جداً',
    labelEn: 'Extra Large',
    descAr: 'سهولة قراءة عالية للشاشات البعيدة أو الكبيرة',
    descEn: 'High legibility for larger displays',
  },
];

export interface FontScalePreference {
  scale: number;
  preset: FontSizePresetId;
  source: 'user' | 'admin_default' | 'system';
}

/**
 * Clamps any numeric scale to [0.80, 1.50] and snaps strictly to 0.05 (5%) steps.
 */
export function normalizeFontScale(raw: unknown): number {
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(num)) return FONT_SCALE_DEFAULT;
  const clamped = Math.min(FONT_SCALE_MAX, Math.max(FONT_SCALE_MIN, num));
  const snapped = Math.round(clamped / FONT_SCALE_STEP) * FONT_SCALE_STEP;
  return Number(snapped.toFixed(2));
}

export function resolveFontSizePreset(scale: number): FontSizePresetId {
  const normalized = normalizeFontScale(scale);
  const match = FONT_SIZE_PRESETS.find((p) => Math.abs(p.scale - normalized) < 0.001);
  return match ? match.id : 'custom';
}

export function formatFontScalePercent(scale: number): string {
  return `${Math.round(normalizeFontScale(scale) * 100)}%`;
}

export function stepFontScale(current: number, direction: 'inc' | 'dec'): number {
  const base = normalizeFontScale(current);
  const delta = direction === 'inc' ? FONT_SCALE_STEP : -FONT_SCALE_STEP;
  return normalizeFontScale(base + delta);
}

function getSafeStorage(): Storage | null {
  try {
    if (typeof localStorage !== 'undefined') return localStorage;
  } catch {
    // Ignore storage access errors in restricted runtimes
  }
  return null;
}

export function loadAdminDefaultFontScale(storage: Storage | null = getSafeStorage()): number {
  if (!storage) return FONT_SCALE_DEFAULT;
  try {
    const raw = storage.getItem(FONT_SCALE_DEFAULT_KEY);
    if (!raw) return FONT_SCALE_DEFAULT;
    const parsed = JSON.parse(raw) as { scale?: number };
    return normalizeFontScale(parsed?.scale);
  } catch {
    return FONT_SCALE_DEFAULT;
  }
}

function loadUsersMap(storage: Storage | null): Record<string, number> {
  if (!storage) return {};
  try {
    const raw = storage.getItem(FONT_SCALE_USERS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const result: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'number' && Number.isFinite(v)) {
        result[k] = normalizeFontScale(v);
      }
    }
    return result;
  } catch {
    return {};
  }
}

/**
 * Loads the active font scale preference for the current user:
 * 1. User-level override (if saved)
 * 2. Administrator global default (if configured)
 * 3. System default (1.0 / 100%)
 */
export function loadFontScalePreference(
  userId?: string | null,
  storage: Storage | null = getSafeStorage(),
): FontScalePreference {
  const key = userId?.trim();
  if (key && storage) {
    const users = loadUsersMap(storage);
    if (typeof users[key] === 'number') {
      const scale = normalizeFontScale(users[key]);
      return { scale, preset: resolveFontSizePreset(scale), source: 'user' };
    }
  }
  const hasAdminDefault = Boolean(storage?.getItem(FONT_SCALE_DEFAULT_KEY));
  const fallback = loadAdminDefaultFontScale(storage);
  return {
    scale: fallback,
    preset: resolveFontSizePreset(fallback),
    source: hasAdminDefault ? 'admin_default' : 'system',
  };
}

export function saveUserFontScale(
  userId: string | null | undefined,
  rawScale: number,
  storage: Storage | null = getSafeStorage(),
): FontScalePreference {
  const scale = normalizeFontScale(rawScale);
  const key = userId?.trim();
  if (storage) {
    try {
      if (key) {
        const users = loadUsersMap(storage);
        users[key] = scale;
        storage.setItem(FONT_SCALE_USERS_KEY, JSON.stringify(users));
      } else {
        storage.setItem(
          FONT_SCALE_DEFAULT_KEY,
          JSON.stringify({ scale, preset: resolveFontSizePreset(scale), updatedAt: new Date().toISOString() }),
        );
      }
    } catch {
      // Ignore quota errors
    }
  }
  return { scale, preset: resolveFontSizePreset(scale), source: key ? 'user' : 'admin_default' };
}

export function saveAdminDefaultFontScale(
  rawScale: number,
  storage: Storage | null = getSafeStorage(),
): FontScalePreference {
  const scale = normalizeFontScale(rawScale);
  if (storage) {
    try {
      storage.setItem(
        FONT_SCALE_DEFAULT_KEY,
        JSON.stringify({ scale, preset: resolveFontSizePreset(scale), updatedAt: new Date().toISOString() }),
      );
    } catch {
      // Ignore quota errors
    }
  }
  return { scale, preset: resolveFontSizePreset(scale), source: 'admin_default' };
}

export function clearUserFontScaleOverride(
  userId: string,
  storage: Storage | null = getSafeStorage(),
): FontScalePreference {
  const key = userId.trim();
  if (storage && key) {
    try {
      const users = loadUsersMap(storage);
      delete users[key];
      storage.setItem(FONT_SCALE_USERS_KEY, JSON.stringify(users));
    } catch {
      // Ignore storage errors
    }
  }
  return loadFontScalePreference(userId, storage);
}

/**
 * Applies the global font scale CSS variable immediately on documentElement
 * without restarting the app or disturbing Light/Dark mode or language settings.
 */
export function applyFontScaleToDocument(rawScale: number): void {
  if (typeof document === 'undefined') return;
  const scale = normalizeFontScale(rawScale);
  const preset = resolveFontSizePreset(scale);
  const root = document.documentElement;
  root.style.setProperty('--app-font-scale', String(scale));
  root.dataset.fontScalePreset = preset;
  root.dataset.fontScaleLarge = scale > 1.05 ? 'true' : 'false';
}
