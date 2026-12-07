import { IsBoolean, IsNotEmpty, IsOptional, IsString } from 'class-validator';
import { ToBoolean } from '../../utils/validation/boolean';
import { IsReportDate, ReportPeriodDto } from '../report-query';

/**
 * The accounting reports of Week 6 Task 6 (reports.accounts, NOT
 * branch-scoped, like the trial balance). Every number from the journal
 * (accountTotals / countedLine).
 */

/** GET /reports/income-statement?dateFrom&dateTo&branchId&includeZero */
export class IncomeStatementQueryDto extends ReportPeriodDto {
  // only the journal lines of this branch (a filter, not a scope): missing /
  // deleted -> 404
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  branchId?: string;

  // true -> also the accounts with no line in the period (amount 0.00)
  @IsOptional()
  @ToBoolean()
  @IsBoolean()
  includeZero?: boolean;
}

/** GET /reports/balance-sheet?asOf&includeZero */
export class BalanceSheetQueryDto {
  // every line up to this date (inclusive); none = today in Cairo
  @IsOptional()
  @IsReportDate('asOf')
  asOf?: string;

  @IsOptional()
  @ToBoolean()
  @IsBoolean()
  includeZero?: boolean;
}

/** GET /reports/vat?dateFrom&dateTo */
export class VatReportQueryDto extends ReportPeriodDto {}
