import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  ensureInitialSystemAdmin,
  loadAllSystemAdmins,
  saveAllSystemAdmins,
  SYSTEM_ADMINS_STORAGE_KEY,
  verifyAdminCredentials,
  verifyAdminPasswordForSensitiveAction,
} from './adminAuthStore';
import { getAuditActionMeta } from './auditLogHelper';
import { SYSTEM_BRAND } from './brandingStore';
import {
  isUntouchedLegacyDemoState,
  loadErpState,
  migrateErpStateToLatest,
  saveErpState,
  wipeAllOperationalDataClean,
} from './erpStore';
import { createCleanProductionErpState, createInitialErpState, ERP_SCHEMA_VERSION } from './seedData';
import { APP_VERSION } from './updaterStore';

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
  };
}

test('release version metadata is valid SemVer (>= 1.0.0) and consistent across files', () => {
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
  const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8')) as { version: string };
  const tauriConf = JSON.parse(fs.readFileSync(path.join(repoRoot, 'src-tauri', 'tauri.conf.json'), 'utf8')) as { version: string };

  assert.match(APP_VERSION, /^\d+\.\d+\.\d+$/);
  const major = Number(APP_VERSION.split('.')[0]);
  assert.ok(major >= 1, `Expected production release major version >= 1, got ${APP_VERSION}`);

  assert.equal(SYSTEM_BRAND.version, APP_VERSION);
  assert.equal(pkg.version, APP_VERSION);
  assert.equal(tauriConf.version, APP_VERSION);
  assert.equal(SYSTEM_BRAND.releaseType, 'Official Stable Release');
  assert.equal(SYSTEM_BRAND.releaseChannel, 'Production');
});

test('clean production state contains zero demo or sample business records', () => {
  const clean = createCleanProductionErpState();
  assert.equal(clean.schemaVersion, ERP_SCHEMA_VERSION);
  assert.equal(clean.organizations.length, 1);
  assert.equal(clean.branches.length, 1);
  assert.equal(clean.employees.length, 0);
  assert.equal(clean.products.length, 0);
  assert.equal(clean.batches.length, 0);
  assert.equal(clean.movements.length, 0);
  assert.equal(clean.suppliers.length, 0);
  assert.equal(clean.customers.length, 0);
  assert.equal(clean.prescriptions.length, 0);
  assert.equal(clean.purchases.length, 0);
  assert.equal(clean.purchaseReturns?.length ?? 0, 0);
  assert.equal(clean.sales.length, 0);
  assert.equal(clean.salesReturns?.length ?? 0, 0);
  assert.equal(clean.branchTransfers?.length ?? 0, 0);
  assert.equal(clean.exchangeRates?.length ?? 0, 0);
  assert.equal(clean.shiftHistory?.length ?? 0, 0);
  assert.equal(clean.vouchers?.length ?? 0, 0);
  assert.equal(clean.journals.length, 0);
  assert.equal(clean.banks.length, 0);
  assert.equal(clean.auditLogs.length, 0);
  assert.equal(clean.outbox.length, 0);
  assert.equal(clean.medicalInstitutions?.length ?? 0, 0);
  assert.equal(clean.medicalContractRules?.length ?? 0, 0);
  assert.equal(clean.medicalClaims?.length ?? 0, 0);
  assert.equal(clean.medicalClaimSubmissions?.length ?? 0, 0);
  assert.equal(clean.medicalClaimPayments?.length ?? 0, 0);
  assert.equal(clean.cashboxes.length, 1);
  assert.equal(clean.cashboxes[0].isShiftOpen, false);
  assert.equal(clean.cashboxes[0].shiftOpenedAt, null);
  assert.equal(clean.receiptSeq, 1);
  assert.equal(clean.journalSeq, 1);
  assert.equal(clean.purchaseSeq, 1);
  assert.equal(clean.claimSeq, 1);

  const codes = new Set(clean.accounts.map((a) => a.code));
  for (const required of ['1010', '1020', '1100', '1120', '1200', '2010', '3010', '4010', '5010', '5100']) {
    assert.equal(codes.has(required), true, `Missing required GL account ${required}`);
  }
});

test('fresh install loadErpState returns clean empty state and does not inject medical contracts', () => {
  const prevStorage = globalThis.localStorage;
  globalThis.localStorage = createMemoryStorage();
  try {
    const fresh = loadErpState();
    assert.equal(fresh.products.length, 0);
    assert.equal(fresh.customers.length, 0);
    assert.equal(fresh.suppliers.length, 0);
    assert.equal(fresh.employees.length, 0);
    assert.equal(fresh.banks.length, 0);
    assert.equal(fresh.journals.length, 0);
    assert.equal(fresh.auditLogs.length, 0);
    assert.equal(fresh.medicalInstitutions?.length ?? 0, 0);
    assert.equal(fresh.medicalContractRules?.length ?? 0, 0);

    // Calling migrateErpStateToLatest on an existing v3 clean state must NOT seed contracts
    const remigrated = migrateErpStateToLatest(fresh);
    assert.equal(remigrated.medicalInstitutions?.length ?? 0, 0);
    assert.equal(remigrated.medicalContractRules?.length ?? 0, 0);
  } finally {
    globalThis.localStorage = prevStorage;
  }
});

