import { Controller, Get } from '@nestjs/common';

@Controller('health')
export class HealthController {
  @Get()
  check() {
    return {
      status: 'ok',
      service: 'pharmacy-chain-erp-cloud-api',
      version: '1.0.1',
      timestamp: new Date().toISOString(),
    };
  }
}
