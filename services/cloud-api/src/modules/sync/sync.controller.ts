import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { PullQueryDto, PushBatchDto, SyncService } from './sync.service';

@Controller('sync')
export class SyncController {
  constructor(private readonly syncService: SyncService) {}

  @Post('push')
  push(@Body() body: PushBatchDto) {
    return this.syncService.pushBatch(body);
  }

  @Get('pull')
  pull(@Query() query: PullQueryDto) {
    return this.syncService.pullDelta(query.organizationId, query.sinceSeq);
  }
}
