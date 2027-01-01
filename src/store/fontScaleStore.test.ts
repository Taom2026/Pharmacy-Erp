import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clearUserFontScaleOverride,
  FONT_SCALE_DEFAULT,
  FONT_SCALE_DEFAULT_KEY,
  FONT_SCALE_MAX,
  FONT_SCALE_MIN,
  FONT_SCALE_USERS_KEY,
  formatFontScalePercent,
  loadAdminDefaultFontScale,
  loadFontScalePreference,
  normalizeFontScale,
  resolveFontSizePreset,
  saveAdminDefaultFontScale,
  saveUserFontScale,
  stepFontScale,
} from './fontScaleStore';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

test('normalizeFontScale clamps to [0.80, 1.50] and snaps to 5% increments', () => {
  assert.equal(normalizeFontScale(0.5), FONT_SCALE_MIN);
  assert.equal(normalizeFontScale(2.0), FONT_SCALE_MAX);
  assert.equal(normalizeFontScale(1.02), 1.0);
  assert.equal(normalizeFontScale(1.03), 1.05);
  assert.equal(normalizeFontScale(1.174), 1.15);
  assert.equal(normalizeFontScale(1.176), 1.2);
  assert.equal(normalizeFontScale(Number.NaN), FONT_SCALE_DEFAULT);
  assert.equal(normalizeFontScale('invalid'), FONT_SCALE_DEFAULT);
  assert.equal(normalizeFontScale('1.3'), 1.3);
});

test('resolveFontSizePreset maps standard presets and falls back to custom', () => {
  assert.equal(resolveFontSizePreset(0.85), 'small');
  assert.equal(resolveFontSizePreset(1.0), 'normal');
  assert.equal(resolveFontSizePreset(1.15), 'large');
  assert.equal(resolveFontSizePreset(1.3), 'extra_large');
  assert.equal(resolveFontSizePreset(0.8), 'custom');
  assert.equal(resolveFontSizePreset(1.05), 'custom');
  assert.equal(resolveFontSizePreset(1.25), 'custom');
  assert.equal(resolveFontSizePreset(1.5), 'custom');
});

test('stepFontScale increases and decreases in 5% steps with strict boundary clamping', () => {
  assert.equal(stepFontScale(1.0, 'inc'), 1.05);
  assert.equal(stepFontScale(1.0, 'dec'), 0.95);
  assert.equal(stepFontScale(1.5, 'inc'), 1.5);
  assert.equal(stepFontScale(0.8, 'dec'), 0.8);
  assert.equal(formatFontScalePercent(1.15), '115%');
  assert.equal(formatFontScalePercent(0.85), '85%');
});

test('font scale persists per user and isolates preferences between accounts', () => {
  const storage = createMemoryStorage();
  assert.deepEqual(loadFontScalePreference('user-a', storage), {
    scale: 1.0,
    preset: 'normal',
    source: 'system',
  });

  saveUserFontScale('user-a', 1.3, storage);
  saveUserFontScale('user-b', 0.85, storage);

  assert.deepEqual(loadFontScalePreference('user-a', storage), {
    scale: 1.3,
    preset: 'extra_large',
    source: 'user',
  });
  assert.deepEqual(loadFontScalePreference('user-b', storage), {
    scale: 0.85,
    preset: 'small',
    source: 'user',
  });
  assert.deepEqual(loadFontScalePreference('user-c', storage), {
    scale: 1.0,
    preset: 'normal',
    source: 'system',
  });
});

test('admin global default applies to users without overrides and survives clearing overrides', () => {
  const storage = createMemoryStorage();
  saveAdminDefaultFontScale(1.15, storage);
  assert.equal(loadAdminDefaultFontScale(storage), 1.15);

  assert.deepEqual(loadFontScalePreference('new-pharmacist', storage), {
    scale: 1.15,
    preset: 'large',
    source: 'admin_default',
  });

  saveUserFontScale('new-pharmacist', 1.4, storage);
  assert.equal(loadFontScalePreference('new-pharmacist', storage).scale, 1.4);
  assert.equal(loadFontScalePreference('new-pharmacist', storage).source, 'user');

  const reverted = clearUserFontScaleOverride('new-pharmacist', storage);
  assert.deepEqual(reverted, {
    scale: 1.15,
    preset: 'large',
    source: 'admin_default',
  });
});

test('corrupt localStorage values recover safely to system default', () => {
  const storage = createMemoryStorage();
  storage.setItem(FONT_SCALE_DEFAULT_KEY, '{broken-json');
  storage.setItem(FONT_SCALE_USERS_KEY, 'not-an-object');

  assert.equal(loadAdminDefaultFontScale(storage), FONT_SCALE_DEFAULT);
  assert.deepEqual(loadFontScalePreference('user-x', storage), {
    scale: FONT_SCALE_DEFAULT,
    preset: 'normal',
    source: 'admin_default',
  });
});

test('theme/language preference key updates do not affect font scale persistence', () => {
  const storage = createMemoryStorage();
  saveUserFontScale('admin-1', 1.25, storage);
  storage.setItem('pharmacy_erp_prefs_v1', JSON.stringify({ language: 'en', theme: 'dark', sidebarCollapsed: true }));
  storage.setItem('pharmacy_erp_prefs_v1', JSON.stringify({ language: 'ar', theme: 'light', sidebarCollapsed: false }));

  assert.deepEqual(loadFontScalePreference('admin-1', storage), {
    scale: 1.25,
    preset: 'custom',
    source: 'user',
  });
});
