import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { AuditModule } from '../audit/audit.module';
import { EmployeeAdjustmentsService } from './employee-adjustments.service';
import { EmployeeAdjustmentsController } from './employee-adjustments.controller';

// المكافآت والجزاءات (Week 11 Prompt 1)
@Module({
  imports: [AuditModule, PrismaModule],
  controllers: [EmployeeAdjustmentsController],
  providers: [EmployeeAdjustmentsService],
})
export class EmployeeAdjustmentsModule {}
