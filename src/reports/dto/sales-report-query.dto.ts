import { IsIn, IsNotEmpty, IsOptional, IsString } from 'class-validator';
import { ReportPeriodDto } from '../report-query';
import { SALES_GROUP_BY } from '../trade-grouping';
import type { TradeGroupBy } from '../trade-grouping';

/**
 * GET /reports/sales (تقرير المبيعات والأرباح, Week 6 Task 4):
 * ?groupBy (required) + the period + optional filters. branchId: missing /
 * deleted -> 404 (reportBranch()). customerId / productId / categoryId /
 * userId look at the past (assertHistoryId): a soft-deleted id is accepted
 * (its history), 404 only for an id that never existed.
 */
export class SalesReportQueryDto extends ReportPeriodDto {
  // تجميع حسب: product | category | customer | user | branch | day | month
  @IsIn(SALES_GROUP_BY)
  groupBy: TradeGroupBy;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  branchId?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  customerId?: string;

  // filters the LINES (the totals are then this product's)
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  productId?: string;

  // filters the LINES (the products of this category)
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  categoryId?: string;

  // the user who created the document (a return: who created the return)
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  userId?: string;
}
