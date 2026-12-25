import { Controller, Get, HttpCode, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { UpdatesService } from './updates.service';

@Controller('updates')
export class UpdatesController {
  constructor(private readonly updatesService: UpdatesService) {}

  @Get('windows/latest.json')
  @HttpCode(200)
  getWindowsManifest(
    @Query('channel') channel: string | undefined,
    @Query('currentVersion') currentVersion: string | undefined,
    @Res() res: Response,
  ) {
    const resolvedChannel = channel === 'beta' ? 'beta' : 'stable';
    const manifest = this.updatesService.getManifest(resolvedChannel, currentVersion);
    if (!manifest) {
      return res.status(204).send();
    }
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json(manifest);
  }

  @Get('windows/download')
  downloadWindowsInstaller(
    @Query('channel') channel: string | undefined,
    @Query('format') format: string | undefined,
    @Res() res: Response,
  ) {
    const resolvedChannel = channel === 'beta' ? 'beta' : 'stable';
    const resolvedFormat = format === 'msi' ? 'msi' : 'exe';
    const target = this.updatesService.getDirectDownloadUrl(resolvedChannel, resolvedFormat);
    if (!target) {
      return res.status(404).json({
        error: 'No installer configured for this channel and format.',
      });
    }
    res.setHeader('Cache-Control', 'no-store');
    return res.redirect(302, target.url);
  }

  @Get('status')
  getStatus(
    @Query('channel') channel: string | undefined,
    @Query('currentVersion') currentVersion: string | undefined,
  ) {
    const resolvedChannel = channel === 'beta' ? 'beta' : 'stable';
    return this.updatesService.getStatus(resolvedChannel, currentVersion);
  }
}
