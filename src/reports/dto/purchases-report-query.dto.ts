import { IsIn, IsNotEmpty, IsOptional, IsString } from 'class-validator';
import { ReportPeriodDto } from '../report-query';
import { PURCHASES_GROUP_BY } from '../trade-grouping';
import type { TradeGroupBy } from '../trade-grouping';

/**
 * GET /reports/purchases (تقرير المشتريات, Week 6 Task 4): ?groupBy
 * (required) + the period + optional filters. branchId: missing / deleted ->
 * 404 (reportBranch()). supplierId / productId / categoryId look at the past
 * (assertHistoryId): a soft-deleted id is accepted (its history), 404 only
 * for an id that never existed.
 */
export class PurchasesReportQueryDto extends ReportPeriodDto {
  // تجميع حسب: product | category | supplier | branch | day | month
  @IsIn(PURCHASES_GROUP_BY)
  groupBy: TradeGroupBy;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  branchId?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  supplierId?: string;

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
}
