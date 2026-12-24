import { Body, Controller, Post } from '@nestjs/common';
import { LicensePayload, LicensingService } from './licensing.service';

@Controller('licensing')
export class LicensingController {
  constructor(private readonly licensingService: LicensingService) {}

  @Post('verify')
  verify(@Body() body: { payload: LicensePayload; signature: string; publicKeyPem: string }) {
    const valid = this.licensingService.verifyLicense(
      body.payload,
      body.signature,
      body.publicKeyPem,
    );
    return { valid, checkedAt: new Date().toISOString() };
  }
}
