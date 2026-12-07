import { IsNotEmpty, IsOptional, IsString } from 'class-validator';
import { IsReportDate } from '../../reports/report-query';

/** GET /dashboard?date&branchId (Week 6 Task 7) */
export class DashboardQueryDto {
  // the day shown (today, the month up to it, the 30 days up to it, the
  // balances up to it); none = today in Cairo (cairoDate())
  @IsOptional()
  @IsReportDate('date')
  date?: string;

  // through reportBranch(): a scoped user gets his own branch, another one
  // -> 403 field branchId; missing / deleted -> 404
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  branchId?: string;
}
