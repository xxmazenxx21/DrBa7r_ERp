import { Controller, Get, Query } from '@nestjs/common';
import { ReportsService } from './reports.service';
import { DailyReportQueryDto } from './dto/daily-report-query.dto';
import { Permissions } from '../decorators/permissions.decorator';
import { P } from '../utils/permissions/permissions';
import { CurrentUser } from '../decorators/current-user.decorator';
import type { AuthUser } from '../guards/auth.guard';

/**
 * التقارير (Week 6). Every route only reads; the branch-scoped ones go
 * through reportBranch() (rule 2).
 */
@Controller('reports')
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  // التقرير اليومي (Task 3)
  @Get('daily')
  @Permissions(P.REPORTS_DAILY)
  daily(@Query() query: DailyReportQueryDto, @CurrentUser() user: AuthUser) {
    return this.reportsService.daily(query, user);
  }
}
