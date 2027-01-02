// Separate System Administrator Account Store (decoupled from ordinary employee records).
// Uses Web Crypto PBKDF2-SHA256 with a random 16-byte salt and 120,000 iterations.
// On first install, idempotently initializes the primary "admin" account using a
// precomputed salted PBKDF2-HMAC-SHA256 hash (no plaintext password stored anywhere)
// and enforces changing BOTH default username and password before accessing the system.

export const ADMIN_AUTH_STORAGE_KEY = 'pharmacy_erp_admin_auth_v1';
export const SYSTEM_ADMINS_STORAGE_KEY = 'pharmacy_erp_system_admins_v2';
export const LOGIN_RATE_LIMIT_KEY = 'pharmacy_erp_login_rate_limit_v1';

// Precomputed PBKDF2-HMAC-SHA256 verifier for initial first-launch login (matches Rust auth module).
// Plaintext password is NEVER stored in source code, frontend config, logs, or SQLite.
const INITIAL_ADMIN_SALT_HEX = 'e924ba3ef896333e23bfc0a0b2681318';
const INITIAL_ADMIN_HASH_HEX = '41c211e7d1d4f402e1cbf0f717ccda9fc51c9f0cc71b74acf33af2a887675368';

const PBKDF2_ITERATIONS = 120_000;
const SALT_BYTES = 16;
const DERIVED_KEY_BITS = 256;
const MAX_LOGIN_ATTEMPTS = 5;
const BASE_LOGIN_LOCK_MS = 30_000;
const MAX_LOGIN_LOCK_MS = 15 * 60_000;

export const USERNAME_REGEX = /^[a-z0-9][a-z0-9._-]{2,31}$/;

export interface StoredAdminAccount {
  version: 2;
  id: string;
  userId: string;
  orgId: string;
  branchId: string;
  username: string;
  displayName: string;
  /** Alias kept for backward compatibility with existing callers. */
  fullName: string;
  saltHex: string;
  passwordHashHex: string;
  iterations: number;
  isPrimary: boolean;
  isActive: boolean;
  mustChangePassword: boolean;
  initialSetupCompleted: boolean;
  setupCompletedAt: string | null;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
}

export interface LoginRateLimitState {
  failedAttempts: number;
  lockedUntilMs: number;
}

export function getLoginLockStatus(nowMs: number = Date.now()): {
  locked: boolean;
  retryAfterSecs: number;
  failedAttempts: number;
} {
  try {
    const raw = localStorage.getItem(LOGIN_RATE_LIMIT_KEY);
    if (!raw) return { locked: false, retryAfterSecs: 0, failedAttempts: 0 };
    const parsed = JSON.parse(raw) as Partial<LoginRateLimitState>;
    const failedAttempts = typeof parsed.failedAttempts === 'number' && parsed.failedAttempts > 0 ? Math.floor(parsed.failedAttempts) : 0;
    const lockedUntilMs = typeof parsed.lockedUntilMs === 'number' ? parsed.lockedUntilMs : 0;
    if (lockedUntilMs > nowMs) {
      return {
        locked: true,
        retryAfterSecs: Math.ceil((lockedUntilMs - nowMs) / 1000),
        failedAttempts,
      };
    }
    return { locked: false, retryAfterSecs: 0, failedAttempts };
  } catch {
    return { locked: false, retryAfterSecs: 0, failedAttempts: 0 };
  }
}

