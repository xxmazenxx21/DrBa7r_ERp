import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';

/**
 * Week 6 reports (التقارير). Task 1: the module only (registered in AppModule),
 * with the shared rules of every report in report-query.ts. The controllers and
 * the ReportsService come with Tasks 3 - 7.
 *
 * Rule 1 of Week 6: a report only READS (no create / update / delete, no
 * AuditService.log, no table of its own).
 */
@Module({
  imports: [PrismaModule],
})
export class ReportsModule {}
