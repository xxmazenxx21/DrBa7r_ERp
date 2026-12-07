import { Controller, Get, Post, Res } from '@nestjs/common';
import type { Response } from 'express';
import { BackupService } from './backup.service';
import { Public } from '../decorators/public.decorator';
import { Permissions } from '../decorators/permissions.decorator';
import { P } from '../utils/permissions/permissions';
import { ok } from '../utils/response/response';

/**
 * Week 6 Task 8: the health check, the system status and the backups.
 * Restoring a backup is NOT an endpoint: scripts/restore.sh (by hand).
 */
@Controller()
export class SystemController {
  constructor(private readonly backups: BackupService) {}

  /**
   * GET /health, without a token (the update script of Task 10, a monitor):
   * 200 { status: "ok", version, database: "ok" }, or 503 { status: "error",
   * version, database: "down" } when SELECT 1 fails. The ONLY answer that is
   * not { message, data } (owner decision, Task 8); nothing else in it.
   */
  @Get('health')
  @Public()
  async health(@Res({ passthrough: true }) res: Response) {
    const { ok: healthy, body } = await this.backups.health();
    if (!healthy) res.status(503);
    return body;
  }

  @Get('system/status')
  @Permissions(P.BACKUP_MANAGE)
  async status() {
    return ok(
      'System status returned successfully',
      await this.backups.status(),
    );
  }

  @Get('system/backups')
  @Permissions(P.BACKUP_MANAGE)
  async list() {
    return ok('Backups returned successfully', await this.backups.list());
  }

  /** "Backup now" (نسخة احتياطية دلوقتي): 201 { fileName, size, copyOk }. */
  @Post('system/backups')
  @Permissions(P.BACKUP_MANAGE)
  async backup() {
    return ok('Backup created successfully', await this.backups.backup());
  }
}
