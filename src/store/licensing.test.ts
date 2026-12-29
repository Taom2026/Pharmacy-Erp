import test from 'node:test';
import assert from 'node:assert/strict';
import {
  containsForbiddenLicenseFields,
  formatCooldownLabel,
  formatRemainingCooldown,
  getLicenseStatusBadgeMeta,
  MAX_LICENSE_BYTES,
  MAX_REVOCATION_BYTES,
  serializeDeviceRequestForExport,
  validateInstallPasswordInput,
  validateLicenseTokenFormat,
  validateRevocationTokenFormat,
} from './licensingHelper';
import { loadErpState } from './erpStore';
import { DeviceRequestDto, LicenseStatusKind } from '../types/licensing';

test('validateLicenseTokenFormat accepts well-formed TOMLIC1 envelopes and trims whitespace', () => {
  const valid = '  TOMLIC1.eyJzdGF0dXMiOiJvayJ9.c2lnbmF0dXJlLWRhdGE  ';
  const res = validateLicenseTokenFormat(valid);
  assert.equal(res.ok, true);
  assert.equal(res.cleaned, 'TOMLIC1.eyJzdGF0dXMiOiJvayJ9.c2lnbmF0dXJlLWRhdGE');
});

test('validateLicenseTokenFormat rejects empty, malformed, wrong-prefix, and oversized tokens', () => {
  assert.equal(validateLicenseTokenFormat('').ok, false);
  assert.equal(validateLicenseTokenFormat('TOMREV1.abc.def').ok, false);
  assert.equal(validateLicenseTokenFormat('TOMLIC1.only_two').ok, false);
  assert.equal(validateLicenseTokenFormat('TOMLIC1.bad+chars.sig=').ok, false);
  assert.equal(validateLicenseTokenFormat(`TOMLIC1.${'a'.repeat(MAX_LICENSE_BYTES)}.sig`).ok, false);
});

test('validateRevocationTokenFormat accepts TOMREV1 envelopes and enforces size limits', () => {
  assert.equal(validateRevocationTokenFormat('TOMREV1.payload_1.sig_2').ok, true);
  assert.equal(validateRevocationTokenFormat('TOMLIC1.payload_1.sig_2').ok, false);
  assert.equal(validateRevocationTokenFormat(`TOMREV1.${'a'.repeat(MAX_REVOCATION_BYTES)}.sig`).ok, false);
});

test('serializeDeviceRequestForExport outputs public-only enrollment JSON', () => {
  const req: DeviceRequestDto = {
    schemaVersion: 1,
    product: 'sd.pharmacychain.erp',
    deviceId: 'a'.repeat(64),
    deviceRequestCode: 'TOM-DEV-AAAA-BBBB-CCCC-DDDD',
    devicePublicKeySpkiB64: 'BFakePublicKeyBytes',
    deviceKeyFingerprint: 'AAAABBBBCCCCDDDD',
    createdAt: '2026-12-28T00:00:00Z',
  };
  const serialized = serializeDeviceRequestForExport(req);
  const parsed = JSON.parse(serialized) as Record<string, unknown>;
  assert.equal(parsed.deviceRequestCode, req.deviceRequestCode);
  assert.equal(containsForbiddenLicenseFields(parsed), false);
  assert.equal('hostname' in parsed, false);
  assert.equal('windowsUsername' in parsed, false);
  assert.equal('macAddress' in parsed, false);
});

test('formatRemainingCooldown and formatCooldownLabel compute bilingual lockouts accurately', () => {
  const nowMs = 1_700_000_000_000;
  const nowSecs = Math.floor(nowMs / 1000);
  assert.equal(formatRemainingCooldown(null, nowMs), 0);
  assert.equal(formatRemainingCooldown(nowSecs - 5, nowMs), 0);
  assert.equal(formatRemainingCooldown(nowSecs + 95, nowMs), 95);
  assert.equal(formatCooldownLabel(45, false), '45s');
  assert.equal(formatCooldownLabel(45, true), '45 ثانية');
  assert.equal(formatCooldownLabel(95, false), '1m 35s');
  assert.equal(formatCooldownLabel(95, true), '1 د 35 ث');
});

test('getLicenseStatusBadgeMeta returns non-empty labels for every status kind', () => {
  const kinds: LicenseStatusKind[] = [
    'active',
    'activation_required',
    'invalid_signature',
    'wrong_device',
    'expired',
    'revoked',
    'rate_limited',
    'keystore_unavailable',
    'vendor_key_unconfigured',
  ];
  for (const kind of kinds) {
    const ar = getLicenseStatusBadgeMeta(kind, true);
    const en = getLicenseStatusBadgeMeta(kind, false);
    assert.ok(ar.label.length > 0);
    assert.ok(en.label.length > 0);
    assert.ok(ar.toneClass.includes('border-'));
  }
});

test('ERP state contains zero device-bound license artifacts', () => {
  const state = loadErpState() as unknown as Record<string, unknown>;
  assert.equal(containsForbiddenLicenseFields(state), false);
  assert.equal(containsForbiddenLicenseFields({ ...state, deviceLicense: 'TOMLIC1.x.y' }), true);
  assert.equal(containsForbiddenLicenseFields({ ...state, cngPrivateKey: 'secret' }), true);
});

test('validateInstallPasswordInput trims valid input and rejects empty or oversized values', () => {
  assert.equal(validateInstallPasswordInput('').ok, false);
  assert.equal(validateInstallPasswordInput('   ').ok, false);
  assert.equal(validateInstallPasswordInput('a'.repeat(257)).ok, false);
  const ok = validateInstallPasswordInput('  SampleTestPw  ');
  assert.equal(ok.ok, true);
  assert.equal(ok.cleaned, 'SampleTestPw');
});

