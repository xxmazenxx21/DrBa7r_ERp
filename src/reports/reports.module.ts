import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { ReportsController } from './reports.controller';
import { ReportsService } from './reports.service';
import { AccountingReportsService } from './accounting-reports.service';
import { FleetReportsService } from './fleet-reports.service';
import { ServiceReportsService } from './service-reports.service';

/**
 * Week 6 reports (التقارير): ReportsController (/reports/...) +
 * ReportsService (documents / stock) + AccountingReportsService (the journal:
 * income statement, balance sheet, VAT) + FleetReportsService (the fleet,
 * Week 7 Task 4) + ServiceReportsService (the scrap rate and the maintenance,
 * Week 8 Task 4), with the shared rules of every report in report-query.ts.
 *
 * Rule 1 of Week 6: a report only READS (no create / update / delete, no
 * AuditService.log, no table of its own).
 */
@Module({
  imports: [PrismaModule],
  controllers: [ReportsController],
  providers: [
    ReportsService,
    AccountingReportsService,
    FleetReportsService,
    ServiceReportsService,
  ],
  exports: [ReportsService], // the Dashboard (Task 7) reuses its sales / reorder code
})
export class ReportsModule {}
