import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { AuditModule } from '../audit/audit.module';
import { AttendanceService } from './attendance.service';
import { AttendanceController } from './attendance.controller';

// الحضور (Week 11 Prompt 1)
@Module({
  imports: [AuditModule, PrismaModule],
  controllers: [AttendanceController],
  providers: [AttendanceService],
})
export class AttendanceModule {}
