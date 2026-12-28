export type LicenseStatusKind =
  | 'active'
  | 'activation_required'
  | 'invalid_signature'
  | 'wrong_device'
  | 'expired'
  | 'revoked'
  | 'rate_limited'
  | 'keystore_unavailable'
  | 'vendor_key_unconfigured';

export interface LicenseStatusDto {
  valid: boolean;
  status: LicenseStatusKind;
  messageAr: string;
  messageEn: string;
  deviceRequestCode: string | null;
  deviceKeyFingerprint: string | null;
  licenseId: string | null;
  customerName: string | null;
  edition: string | null;
  issuedAt: string | null;
  expiresAt: string | null;
  offlineMode: boolean;
  revocationSequence: number;
  lastRevocationCheckAt: string | null;
  remainingAttempts: number;
  lockedUntilEpochSecs: number | null;
  requiresActivationPassword: boolean;
  platformSupported: boolean;
}

export interface DeviceRequestDto {
  schemaVersion: number;
  product: string;
  deviceId: string;
  deviceRequestCode: string;
  devicePublicKeySpkiB64: string;
  deviceKeyFingerprint: string;
  createdAt: string;
}

export interface RevocationImportResultDto {
  ok: boolean;
  sequence: number;
  revokedCount: number;
  currentDeviceRevoked: boolean;
  messageAr: string;
  messageEn: string;
}

export interface OnlineRevocationCheckResultDto {
  checked: boolean;
  offline: boolean;
  revoked: boolean;
  messageAr: string;
  messageEn: string;
}
