import { Controller, Get } from '@nestjs/common';

@Controller('health')
export class HealthController {
  @Get()
  check() {
    return {
      status: 'ok',
      service: 'pharmacy-chain-erp-cloud-api',
      version: '0.4.2',
      timestamp: new Date().toISOString(),
    };
  }
}
