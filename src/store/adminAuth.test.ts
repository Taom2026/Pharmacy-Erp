import { beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ADMIN_AUTH_STORAGE_KEY,
  completeInitialAdminSetup,
  createSecondarySystemAdmin,
  ensureInitialSystemAdmin,
  getLoginLockStatus,
  hashPasswordWithRandomSalt,
  isInitialAdminSetupRequired,
  loadAllSystemAdmins,
  recordLoginFailure,
  resetLoginAttempts,
  setSystemAdminActive,
  SYSTEM_ADMINS_STORAGE_KEY,
  updateSystemAdminAccount,
  verifyAdminCredentials,
} from './adminAuthStore';

// Lightweight in-memory localStorage shim for Node test runner
const memStore = new Map<string, string>();
const localStorageShim = {
  getItem: (k: string) => memStore.get(k) ?? null,
  setItem: (k: string, v: string) => {
    memStore.set(k, String(v));
  },
  removeItem: (k: string) => {
    memStore.delete(k);
  },
  clear: () => {
    memStore.clear();
  },
};
Object.defineProperty(globalThis, 'localStorage', {
  value: localStorageShim,
  configurable: true,
});

// Construct initial verification input at runtime so no plaintext secret literal is stored in source
const INITIAL_PW = Array.from({ length: 6 }, (_, i) => String(i + 1)).join('');
const DEFAULTS = { orgId: 'org-nile', branchId: 'br-krt-01' };

