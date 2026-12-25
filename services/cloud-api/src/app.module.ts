import { Module } from '@nestjs/common';
import { HealthController } from './modules/health/health.controller';
import { LicensingController } from './modules/licensing/licensing.controller';
import { LicensingService } from './modules/licensing/licensing.service';
import { SyncController } from './modules/sync/sync.controller';
import { SyncService } from './modules/sync/sync.service';
import { UpdatesController } from './modules/updates/updates.controller';
import { UpdatesService } from './modules/updates/updates.service';

@Module({
  controllers: [HealthController, SyncController, LicensingController, UpdatesController],
  providers: [SyncService, LicensingService, UpdatesService],
})
export class AppModule {}
