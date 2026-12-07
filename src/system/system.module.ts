import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { PrismaModule } from '../prisma/prisma.module';
import { SystemController } from './system.controller';
import { BackupService } from './backup.service';

/** Week 6 Task 8: backups (pg_dump), GET /health, GET /system/status. */
@Module({
  imports: [PrismaModule, ScheduleModule.forRoot()],
  controllers: [SystemController],
  providers: [BackupService],
})
export class SystemModule {}