test('existing saved production records are preserved untouched on reload', () => {
  const prevStorage = globalThis.localStorage;
  globalThis.localStorage = createMemoryStorage();
  try {
    const state = createCleanProductionErpState();
    state.organizations[0].nameAr = 'صيدلية الأمل الإنتاجية';
    state.organizations[0].nameEn = 'Al-Amal Production Pharmacy';
    state.customers.push({
      id: 'cus-real-1',
      orgId: state.organizations[0].id,
      fullName: 'Real Customer',
      phone: '+249 91 000 0001',
      insuranceProvider: 'None',
      creditLimitMinor: 100000,
      balanceMinor: 0,
    });
    saveErpState(state);

    const reloaded = loadErpState();
    assert.equal(reloaded.organizations[0].nameEn, 'Al-Amal Production Pharmacy');
    assert.equal(reloaded.customers.length, 1);
    assert.equal(reloaded.customers[0].id, 'cus-real-1');
  } finally {
    globalThis.localStorage = prevStorage;
  }
});

test('ensureInitialSystemAdmin creates initial admin once and never overwrites completed admin', () => {
  const prevStorage = globalThis.localStorage;
  globalThis.localStorage = createMemoryStorage();
  try {
    const first = ensureInitialSystemAdmin({ orgId: 'org-main', branchId: 'br-main-01' });
    assert.equal(first.username, 'admin');
    assert.equal(first.mustChangePassword, true);
    assert.equal(first.initialSetupCompleted, false);

    // Simulate completed setup with custom username
    const completed = {
      ...first,
      username: 'pharmacy_owner',
      mustChangePassword: false,
      initialSetupCompleted: true,
      setupCompletedAt: '2026-12-30T10:00:00.000Z',
    };
    saveAllSystemAdmins([completed]);

    // Subsequent app launches/updates must never reset or recreate default admin
    const afterUpdate = ensureInitialSystemAdmin({ orgId: 'org-main', branchId: 'br-main-01' });
    assert.equal(afterUpdate.username, 'pharmacy_owner');
    assert.equal(afterUpdate.initialSetupCompleted, true);
    assert.equal(afterUpdate.mustChangePassword, false);
    assert.equal(loadAllSystemAdmins().length, 1);
    assert.ok(globalThis.localStorage.getItem(SYSTEM_ADMINS_STORAGE_KEY));
  } finally {
    globalThis.localStorage = prevStorage;
  }
});

test('default admin/123456 login succeeds after ensureInitialSystemAdmin and requires initial setup', async () => {
  const prevStorage = globalThis.localStorage;
  globalThis.localStorage = createMemoryStorage();
  try {
    ensureInitialSystemAdmin({ orgId: 'org-main', branchId: 'br-main-01' });
    const res = await verifyAdminCredentials('admin', '123456');
    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.account.username, 'admin');
      assert.equal(res.account.mustChangePassword, true);
      assert.equal(res.account.initialSetupCompleted, false);
    }
    const bad = await verifyAdminCredentials('admin', 'wrong-password');
    assert.equal(bad.ok, false);
  } finally {
    globalThis.localStorage = prevStorage;
  }
});

test('untouched legacy pre-V1.0.0 demo snapshot in localStorage is automatically replaced with clean empty state', () => {
  const prevStorage = globalThis.localStorage;
  globalThis.localStorage = createMemoryStorage();
  try {
    const legacyDemo = createInitialErpState();
    assert.equal(isUntouchedLegacyDemoState(legacyDemo), true);
    saveErpState(legacyDemo);

    const loaded = loadErpState();
    assert.equal(loaded.organizations.length, 1);
    assert.equal(loaded.organizations[0].id, 'org-main');
    assert.equal(loaded.products.length, 0);
    assert.equal(loaded.customers.length, 0);
    assert.equal(loaded.suppliers.length, 0);
    assert.equal(loaded.employees.length, 0);
    assert.equal(loaded.banks.length, 0);
    assert.equal(loaded.journals.length, 0);
    assert.equal(loaded.auditLogs.length, 0);
    assert.equal(loaded.medicalInstitutions?.length ?? 0, 0);
  } finally {
    globalThis.localStorage = prevStorage;
  }
});

test('legacy snapshot with even one real added record is preserved intact', () => {
  const prevStorage = globalThis.localStorage;
  globalThis.localStorage = createMemoryStorage();
  try {
    const modifiedLegacy = createInitialErpState();
    modifiedLegacy.customers.push({
      id: 'cus-real-99',
      orgId: 'org-nile',
      fullName: 'Real Pharmacy Customer',
      phone: '+249 91 999 9999',
      insuranceProvider: 'None',
      creditLimitMinor: 50000,
      balanceMinor: 0,
    });
    assert.equal(isUntouchedLegacyDemoState(modifiedLegacy), false);
    saveErpState(modifiedLegacy);

    const loaded = loadErpState();
    assert.equal(loaded.customers.some((c) => c.id === 'cus-real-99'), true);
  } finally {
    globalThis.localStorage = prevStorage;
  }
});

