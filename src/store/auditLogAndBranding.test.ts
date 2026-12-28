import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  filterAuditLogs,
  formatAuditDateTime,
  getAuditActionMeta,
  getAuditModuleLabel,
  getAuditStatusLabel,
  paginateAuditLogs,
  redactSensitiveAuditText,
} from './auditLogHelper';
import {
  DEFAULT_BRANDING,
  NEUTRAL_APP_NAME_AR,
  NEUTRAL_APP_NAME_EN,
  resolveBrandName,
} from './brandingStore';
import { AuditLogEntry, Organization } from '../types/erp';

const SAMPLE_LOGS: AuditLogEntry[] = [
  {
    id: 'aud-1',
    orgId: 'org-1',
    branchId: 'br-1',
    actor: 'ahmed.pharmacist',
    action: 'SALE_POSTED',
    resourceType: 'sale_invoice',
    resourceId: 'INV-1001',
    summary: 'Posted cash sale 25,000 SDG',
    prevHash: '0',
    entryHash: 'h1',
    createdAt: '2026-12-20T09:15:30.000Z',
  },
  {
    id: 'aud-2',
    orgId: 'org-1',
    branchId: 'br-1',
    actor: 'sara.admin',
    action: 'LOGIN_FAILED',
    resourceType: 'auth_session',
    resourceId: 'sess-2',
    summary: 'Failed login password=SuperSecret123! token: abc.def.ghi',
    prevHash: 'h1',
    entryHash: 'h2',
    createdAt: '2026-12-21T14:40:00.000Z',
  },
  {
    id: 'aud-3',
    orgId: 'org-1',
    branchId: 'br-2',
    actor: 'sara.admin',
    action: 'STOCK_ADJUSTED',
    resourceType: 'inventory_batch',
    resourceId: 'LOT-99',
    summary: 'Expired batch write-off Bearer eyJhbGciOiJIUzI1NiJ9.xyz.sig',
    prevHash: 'h2',
    entryHash: 'h3',
    createdAt: '2026-12-22T18:05:12.000Z',
  },
];