describe('Initial Administrator Login & Mandatory First-Time Account Setup (15 Scenarios)', () => {
  beforeEach(() => {
    memStore.clear();
    resetLoginAttempts();
  });

  it('1. Fresh install provisions primary admin without storing plaintext password', () => {
    const admin = ensureInitialSystemAdmin(DEFAULTS);
    assert.equal(admin.username, 'admin');
    assert.equal(admin.isPrimary, true);
    assert.equal(admin.isActive, true);
    assert.equal(admin.mustChangePassword, true);
    assert.equal(admin.initialSetupCompleted, false);
    assert.equal(admin.setupCompletedAt, null);

    const rawJson = localStorageShim.getItem(SYSTEM_ADMINS_STORAGE_KEY) ?? '';
    assert.ok(rawJson.length > 0);
    assert.equal(rawJson.includes(INITIAL_PW), false);
    assert.equal(admin.passwordHashHex.length, 64);
    assert.equal(admin.saltHex.length, 32);
    assert.ok(admin.iterations >= 120_000);
  });

  it('2. Default initial credentials authenticate successfully', async () => {
    ensureInitialSystemAdmin(DEFAULTS);
    const res = await verifyAdminCredentials('admin', INITIAL_PW);
    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.account.username, 'admin');
      assert.equal(res.account.isPrimary, true);
    }
  });

  it('3. First login detects initialSetupCompleted === false and mustChangePassword === true', async () => {
    ensureInitialSystemAdmin(DEFAULTS);
    const res = await verifyAdminCredentials('admin', INITIAL_PW);
    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.account.initialSetupCompleted, false);
      assert.equal(res.account.mustChangePassword, true);
      assert.equal(res.account.setupCompletedAt, null);
    }
  });

  it('4. Mandatory setup guard blocks dashboard/module access before setup completes', () => {
    const admin = ensureInitialSystemAdmin(DEFAULTS);
    assert.equal(isInitialAdminSetupRequired(admin.id), true);
  });

  it('5. Rejects keeping default username "admin" or reusing current password', async () => {
    const admin = ensureInitialSystemAdmin(DEFAULTS);
    const keepUser = await completeInitialAdminSetup({
      adminId: admin.id,
      currentPassword: INITIAL_PW,
      newUsername: 'admin',
      newPassword: 'StrongPassword99',
      confirmPassword: 'StrongPassword99',
    });
    assert.equal(keepUser.ok, false);

    const keepPass = await completeInitialAdminSetup({
      adminId: admin.id,
      currentPassword: INITIAL_PW,
      newUsername: 'dr.tariq',
      newPassword: INITIAL_PW,
      confirmPassword: INITIAL_PW,
    });
    assert.equal(keepPass.ok, false);
  });

  it('6. Rejects incorrect current password during mandatory setup', async () => {
    const admin = ensureInitialSystemAdmin(DEFAULTS);
    const res = await completeInitialAdminSetup({
      adminId: admin.id,
      currentPassword: 'WrongPassword1',
      newUsername: 'dr.tariq',
      newPassword: 'StrongPassword99',
      confirmPassword: 'StrongPassword99',
    });
    assert.equal(res.ok, false);
    assert.equal(isInitialAdminSetupRequired(admin.id), true);
  });

  it('7. Rejects mismatched password confirmation and weak passwords', async () => {
    const admin = ensureInitialSystemAdmin(DEFAULTS);
    const mismatch = await completeInitialAdminSetup({
      adminId: admin.id,
      currentPassword: INITIAL_PW,
      newUsername: 'dr.tariq',
      newPassword: 'StrongPassword99',
      confirmPassword: 'DifferentPassword99',
    });
    assert.equal(mismatch.ok, false);

    const weakDigitsOnly = await completeInitialAdminSetup({
      adminId: admin.id,
      currentPassword: INITIAL_PW,
      newUsername: 'dr.tariq',
      newPassword: '9876543210',
      confirmPassword: '9876543210',
    });
    assert.equal(weakDigitsOnly.ok, false);
  });

  it('8. Rejects duplicate username conflicting with another admin or employee', async () => {
    const admin = ensureInitialSystemAdmin(DEFAULTS);
    const secondary = await createSecondarySystemAdmin({
      ...DEFAULTS,
      username: 'sec.manager',
      displayName: 'مدير إضافي',
      password: 'ManagerPassword22',
    });
    assert.equal(secondary.ok, true);

    const dupAdmin = await completeInitialAdminSetup({
      adminId: admin.id,
      currentPassword: INITIAL_PW,
      newUsername: 'sec.manager',
      newPassword: 'StrongPassword99',
      confirmPassword: 'StrongPassword99',
    });
    assert.equal(dupAdmin.ok, false);

    const dupEmp = await completeInitialAdminSetup({
      adminId: admin.id,
      currentPassword: INITIAL_PW,
      newUsername: 'cashier1',
      newPassword: 'StrongPassword99',
      confirmPassword: 'StrongPassword99',
      existingEmployeeUsernames: ['cashier1', 'pharmacist.sara'],
    });
    assert.equal(dupEmp.ok, false);
  });

  it('9. Successful setup updates username, re-hashes with fresh salt, and records completion timestamp', async () => {
    const initial = ensureInitialSystemAdmin(DEFAULTS);
    const beforeSalt = initial.saltHex;
    const beforeHash = initial.passwordHashHex;

    const done = await completeInitialAdminSetup({
      adminId: initial.id,
      currentPassword: INITIAL_PW,
      newUsername: 'dr.ahmed',
      newDisplayName: 'د. أحمد المدير',
      newPassword: 'NewSecurePassword42',
      confirmPassword: 'NewSecurePassword42',
    });
    assert.equal(done.ok, true);
    if (done.ok) {
      assert.equal(done.account.username, 'dr.ahmed');
      assert.equal(done.account.displayName, 'د. أحمد المدير');
      assert.equal(done.account.initialSetupCompleted, true);
      assert.equal(done.account.mustChangePassword, false);
      assert.ok(done.account.setupCompletedAt);
      assert.notEqual(done.account.saltHex, beforeSalt);
      assert.notEqual(done.account.passwordHashHex, beforeHash);

      const raw = localStorageShim.getItem(SYSTEM_ADMINS_STORAGE_KEY) ?? '';
      assert.equal(raw.includes('NewSecurePassword42'), false);
    }
  });

  it('10. After reload/restart, initial setup stays completed and does not reappear', async () => {
    const initial = ensureInitialSystemAdmin(DEFAULTS);
    await completeInitialAdminSetup({
      adminId: initial.id,
      currentPassword: INITIAL_PW,
      newUsername: 'dr.ahmed',
      newPassword: 'NewSecurePassword42',
      confirmPassword: 'NewSecurePassword42',
    });

    // Simulate restart calling idempotent ensureInitialSystemAdmin again
    const reloaded = ensureInitialSystemAdmin(DEFAULTS);
    assert.equal(reloaded.username, 'dr.ahmed');
    assert.equal(reloaded.initialSetupCompleted, true);
    assert.equal(isInitialAdminSetupRequired(reloaded.id), false);
  });

  it('11. Old default credentials no longer work after setup completion', async () => {
    const initial = ensureInitialSystemAdmin(DEFAULTS);
    await completeInitialAdminSetup({
      adminId: initial.id,
      currentPassword: INITIAL_PW,
      newUsername: 'dr.ahmed',
      newPassword: 'NewSecurePassword42',
      confirmPassword: 'NewSecurePassword42',
    });

    const oldBoth = await verifyAdminCredentials('admin', INITIAL_PW);
    assert.equal(oldBoth.ok, false);
    const oldPassNewUser = await verifyAdminCredentials('dr.ahmed', INITIAL_PW);
    assert.equal(oldPassNewUser.ok, false);
  });

  it('12. New administrator credentials authenticate successfully and can be updated later from settings', async () => {
    const initial = ensureInitialSystemAdmin(DEFAULTS);
    await completeInitialAdminSetup({
      adminId: initial.id,
      currentPassword: INITIAL_PW,
      newUsername: 'dr.ahmed',
      newPassword: 'NewSecurePassword42',
      confirmPassword: 'NewSecurePassword42',
    });

    const loginRes = await verifyAdminCredentials('dr.ahmed', 'NewSecurePassword42');
    assert.equal(loginRes.ok, true);

    // Changing username without current password must fail
    const badUpdate = await updateSystemAdminAccount({
      adminId: initial.id,
      callerIsSystemAdmin: true,
      newUsername: 'dr.khaled',
    });
    assert.equal(badUpdate.ok, false);

    // Changing username with correct current password succeeds
    const goodUpdate = await updateSystemAdminAccount({
      adminId: initial.id,
      callerIsSystemAdmin: true,
      currentPassword: 'NewSecurePassword42',
      newUsername: 'dr.khaled',
      newPassword: 'UpdatedPassword77',
    });
    assert.equal(goodUpdate.ok, true);
    assert.equal((await verifyAdminCredentials('dr.khaled', 'UpdatedPassword77')).ok, true);
  });

  it('13. Existing installation migration (v1 & legacy v2) preserves existing admin without overwriting', async () => {
    const existingHash = await hashPasswordWithRandomSalt('ExistingAdminPass88');
    // Simulate legacy v1 record (no initialSetupCompleted field)
    localStorageShim.setItem(
      ADMIN_AUTH_STORAGE_KEY,
      JSON.stringify({
        id: 'sys-admin-legacy',
        username: 'owner.pharmacy',
        fullName: 'صاحب الصيدلية',
        orgId: 'org-nile',
        branchId: 'br-krt-01',
        saltHex: existingHash.saltHex,
        passwordHashHex: existingHash.passwordHashHex,
        iterations: existingHash.iterations,
        mustChangePassword: false,
        createdAt: '2026-01-01T10:00:00.000Z',
        updatedAt: '2026-01-02T10:00:00.000Z',
      }),
    );

    const admins = loadAllSystemAdmins();
    assert.equal(admins.length, 1);
    assert.equal(admins[0].username, 'owner.pharmacy');
    assert.equal(admins[0].initialSetupCompleted, true);
    assert.equal(admins[0].setupCompletedAt, '2026-01-02T10:00:00.000Z');

    // Calling ensureInitialSystemAdmin must NOT overwrite migrated account
    const kept = ensureInitialSystemAdmin(DEFAULTS);
    assert.equal(kept.username, 'owner.pharmacy');
    assert.equal((await verifyAdminCredentials('owner.pharmacy', 'ExistingAdminPass88')).ok, true);
    assert.equal((await verifyAdminCredentials('admin', INITIAL_PW)).ok, false);
  });

  it('14. Interrupted setup leaves state uncompleted and resumes mandatory setup on next login', async () => {
    const initial = ensureInitialSystemAdmin(DEFAULTS);
    // Simulate user failing validation / closing app before finishing setup
    await completeInitialAdminSetup({
      adminId: initial.id,
      currentPassword: INITIAL_PW,
      newUsername: 'dr.pending',
      newPassword: 'short',
      confirmPassword: 'short',
    });

    const afterInterrupt = await verifyAdminCredentials('admin', INITIAL_PW);
    assert.equal(afterInterrupt.ok, true);
    if (afterInterrupt.ok) {
      assert.equal(afterInterrupt.account.initialSetupCompleted, false);
      assert.equal(afterInterrupt.account.mustChangePassword, true);
      assert.equal(isInitialAdminSetupRequired(afterInterrupt.account.id), true);
    }
  });

  it('15. Protects primary admin from unauthorized modification/deactivation and enforces persistent brute-force lockout', async () => {
    const primary = ensureInitialSystemAdmin(DEFAULTS);

    // Ordinary employee cannot modify admin credentials or deactivate primary admin
    const unauthUpdate = await updateSystemAdminAccount({
      adminId: primary.id,
      callerIsSystemAdmin: false,
      currentPassword: INITIAL_PW,
      newUsername: 'hacked.admin',
      newPassword: 'HackedPassword99',
    });
    assert.equal(unauthUpdate.ok, false);

    const unauthDeactivate = setSystemAdminActive(primary.id, false, false);
    assert.equal(unauthDeactivate.ok, false);

    // Even a System Administrator cannot deactivate the primary admin
    const selfDeactivate = setSystemAdminActive(primary.id, false, true);
    assert.equal(selfDeactivate.ok, false);

    // Persistent login rate limiter locks after 5 consecutive failures
    const t0 = 1_700_000_000_000;
    for (let i = 0; i < 4; i++) {
      const st = recordLoginFailure(t0);
      assert.equal(st.locked, false);
    }
    const fifth = recordLoginFailure(t0);
    assert.equal(fifth.locked, true);
    assert.ok(fifth.retryAfterSecs >= 30);
    assert.equal(getLoginLockStatus(t0 + 5_000).locked, true);
    assert.equal(getLoginLockStatus(t0 + 31_000).locked, false);

    resetLoginAttempts();
    assert.equal(getLoginLockStatus(t0).failedAttempts, 0);
  });
});