test('verifyAdminPasswordForSensitiveAction enforces password check and rate-limit lockout', async () => {
  const prevStorage = globalThis.localStorage;
  globalThis.localStorage = createMemoryStorage();
  try {
    const admin = ensureInitialSystemAdmin({ orgId: 'org-main', branchId: 'br-main-01' });
    const baseNow = 1_800_000_000_000;

    // Empty password rejected
    const empty = await verifyAdminPasswordForSensitiveAction({
      adminId: admin.id,
      password: '',
      nowMs: baseNow,
    });
    assert.equal(empty.ok, false);

    // Unknown admin rejected
    const unknown = await verifyAdminPasswordForSensitiveAction({
      adminId: 'non-existent-admin',
      password: '123456',
      nowMs: baseNow,
    });
    assert.equal(unknown.ok, false);

    // 5 consecutive wrong passwords trigger lockout
    for (let i = 0; i < 4; i++) {
      const fail = await verifyAdminPasswordForSensitiveAction({
        adminId: admin.id,
        password: 'wrong-password',
        nowMs: baseNow + i * 100,
      });
      assert.equal(fail.ok, false);
      if (!fail.ok) assert.equal(fail.locked, false);
    }
    const fifth = await verifyAdminPasswordForSensitiveAction({
      adminId: admin.id,
      password: 'wrong-password',
      nowMs: baseNow + 500,
    });
    assert.equal(fifth.ok, false);
    if (!fifth.ok) {
      assert.equal(fifth.locked, true);
      assert.ok(fifth.retryAfterSecs > 0);
    }

    // Even correct password is blocked during active lockout
    const duringLock = await verifyAdminPasswordForSensitiveAction({
      adminId: admin.id,
      password: '123456',
      nowMs: baseNow + 1000,
    });
    assert.equal(duringLock.ok, false);
    if (!duringLock.ok) assert.equal(duringLock.locked, true);

    // After lockout expires, correct password succeeds and clears attempts
    const afterLock = await verifyAdminPasswordForSensitiveAction({
      adminId: admin.id,
      password: '123456',
      nowMs: baseNow + 60 * 1000,
    });
    assert.equal(afterLock.ok, true);
    if (afterLock.ok) assert.equal(afterLock.account.id, admin.id);
  } finally {
    globalThis.localStorage = prevStorage;
  }
});

test('wipeAllOperationalDataClean removes business records and pre-migration backup while preserving system_admins', async () => {
  const prevStorage = globalThis.localStorage;
  globalThis.localStorage = createMemoryStorage();
  try {
    const admin = ensureInitialSystemAdmin({ orgId: 'org-main', branchId: 'br-main-01' });
    const populated = createInitialErpState();
    saveErpState(populated);
    globalThis.localStorage.setItem('pharmacy_chain_erp_backup_v1', JSON.stringify(populated));

    const wiped = await wipeAllOperationalDataClean(admin.username);
    assert.equal(wiped.products.length, 0);
    assert.equal(wiped.batches.length, 0);
    assert.equal(wiped.customers.length, 0);
    assert.equal(wiped.suppliers.length, 0);
    assert.equal(wiped.employees.length, 0);
    assert.equal(wiped.banks.length, 0);
    assert.equal(wiped.sales.length, 0);
    assert.equal(wiped.purchases.length, 0);
    assert.equal(wiped.journals.length, 0);
    assert.equal(wiped.medicalInstitutions?.length ?? 0, 0);
    assert.equal(wiped.auditLogs.length, 1);
    assert.equal(wiped.auditLogs[0]?.action, 'ALL_DATA_WIPED');
    assert.equal(globalThis.localStorage.getItem('pharmacy_chain_erp_backup_v1'), null);

    // System admin account must remain intact
    const adminsAfter = loadAllSystemAdmins();
    assert.equal(adminsAfter.length, 1);
    assert.equal(adminsAfter[0]?.id, admin.id);

    // Reloaded state stays clean (does not restore demo data)
    const reloaded = loadErpState();
    assert.equal(reloaded.products.length, 0);
    assert.equal(reloaded.auditLogs.length, 1);
    assert.equal(reloaded.auditLogs[0]?.action, 'ALL_DATA_WIPED');

    // Audit label exists in both Arabic and English
    const meta = getAuditActionMeta('ALL_DATA_WIPED');
    assert.equal(meta.labelAr, 'حذف جميع البيانات التشغيلية');
    assert.equal(meta.labelEn, 'All Operational Data Wiped');
  } finally {
    globalThis.localStorage = prevStorage;
  }
});

