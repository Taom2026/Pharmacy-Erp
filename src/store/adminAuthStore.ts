// First-time System Administrator Credential Store
// Uses Web Crypto PBKDF2-SHA256 with a random 16-byte salt and 120,000 iterations.
// Never stores plaintext passwords or hardcoded fallback credentials.

export const ADMIN_AUTH_STORAGE_KEY = 'pharmacy_erp_admin_auth_v1';
const PBKDF2_ITERATIONS = 120_000;
const SALT_BYTES = 16;
const DERIVED_KEY_BITS = 256;

export const USERNAME_REGEX = /^[a-z0-9][a-z0-9._-]{2,31}$/;

export interface StoredAdminAccount {
  version: 1;
  userId: string;
  orgId: string;
  branchId: string;
  username: string;
  fullName: string;
  saltHex: string;
  passwordHashHex: string;
  iterations: number;
  createdAt: string;
  updatedAt: string;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex: string): Uint8Array | null {
  if (!hex || hex.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(hex)) return null;
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function derivePbkdf2Hex(
  password: string,
  salt: Uint8Array,
  iterations: number,
): Promise<string> {
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    throw new Error('Secure Web Crypto API (PBKDF2) is unavailable in this runtime.');
  }
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    DERIVED_KEY_BITS,
  );
  return bytesToHex(new Uint8Array(bits));
}

export function validateAdminUsername(raw: string): { ok: true; username: string } | { ok: false; errorAr: string; errorEn: string } {
  const normalized = raw.trim().toLowerCase();
  if (!USERNAME_REGEX.test(normalized)) {
    return {
      ok: false,
      errorAr: 'اسم المستخدم يجب أن يكون بين 3 و32 حرفاً (أحرف إنجليزية وأرقام أو . _ - فقط ويبدأ بحرف أو رقم).',
      errorEn: 'Username must be 3–32 characters using lowercase letters, digits, dot, underscore, or hyphen.',
    };
  }
  return { ok: true, username: normalized };
}

export function validateAdminPassword(password: string): { ok: true } | { ok: false; errorAr: string; errorEn: string } {
  if (password.length < 8) {
    return {
      ok: false,
      errorAr: 'كلمة المرور يجب أن لا تقل عن 8 أحرف.',
      errorEn: 'Password must be at least 8 characters long.',
    };
  }
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    return {
      ok: false,
      errorAr: 'يجب أن تحتوي كلمة المرور على حروف وأرقام معاً لزيادة الأمان.',
      errorEn: 'Password must include both letters and numbers.',
    };
  }
  if (password.length > 128) {
    return {
      ok: false,
      errorAr: 'كلمة المرور طويلة جداً (الحد الأقصى 128 حرفاً).',
      errorEn: 'Password is too long (max 128 characters).',
    };
  }
  return { ok: true };
}

export function loadStoredAdminAccount(): StoredAdminAccount | null {
  try {
    const raw = localStorage.getItem(ADMIN_AUTH_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredAdminAccount>;
    if (
      !parsed ||
      parsed.version !== 1 ||
      typeof parsed.userId !== 'string' ||
      typeof parsed.orgId !== 'string' ||
      typeof parsed.branchId !== 'string' ||
      typeof parsed.username !== 'string' ||
      typeof parsed.fullName !== 'string' ||
      typeof parsed.saltHex !== 'string' ||
      typeof parsed.passwordHashHex !== 'string' ||
      typeof parsed.iterations !== 'number' ||
      parsed.iterations < 50_000 ||
      !USERNAME_REGEX.test(parsed.username) ||
      !hexToBytes(parsed.saltHex) ||
      parsed.passwordHashHex.length !== 64
    ) {
      return null;
    }
    return {
      version: 1,
      userId: parsed.userId,
      orgId: parsed.orgId,
      branchId: parsed.branchId,
      username: parsed.username,
      fullName: parsed.fullName,
      saltHex: parsed.saltHex,
      passwordHashHex: parsed.passwordHashHex,
      iterations: parsed.iterations,
      createdAt: typeof parsed.createdAt === 'string' ? parsed.createdAt : new Date().toISOString(),
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function isAdminInitialized(): boolean {
  return loadStoredAdminAccount() !== null;
}

export async function createInitialAdminAccount(input: {
  userId: string;
  orgId: string;
  branchId: string;
  username: string;
  fullName: string;
  password: string;
}): Promise<{ ok: true; account: StoredAdminAccount } | { ok: false; errorAr: string; errorEn: string }> {
  const existing = loadStoredAdminAccount();
  if (existing) {
    return {
      ok: false,
      errorAr: 'تم إنشاء حساب مدير النظام مسبقاً. استخدم شاشة تسجيل الدخول.',
      errorEn: 'System administrator account is already configured. Please sign in.',
    };
  }

  const uRes = validateAdminUsername(input.username);
  if (!uRes.ok) return uRes;

  const fullName = input.fullName.trim();
  if (fullName.length < 2) {
    return {
      ok: false,
      errorAr: 'يرجى إدخال الاسم الكامل لمدير النظام.',
      errorEn: 'Please enter the administrator full name.',
    };
  }

  const pRes = validateAdminPassword(input.password);
  if (!pRes.ok) return pRes;

  try {
    const salt = new Uint8Array(SALT_BYTES);
    crypto.getRandomValues(salt);
    const passwordHashHex = await derivePbkdf2Hex(input.password, salt, PBKDF2_ITERATIONS);
    const now = new Date().toISOString();
    const account: StoredAdminAccount = {
      version: 1,
      userId: input.userId,
      orgId: input.orgId,
      branchId: input.branchId,
      username: uRes.username,
      fullName: fullName.slice(0, 80),
      saltHex: bytesToHex(salt),
      passwordHashHex,
      iterations: PBKDF2_ITERATIONS,
      createdAt: now,
      updatedAt: now,
    };
    localStorage.setItem(ADMIN_AUTH_STORAGE_KEY, JSON.stringify(account));
    return { ok: true, account };
  } catch {
    return {
      ok: false,
      errorAr: 'تعذّر تشفير كلمة المرور بأمان في بيئة التشغيل الحالية.',
      errorEn: 'Unable to securely hash password in the current runtime.',
    };
  }
}

export async function verifyAdminCredentials(
  username: string,
  password: string,
): Promise<{ ok: true; account: StoredAdminAccount } | { ok: false }> {
  const account = loadStoredAdminAccount();
  if (!account) return { ok: false };
  const normalized = username.trim().toLowerCase();
  if (normalized !== account.username) return { ok: false };
  const salt = hexToBytes(account.saltHex);
  if (!salt) return { ok: false };
  try {
    const derived = await derivePbkdf2Hex(password, salt, account.iterations);
    if (!constantTimeEqual(derived, account.passwordHashHex)) {
      return { ok: false };
    }
    return { ok: true, account };
  } catch {
    return { ok: false };
  }
}
