import { createHash, createPrivateKey, createPublicKey, sign, verify } from 'crypto';
import { Injectable } from '@nestjs/common';

export interface LicensePayload {
  organizationId: string;
  tier: 'monthly' | 'annual' | 'lifetime';
  maxBranches: number;
  maxUsers: number;
  issuedAt: string;
  expiresAt: string | null;
}

@Injectable()
export class LicensingService {
  // Production loads PEM keys strictly from server-side environment / KMS.
  signLicense(payload: LicensePayload): { payload: LicensePayload; signature: string; digest: string } {
    const canonical = JSON.stringify(payload);
    const digest = createHash('sha256').update(canonical).digest('hex');
    const pem = process.env.LICENSE_SIGNING_PRIVATE_KEY_PEM;
    if (!pem) {
      throw new Error('LICENSE_SIGNING_PRIVATE_KEY_PEM is not configured on the server');
    }
    const key = createPrivateKey(pem);
    const signature = sign(null, Buffer.from(canonical), key).toString('base64');
    return { payload, signature, digest };
  }

  verifyLicense(payload: LicensePayload, signatureBase64: string, publicKeyPem: string): boolean {
    try {
      if (!signatureBase64 || !publicKeyPem) return false;
      const key = createPublicKey(publicKeyPem);
      return verify(null, Buffer.from(JSON.stringify(payload)), key, Buffer.from(signatureBase64, 'base64'));
    } catch {
      return false;
    }
  }
}
