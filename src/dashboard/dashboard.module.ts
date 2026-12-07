import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { ReportsModule } from '../reports/reports.module';
import { DashboardController } from './dashboard.controller';
import { DashboardService } from './dashboard.service';

/**
 * The Dashboard (Week 6 Task 7): GET /dashboard. Reuses ReportsService (the
 * sales and reorder computations of Tasks 4 and 5). Reads only (rule 1).
 */
@Module({
  imports: [PrismaModule, ReportsModule],
  controllers: [DashboardController],
  providers: [DashboardService],
})
export class DashboardModule {}
