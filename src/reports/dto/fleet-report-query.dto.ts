import { Type } from 'class-transformer';
import {
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';
import { IsReportDate, ReportPeriodDto } from '../report-query';

/**
 * The fleet reports (تقارير الأسطول, Week 7 Task 4; reports.fleet).
 * branchId goes through reportBranch() (missing / deleted -> 404, another
 * branch of a scoped user -> 403).
 */

/** GET /reports/fleet-costs?dateFrom&dateTo&branchId&vehicleId */
export class FleetCostsQueryDto extends ReportPeriodDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  branchId?: string;

  // looks at the past (assertHistoryId): a deleted vehicle is accepted,
  // 404 only for an id that never existed
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  vehicleId?: string;
}

/** GET /reports/fleet-alerts?days=30&km=500&branchId */
export class FleetAlertsQueryDto {
  // what expires within this many days from today (default 30)
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(3650)
  days?: number;

  // what is due within this many km (default 500)
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1000000)
  km?: number;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  branchId?: string;
}

/** GET /reports/fleet-drivers?asOf&branchId */
export class FleetDriversQueryDto {
  // every line up to this date (inclusive); none = today in Cairo
  @IsOptional()
  @IsReportDate('asOf')
  asOf?: string;

  // the EMPLOYEE's branch
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  branchId?: string;
}
