import { IsNotEmpty, IsOptional, IsString } from 'class-validator';
import { IsReportDate } from '../report-query';

/**
 * GET /reports/daily?date&branchId (التقرير اليومي, Week 6 Task 3).
 * ONE day, so no period (it doesn't extend ReportPeriodDto).
 */
export class DailyReportQueryDto {
  // the day (YYYY-MM-DD); none = today in Cairo (the clock)
  @IsOptional()
  @IsReportDate('date')
  date?: string;

  // the branch (through reportBranch); none = all branches / the user's own
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  branchId?: string;
}