describe('Audit Log Helper', () => {
  it('humanizes known and unknown action codes in Arabic and English', () => {
    const saleMeta = getAuditActionMeta('SALE_POSTED');
    assert.equal(saleMeta.labelAr, 'إصدار فاتورة مبيعات صيدلانية');
    assert.equal(saleMeta.labelEn, 'Pharmacy Sale Posted');
    assert.equal(saleMeta.status, 'success');

    const failMeta = getAuditActionMeta('LOGIN_FAILED');
    assert.equal(failMeta.status, 'failed');

    const unknownFail = getAuditActionMeta('SYNC_REQUEST_FAILED');
    assert.equal(unknownFail.status, 'failed');
    assert.equal(unknownFail.labelEn, 'Sync Request Failed');
  });

  it('maps pharmaceutical module labels and status labels cleanly', () => {
    assert.equal(getAuditModuleLabel('product', true), 'الأدوية والمستحضرات');
    assert.equal(getAuditModuleLabel('inventory_batch', false), 'Inventory & Batches');
    assert.equal(getAuditModuleLabel('customer', true), 'المرضى والعملاء');
    assert.equal(getAuditModuleLabel('supplier', true), 'مورّدو الأدوية');
    assert.equal(getAuditStatusLabel('failed', true), 'فشل');
    assert.equal(getAuditStatusLabel('success', false), 'Success');
  });

  it('formats timestamps consistently', () => {
    assert.equal(formatAuditDateTime('2026-12-20T09:15:30.000Z'), '2026-12-20 09:15:30');
    assert.equal(formatAuditDateTime(''), '—');
  });

  it('redacts passwords, tokens, bearer headers, and license blobs', () => {
    const raw =
      'password=MySecret! token: tok_12345 api_key="k-999" Bearer eyJ.abc.def TOMLIC1.eyJpZCI6IjEifQ.sig99';
    const redacted = redactSensitiveAuditText(raw);
    assert.ok(!redacted.includes('MySecret!'));
    assert.ok(!redacted.includes('tok_12345'));
    assert.ok(!redacted.includes('k-999'));
    assert.ok(!redacted.includes('eyJ.abc.def'));
    assert.ok(!redacted.includes('TOMLIC1.eyJpZCI6IjEifQ.sig99'));
    assert.ok(redacted.includes('[REDACTED]'));
    assert.ok(redacted.includes('[REDACTED_LICENSE]'));
  });

  it('filters audit logs by search, user, action, module, and date range', () => {
    const byActor = filterAuditLogs(SAMPLE_LOGS, {
      search: '',
      actor: 'sara.admin',
      action: 'ALL',
      module: 'ALL',
      dateFrom: '',
      dateTo: '',
    });
    assert.equal(byActor.length, 2);

    const byDate = filterAuditLogs(SAMPLE_LOGS, {
      search: '',
      actor: 'ALL',
      action: 'ALL',
      module: 'ALL',
      dateFrom: '2026-12-21',
      dateTo: '2026-12-21',
    });
    assert.deepEqual(
      byDate.map((l) => l.id),
      ['aud-2'],
    );

    const byArabicSearch = filterAuditLogs(SAMPLE_LOGS, {
      search: 'فاتورة مبيعات',
      actor: 'ALL',
      action: 'ALL',
      module: 'ALL',
      dateFrom: '',
      dateTo: '',
    });
    assert.deepEqual(
      byArabicSearch.map((l) => l.id),
      ['aud-1'],
    );

    // Must not match redacted secret values during search
    const secretLeakAttempt = filterAuditLogs(SAMPLE_LOGS, {
      search: 'SuperSecret123!',
      actor: 'ALL',
      action: 'ALL',
      module: 'ALL',
      dateFrom: '',
      dateTo: '',
    });
    assert.equal(secretLeakAttempt.length, 0);
  });

  it('paginates safely with bounded page numbers', () => {
    const p1 = paginateAuditLogs(SAMPLE_LOGS, 1, 2);
    assert.equal(p1.totalPages, 2);
    assert.equal(p1.safePage, 1);
    assert.equal(p1.items.length, 2);

    const pOutOfRange = paginateAuditLogs(SAMPLE_LOGS, 99, 2);
    assert.equal(pOutOfRange.safePage, 2);
    assert.deepEqual(
      pOutOfRange.items.map((l) => l.id),
      ['aud-3'],
    );
  });
});

describe('Branding Neutrality Helper', () => {
  const legacyOrg: Organization = {
    id: 'org-legacy',
    nameAr: 'مجموعة صيدليات النيل للرعاية',
    nameEn: 'Nile Care Pharmacy Group',
    defaultCurrency: 'SDG',
    licenseTier: 'annual',
    maxBranches: 5,
    maxUsers: 25,
    createdAt: '2025-01-01T00:00:00.000Z',
  };

  it('displays neutral app name when org has legacy placeholder brand and no custom name is configured', () => {
    assert.equal(resolveBrandName(DEFAULT_BRANDING, legacyOrg, 'ar'), NEUTRAL_APP_NAME_AR);
    assert.equal(resolveBrandName(DEFAULT_BRANDING, legacyOrg, 'en'), NEUTRAL_APP_NAME_EN);
  });

  it('preserves real custom pharmacy names configured by the user', () => {
    const customBranding = {
      ...DEFAULT_BRANDING,
      customNameAr: 'صيدلية الشفاء التخصصية',
      customNameEn: 'Al-Shifa Specialty Pharmacy',
    };
    assert.equal(resolveBrandName(customBranding, legacyOrg, 'ar'), 'صيدلية الشفاء التخصصية');
    assert.equal(resolveBrandName(customBranding, legacyOrg, 'en'), 'Al-Shifa Specialty Pharmacy');

    const realOrg: Organization = {
      ...legacyOrg,
      nameAr: 'صيدليات الخرطوم الحديثة',
      nameEn: 'Modern Khartoum Pharmacies',
    };
    assert.equal(resolveBrandName(DEFAULT_BRANDING, realOrg, 'ar'), 'صيدليات الخرطوم الحديثة');
    assert.equal(resolveBrandName(DEFAULT_BRANDING, realOrg, 'en'), 'Modern Khartoum Pharmacies');
  });
});
