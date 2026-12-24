import { Module } from '@nestjs/common';
import { HealthController } from './modules/health/health.controller';
import { LicensingController } from './modules/licensing/licensing.controller';
import { LicensingService } from './modules/licensing/licensing.service';
import { SyncController } from './modules/sync/sync.controller';
import { SyncService } from './modules/sync/sync.service';

@Module({
  controllers: [HealthController, SyncController, LicensingController],
  providers: [SyncService, LicensingService],
})
export class AppModule {}
