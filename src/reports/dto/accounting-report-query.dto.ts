import {
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
} from 'class-validator';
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

export const AGING_TYPES = ['customers', 'suppliers'] as const;
export type AgingType = (typeof AGING_TYPES)[number];

/** GET /reports/aging?type&asOf&customerId&supplierId (Task 7) */
export class AgingReportQueryDto {
  // required: customers (أعمار ديون العملاء) | suppliers (الموردين)
  @IsIn(AGING_TYPES)
  type!: AgingType;

  // the lines up to this date and the ages counted from it; none = today
  @IsOptional()
  @IsReportDate('asOf')
  asOf?: string;

  // one customer / supplier only (a deleted one is accepted: its history;
  // an id that never existed -> 404). Each filters the lines of the control
  // account, so the other type's id gives rows [].
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  customerId?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  supplierId?: string;
}
