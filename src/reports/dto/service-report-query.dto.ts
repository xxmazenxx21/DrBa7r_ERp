import { IsNotEmpty, IsOptional, IsString } from 'class-validator';
import { IsReportDate, ReportPeriodDto } from '../report-query';

/**
 * The service reports (الهالك والصيانة, Week 8 Task 4; reports.service).
 * branchId goes through reportBranch() (missing / deleted -> 404, another
 * branch of a scoped user -> 403). The other ids look at the past
 * (assertHistoryId, owner decision): a deleted row is accepted, 404 only for
 * an id that never existed.
 */

/** GET /reports/scrap-rate?dateFrom&dateTo&branchId&categoryId&productId&supplierId */
export class ScrapRateQueryDto {
  // both dates are REQUIRED here (a rate needs a period), so this class can't
  // extend ReportPeriodDto: its @IsOptional() would be inherited
  @IsReportDate('dateFrom')
  dateFrom!: string;

  @IsReportDate('dateTo')
  dateTo!: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  branchId?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  categoryId?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  productId?: string;

  // the responsible supplier of a scrap line: only the items he has scrap of
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  supplierId?: string;
}

/** GET /reports/maintenance?dateFrom&dateTo&branchId&technicianId */
export class MaintenanceReportQueryDto extends ReportPeriodDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  branchId?: string;

  // الفني (an employee)
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  technicianId?: string;
}