export function recordLoginFailure(nowMs: number = Date.now()): {
  locked: boolean;
  retryAfterSecs: number;
  failedAttempts: number;
} {
  const current = getLoginLockStatus(nowMs);
  const nextAttempts = current.failedAttempts + 1;
  let lockedUntilMs = 0;
  if (nextAttempts >= MAX_LOGIN_ATTEMPTS) {
    const step = Math.min(5, nextAttempts - MAX_LOGIN_ATTEMPTS);
    const waitMs = Math.min(MAX_LOGIN_LOCK_MS, BASE_LOGIN_LOCK_MS * Math.pow(2, step));
    lockedUntilMs = nowMs + waitMs;
  }
  const next: LoginRateLimitState = { failedAttempts: nextAttempts, lockedUntilMs };
  try {
    localStorage.setItem(LOGIN_RATE_LIMIT_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  return {
    locked: lockedUntilMs > nowMs,
    retryAfterSecs: lockedUntilMs > nowMs ? Math.ceil((lockedUntilMs - nowMs) / 1000) : 0,
    failedAttempts: nextAttempts,
  };
}

export function resetLoginAttempts(): void {
  try {
    localStorage.removeItem(LOGIN_RATE_LIMIT_KEY);
  } catch {
    // Ignore storage errors
  }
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

export function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function derivePasswordHashPbkdf2(
  password: string,
  salt: Uint8Array,
  iterations: number = PBKDF2_ITERATIONS,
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

export async function hashPasswordWithRandomSalt(
  password: string,
): Promise<{ passwordHashHex: string; saltHex: string; iterations: number }> {
  const salt = new Uint8Array(SALT_BYTES);
  crypto.getRandomValues(salt);
  const passwordHashHex = await derivePasswordHashPbkdf2(password, salt, PBKDF2_ITERATIONS);
  return {
    passwordHashHex,
    saltHex: bytesToHex(salt),
    iterations: PBKDF2_ITERATIONS,
  };
}

export async function verifyPasswordPbkdf2(
  password: string,
  saltHex: string,
  expectedHashHex: string,
  iterations: number,
): Promise<boolean> {
  const salt = hexToBytes(saltHex);
  if (!salt || expectedHashHex.length !== 64 || iterations < 50_000) return false;
  try {
    const derived = await derivePasswordHashPbkdf2(password, salt, iterations);
    return constantTimeEqual(derived, expectedHashHex);
  } catch {
    return false;
  }
}

/**
 * Generates a unique, cryptographically strong temporary password using unambiguous characters.
 * Guarantees at least one uppercase letter, one lowercase letter, one digit, and one symbol.
 */
export function generateTemporaryPassword(length = 14): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnpqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%&*-_';
  const all = upper + lower + digits + symbols;

  const pick = (pool: string): string => {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    return pool[buf[0] % pool.length];
  };

  const chars: string[] = [pick(upper), pick(lower), pick(digits), pick(symbols)];
  while (chars.length < Math.max(12, length)) {
    chars.push(pick(all));
  }

  // Fisher-Yates shuffle using CSPRNG
  for (let i = chars.length - 1; i > 0; i--) {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    const j = buf[0] % (i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }
  return chars.join('');
}

export function validateAdminUsername(
  raw: string,
): { ok: true; username: string } | { ok: false; errorAr: string; errorEn: string } {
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

export function validateAdminPassword(
  password: string,
): { ok: true } | { ok: false; errorAr: string; errorEn: string } {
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

function normalizeStoredAdmin(raw: unknown): StoredAdminAccount | null {
  if (!raw || typeof raw !== 'object') return null;
  const p = raw as Partial<StoredAdminAccount> & { version?: number };
  if (
    typeof p.username !== 'string' ||
    !USERNAME_REGEX.test(p.username) ||
    typeof p.saltHex !== 'string' ||
    !hexToBytes(p.saltHex) ||
    typeof p.passwordHashHex !== 'string' ||
    p.passwordHashHex.length !== 64 ||
    typeof p.iterations !== 'number' ||
    p.iterations < 50_000
  ) {
    return null;
  }
  const id = typeof p.id === 'string' && p.id ? p.id : p.userId || 'sys-admin-primary';
  const displayName =
    typeof p.displayName === 'string' && p.displayName.trim()
      ? p.displayName.trim()
      : typeof p.fullName === 'string' && p.fullName.trim()
        ? p.fullName.trim()
        : 'System Administrator';
  const nowIso = new Date().toISOString();
  const createdAt = typeof p.createdAt === 'string' ? p.createdAt : nowIso;
  const updatedAt = typeof p.updatedAt === 'string' ? p.updatedAt : createdAt;
  const mustChangePassword = typeof p.mustChangePassword === 'boolean' ? p.mustChangePassword : false;
  // Backward-compatible migration: existing accounts that already rotated password stay completed.
  const initialSetupCompleted =
    typeof p.initialSetupCompleted === 'boolean' ? p.initialSetupCompleted : !mustChangePassword;
  const setupCompletedAt =
    typeof p.setupCompletedAt === 'string'
      ? p.setupCompletedAt
      : initialSetupCompleted
        ? updatedAt
        : null;
  return {
    version: 2,
    id,
    userId: id,
    orgId: typeof p.orgId === 'string' && p.orgId ? p.orgId : 'org-main',
    branchId: typeof p.branchId === 'string' && p.branchId ? p.branchId : 'br-main-01',
    username: p.username.toLowerCase(),
    displayName,
    fullName: displayName,
    saltHex: p.saltHex,
    passwordHashHex: p.passwordHashHex,
    iterations: p.iterations,
    isPrimary: typeof p.isPrimary === 'boolean' ? p.isPrimary : true,
    isActive: typeof p.isActive === 'boolean' ? p.isActive : true,
    mustChangePassword,
    initialSetupCompleted,
    setupCompletedAt,
    createdAt,
    updatedAt,
    lastLoginAt: typeof p.lastLoginAt === 'string' ? p.lastLoginAt : null,
  };
}

export function loadAllSystemAdmins(): StoredAdminAccount[] {
  try {
    const rawV2 = localStorage.getItem(SYSTEM_ADMINS_STORAGE_KEY);
    if (rawV2) {
      const parsed = JSON.parse(rawV2);
      if (Array.isArray(parsed)) {
        const list = parsed.map(normalizeStoredAdmin).filter((x): x is StoredAdminAccount => Boolean(x));
        if (list.length > 0) return list;
      }
    }
    // Non-destructive automatic migration from v1 single-admin key
    const rawV1 = localStorage.getItem(ADMIN_AUTH_STORAGE_KEY);
    if (rawV1) {
      const migrated = normalizeStoredAdmin(JSON.parse(rawV1));
      if (migrated) {
        migrated.isPrimary = true;
        saveAllSystemAdmins([migrated]);
        return [migrated];
      }
    }
    return [];
  } catch {
    return [];
  }
}

export function saveAllSystemAdmins(admins: StoredAdminAccount[]): void {
  try {
    localStorage.setItem(SYSTEM_ADMINS_STORAGE_KEY, JSON.stringify(admins));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadStoredAdminAccount(): StoredAdminAccount | null {
  const all = loadAllSystemAdmins();
  return all.find((a) => a.isPrimary) ?? all[0] ?? null;
}

export function isAdminInitialized(): boolean {
  return loadAllSystemAdmins().length > 0;
}

/**
 * Idempotently provisions the initial primary System Administrator on first install.
 * - Uses precomputed salted PBKDF2-HMAC-SHA256 hash (no plaintext stored anywhere).
 * - Never overwrites or resets existing administrator accounts.
 */
export function ensureInitialSystemAdmin(defaults: {
  orgId: string;
  branchId: string;
}): StoredAdminAccount {
  const existing = loadAllSystemAdmins();
  if (existing.length > 0) {
    return existing.find((a) => a.isPrimary) ?? existing[0];
  }
  const now = new Date().toISOString();
  const account: StoredAdminAccount = {
    version: 2,
    id: 'sys-admin-primary',
    userId: 'sys-admin-primary',
    orgId: defaults.orgId,
    branchId: defaults.branchId,
    username: 'admin',
    displayName: 'مدير النظام',
    fullName: 'مدير النظام',
    saltHex: INITIAL_ADMIN_SALT_HEX,
    passwordHashHex: INITIAL_ADMIN_HASH_HEX,
    iterations: PBKDF2_ITERATIONS,
    isPrimary: true,
    isActive: true,
    mustChangePassword: true,
    initialSetupCompleted: false,
    setupCompletedAt: null,
    createdAt: now,
    updatedAt: now,
    lastLoginAt: null,
  };
  saveAllSystemAdmins([account]);
  return account;
}

/**
 * Returns true if the given System Administrator account has NOT yet completed mandatory
 * initial setup (changing both default username and password).
 */
export function isInitialAdminSetupRequired(adminId: string | undefined): boolean {
  if (!adminId) return false;
  const admins = loadAllSystemAdmins();
  const target = admins.find((a) => a.id === adminId);
  if (!target) return false;
  return !target.initialSetupCompleted || target.mustChangePassword;
}

/**
 * Automatically initializes the primary System Administrator account on first install:
 * - Default username: "admin"
 * - Unique CSPRNG temporary password returned ONLY ONCE to the setup operator
 * - mustChangePassword = true (forced password rotation on first login)
 */
export async function provisionDefaultSystemAdmin(defaults: {
  orgId: string;
  branchId: string;
}): Promise<
  | { ok: true; account: StoredAdminAccount; temporaryPassword: string }
  | { ok: false; errorAr: string; errorEn: string }
> {
  const existing = loadAllSystemAdmins();
  if (existing.length > 0) {
    return {
      ok: false,
      errorAr: 'تمت تهيئة حساب مدير النظام مسبقاً.',
      errorEn: 'System administrator account is already initialized.',
    };
  }
  const temporaryPassword = generateTemporaryPassword(14);
  try {
    const { passwordHashHex, saltHex, iterations } = await hashPasswordWithRandomSalt(temporaryPassword);
    const now = new Date().toISOString();
    const account: StoredAdminAccount = {
      version: 2,
      id: 'sys-admin-primary',
      userId: 'sys-admin-primary',
      orgId: defaults.orgId,
      branchId: defaults.branchId,
      username: 'admin',
      displayName: 'مدير النظام / System Administrator',
      fullName: 'مدير النظام / System Administrator',
      saltHex,
      passwordHashHex,
      iterations,
      isPrimary: true,
      isActive: true,
      mustChangePassword: true,
      initialSetupCompleted: false,
      setupCompletedAt: null,
      createdAt: now,
      updatedAt: now,
      lastLoginAt: null,
    };
    saveAllSystemAdmins([account]);
    return { ok: true, account, temporaryPassword };
  } catch {
    return {
      ok: false,
      errorAr: 'تعذّر توليد وتشفير كلمة المرور المؤقتة بأمان.',
      errorEn: 'Unable to securely generate and hash the temporary password.',
    };
  }
}

export async function verifyAdminCredentials(
  username: string,
  password: string,
): Promise<{ ok: true; account: StoredAdminAccount } | { ok: false }> {
  const normalized = username.trim().toLowerCase();
  const admins = loadAllSystemAdmins();
  const account = admins.find((a) => a.username === normalized && a.isActive);
  if (!account) return { ok: false };
  const valid = await verifyPasswordPbkdf2(
    password,
    account.saltHex,
    account.passwordHashHex,
    account.iterations,
  );
  if (!valid) return { ok: false };

  // Record last login timestamp
  const updated: StoredAdminAccount = {
    ...account,
    lastLoginAt: new Date().toISOString(),
  };
  saveAllSystemAdmins(admins.map((a) => (a.id === account.id ? updated : a)));
  return { ok: true, account: updated };
}

/**
 * Verifies an active System Administrator's password for sensitive destructive actions
 * (such as wiping all operational data) with persistent brute-force rate limiting.
 */
export async function verifyAdminPasswordForSensitiveAction(input: {
  adminId: string;
  password: string;
  nowMs?: number;
}): Promise<
  | { ok: true; account: StoredAdminAccount }
  | { ok: false; locked: boolean; retryAfterSecs: number; errorAr: string; errorEn: string }
> {
  const nowMs = input.nowMs ?? Date.now();
  const lock = getLoginLockStatus(nowMs);
  if (lock.locked) {
    return {
      ok: false,
      locked: true,
      retryAfterSecs: lock.retryAfterSecs,
      errorAr: `تم قفل التحقق مؤقتاً. حاول بعد ${lock.retryAfterSecs} ثانية.`,
      errorEn: `Verification temporarily locked. Try again in ${lock.retryAfterSecs}s.`,
    };
  }
  if (!input.password) {
    return {
      ok: false,
      locked: false,
      retryAfterSecs: 0,
      errorAr: 'يرجى إدخال كلمة مرور مدير النظام.',
      errorEn: 'Please enter the administrator password.',
    };
  }
  const admins = loadAllSystemAdmins();
  const target = admins.find((a) => a.id === input.adminId && a.isActive);
  if (!target) {
    return {
      ok: false,
      locked: false,
      retryAfterSecs: 0,
      errorAr: 'حساب مدير النظام غير موجود أو غير نشط.',
      errorEn: 'Administrator account not found or inactive.',
    };
  }
  const valid = await verifyPasswordPbkdf2(
    input.password,
    target.saltHex,
    target.passwordHashHex,
    target.iterations,
  );
  if (!valid) {
    const rl = recordLoginFailure(nowMs);
    return {
      ok: false,
      locked: rl.locked,
      retryAfterSecs: rl.retryAfterSecs,
      errorAr: rl.locked
        ? `تم تجاوز الحد المسموح للمحاولات الخاطئة. يرجى الانتظار ${rl.retryAfterSecs} ثانية.`
        : 'كلمة مرور مدير النظام غير صحيحة.',
      errorEn: rl.locked
        ? `Too many failed attempts. Please wait ${rl.retryAfterSecs} seconds.`
        : 'Administrator password is incorrect.',
    };
  }
  resetLoginAttempts();
  return { ok: true, account: target };
}

/**
 * Atomically validates and saves the mandatory initial administrator account setup.
 * Requires changing BOTH the default username and password, verifying the current password,
 * and checking uniqueness across both administrators and employees.
 */
export async function completeInitialAdminSetup(input: {
  adminId: string;
  currentPassword: string;
  newUsername: string;
  newDisplayName?: string;
  newPassword: string;
  confirmPassword: string;
  existingEmployeeUsernames?: string[];
}): Promise<
  | { ok: true; account: StoredAdminAccount }
  | { ok: false; errorAr: string; errorEn: string }
> {
  const admins = loadAllSystemAdmins();
  const target = admins.find((a) => a.id === input.adminId);
  if (!target) {
    return {
      ok: false,
      errorAr: 'حساب مدير النظام غير موجود.',
      errorEn: 'System administrator account not found.',
    };
  }
  if (!target.isActive) {
    return {
      ok: false,
      errorAr: 'حساب مدير النظام غير نشط.',
      errorEn: 'System administrator account is inactive.',
    };
  }

  const trimmedUser = input.newUsername.trim();
  if (!trimmedUser) {
    return {
      ok: false,
      errorAr: 'يرجى إدخال اسم المستخدم الجديد.',
      errorEn: 'Please enter a new username.',
    };
  }
  const uRes = validateAdminUsername(trimmedUser);
  if (!uRes.ok) return uRes;

  if (!input.currentPassword) {
    return {
      ok: false,
      errorAr: 'يرجى إدخال كلمة المرور الحالية للتحقق.',
      errorEn: 'Please enter your current password to verify.',
    };
  }
  const okCurr = await verifyPasswordPbkdf2(
    input.currentPassword,
    target.saltHex,
    target.passwordHashHex,
    target.iterations,
  );
  if (!okCurr) {
    return {
      ok: false,
      errorAr: 'كلمة المرور الحالية غير صحيحة.',
      errorEn: 'Current password is incorrect.',
    };
  }

  if (uRes.username === target.username.toLowerCase() || uRes.username === 'admin') {
    return {
      ok: false,
      errorAr: 'يجب تغيير اسم المستخدم الافتراضي إلى اسم مستخدم جديد مختلف.',
      errorEn: 'You must change the default username to a new distinct username.',
    };
  }

  const empSet = new Set((input.existingEmployeeUsernames ?? []).map((u) => u.trim().toLowerCase()));
  if (
    admins.some((a) => a.id !== target.id && a.username.toLowerCase() === uRes.username) ||
    empSet.has(uRes.username)
  ) {
    return {
      ok: false,
      errorAr: 'اسم المستخدم هذا مستخدم بالفعل. اختر اسماً آخر.',
      errorEn: 'This username is already taken. Choose another one.',
    };
  }

  const pRes = validateAdminPassword(input.newPassword);
  if (!pRes.ok) return pRes;

  if (input.newPassword !== input.confirmPassword) {
    return {
      ok: false,
      errorAr: 'تأكيد كلمة المرور الجديدة غير مطابق.',
      errorEn: 'New password confirmation does not match.',
    };
  }

  const isSame = await verifyPasswordPbkdf2(
    input.newPassword,
    target.saltHex,
    target.passwordHashHex,
    target.iterations,
  );
  if (isSame) {
    return {
      ok: false,
      errorAr: 'يجب اختيار كلمة مرور جديدة مختلفة عن كلمة المرور الحالية.',
      errorEn: 'New password must differ from the current password.',
    };
  }

  const displayName =
    input.newDisplayName && input.newDisplayName.trim().length >= 2
      ? input.newDisplayName.trim().slice(0, 80)
      : target.displayName;
  const hashed = await hashPasswordWithRandomSalt(input.newPassword);
  const now = new Date().toISOString();

  const updated: StoredAdminAccount = {
    ...target,
    username: uRes.username,
    displayName,
    fullName: displayName,
    saltHex: hashed.saltHex,
    passwordHashHex: hashed.passwordHashHex,
    iterations: hashed.iterations,
    mustChangePassword: false,
    initialSetupCompleted: true,
    setupCompletedAt: now,
    updatedAt: now,
  };

  saveAllSystemAdmins(admins.map((a) => (a.id === target.id ? updated : a)));
  return { ok: true, account: updated };
}

export async function updateSystemAdminAccount(input: {
  adminId: string;
  callerIsSystemAdmin?: boolean;
  currentPassword?: string;
  newUsername?: string;
  newDisplayName?: string;
  newPassword?: string;
  requireCurrentPassword?: boolean;
  existingEmployeeUsernames?: string[];
}): Promise<
  | { ok: true; account: StoredAdminAccount }
  | { ok: false; errorAr: string; errorEn: string }
> {
  if (input.callerIsSystemAdmin === false) {
    return {
      ok: false,
      errorAr: 'غير مصرح لك بتعديل بيانات حساب مدير النظام.',
      errorEn: 'Unauthorized: only a System Administrator can modify admin credentials.',
    };
  }

  const admins = loadAllSystemAdmins();
  const target = admins.find((a) => a.id === input.adminId);
  if (!target) {
    return {
      ok: false,
      errorAr: 'حساب مدير النظام غير موجود.',
      errorEn: 'System administrator account not found.',
    };
  }

  const wantsPasswordChange = Boolean(input.newPassword);
  const trimmedNewUsername = input.newUsername?.trim().toLowerCase() ?? '';
  const wantsUsernameChange = Boolean(trimmedNewUsername) && trimmedNewUsername !== target.username.toLowerCase();

  if (input.requireCurrentPassword !== false && (wantsPasswordChange || wantsUsernameChange)) {
    const okCurr =
      typeof input.currentPassword === 'string' &&
      input.currentPassword.length > 0 &&
      (await verifyPasswordPbkdf2(
        input.currentPassword,
        target.saltHex,
        target.passwordHashHex,
        target.iterations,
      ));
    if (!okCurr) {
      return {
        ok: false,
        errorAr: 'كلمة المرور الحالية غير صحيحة.',
        errorEn: 'Current password is incorrect.',
      };
    }
  }

  let nextUsername = target.username;
  if (input.newUsername !== undefined && input.newUsername.trim() !== '') {
    const uRes = validateAdminUsername(input.newUsername);
    if (!uRes.ok) return uRes;
    const empSet = new Set((input.existingEmployeeUsernames ?? []).map((u) => u.trim().toLowerCase()));
    if (
      admins.some((a) => a.id !== target.id && a.username.toLowerCase() === uRes.username) ||
      (uRes.username !== target.username.toLowerCase() && empSet.has(uRes.username))
    ) {
      return {
        ok: false,
        errorAr: 'اسم المستخدم هذا مستخدم بالفعل لحساب آخر.',
        errorEn: 'This username is already used by another account.',
      };
    }
    nextUsername = uRes.username;
  }

  let nextDisplayName = target.displayName;
  if (input.newDisplayName !== undefined && input.newDisplayName.trim() !== '') {
    if (input.newDisplayName.trim().length < 2) {
      return {
        ok: false,
        errorAr: 'الاسم الظاهر يجب أن لا يقل عن حرفين.',
        errorEn: 'Display name must be at least 2 characters.',
      };
    }
    nextDisplayName = input.newDisplayName.trim().slice(0, 80);
  }

  let nextSaltHex = target.saltHex;
  let nextHashHex = target.passwordHashHex;
  let nextIterations = target.iterations;
  let nextMustChange = target.mustChangePassword;

  if (input.newPassword !== undefined && input.newPassword !== '') {
    const pRes = validateAdminPassword(input.newPassword);
    if (!pRes.ok) return pRes;
    const isSame = await verifyPasswordPbkdf2(
      input.newPassword,
      target.saltHex,
      target.passwordHashHex,
      target.iterations,
    );
    if (isSame) {
      return {
        ok: false,
        errorAr: 'يجب اختيار كلمة مرور جديدة مختلفة عن كلمة المرور المؤقتة أو الحالية.',
        errorEn: 'New password must differ from the current/temporary password.',
      };
    }
    const hashed = await hashPasswordWithRandomSalt(input.newPassword);
    nextSaltHex = hashed.saltHex;
    nextHashHex = hashed.passwordHashHex;
    nextIterations = hashed.iterations;
    nextMustChange = false;
  }

  const updated: StoredAdminAccount = {
    ...target,
    username: nextUsername,
    displayName: nextDisplayName,
    fullName: nextDisplayName,
    saltHex: nextSaltHex,
    passwordHashHex: nextHashHex,
    iterations: nextIterations,
    mustChangePassword: nextMustChange,
    updatedAt: new Date().toISOString(),
  };

  saveAllSystemAdmins(admins.map((a) => (a.id === target.id ? updated : a)));
  return { ok: true, account: updated };
}

export async function createSecondarySystemAdmin(input: {
  orgId: string;
  branchId: string;
  username: string;
  displayName: string;
  password: string;
}): Promise<
  | { ok: true; account: StoredAdminAccount }
  | { ok: false; errorAr: string; errorEn: string }
> {
  const uRes = validateAdminUsername(input.username);
  if (!uRes.ok) return uRes;
  const pRes = validateAdminPassword(input.password);
  if (!pRes.ok) return pRes;
  const displayName = input.displayName.trim();
  if (displayName.length < 2) {
    return {
      ok: false,
      errorAr: 'أدخل اسم مدير النظام الجديد.',
      errorEn: 'Enter the new administrator display name.',
    };
  }
  const admins = loadAllSystemAdmins();
  if (admins.some((a) => a.username === uRes.username)) {
    return {
      ok: false,
      errorAr: 'اسم المستخدم هذا مستخدم بالفعل.',
      errorEn: 'Username already exists.',
    };
  }
  const hashed = await hashPasswordWithRandomSalt(input.password);
  const now = new Date().toISOString();
  const id = `sys-admin-${Date.now().toString(36)}`;
  const account: StoredAdminAccount = {
    version: 2,
    id,
    userId: id,
    orgId: input.orgId,
    branchId: input.branchId,
    username: uRes.username,
    displayName: displayName.slice(0, 80),
    fullName: displayName.slice(0, 80),
    saltHex: hashed.saltHex,
    passwordHashHex: hashed.passwordHashHex,
    iterations: hashed.iterations,
    isPrimary: false,
    isActive: true,
    mustChangePassword: true,
    initialSetupCompleted: false,
    setupCompletedAt: null,
    createdAt: now,
    updatedAt: now,
    lastLoginAt: null,
  };
  saveAllSystemAdmins([...admins, account]);
  return { ok: true, account };
}

export function setSystemAdminActive(
  adminId: string,
  isActive: boolean,
  callerIsSystemAdmin?: boolean,
): { ok: true; admins: StoredAdminAccount[] } | { ok: false; errorAr: string; errorEn: string } {
  if (callerIsSystemAdmin === false) {
    return {
      ok: false,
      errorAr: 'غير مصرح لك بتعديل حالة حساب مدير النظام.',
      errorEn: 'Unauthorized: only a System Administrator can change admin status.',
    };
  }
  const admins = loadAllSystemAdmins();
  const target = admins.find((a) => a.id === adminId);
  if (!target) {
    return { ok: false, errorAr: 'الحساب غير موجود.', errorEn: 'Admin account not found.' };
  }
  if (!isActive) {
    if (target.isPrimary) {
      return {
        ok: false,
        errorAr: 'لا يمكن تعطيل حساب مدير النظام الأساسي.',
        errorEn: 'The primary System Administrator account cannot be deactivated.',
      };
    }
    const activeCount = admins.filter((a) => a.isActive && a.id !== target.id).length;
    if (activeCount === 0) {
      return {
        ok: false,
        errorAr: 'لا يمكن تعطيل آخر مدير نظام نشط.',
        errorEn: 'Cannot deactivate the last active System Administrator.',
      };
    }
  }
  const next = admins.map((a) =>
    a.id === adminId ? { ...a, isActive, updatedAt: new Date().toISOString() } : a,
  );
  saveAllSystemAdmins(next);
  return { ok: true, admins: next };
}
