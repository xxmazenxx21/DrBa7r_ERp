import { IsNotEmpty, IsOptional, IsString } from 'class-validator';
import { ReportPeriodDto } from '../../reports/report-query';

/**
 * GET /purchase-costs/summary (Week 10 Task 4): the period on costDate +
 * optional filters, like the Week 6 reports. branchId: missing / deleted ->
 * 404, another branch of a scoped user -> 403 (reportBranch()).
 */
export class PurchaseCostSummaryQueryDto extends ReportPeriodDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  branchId?: string;

  // The supplier of the GOODS (the purchase invoice's), owner decision: NOT
  // the payee, which is what ?supplierId of GET /purchase-costs means. Looks
  // at the past (assertHistoryId): a deleted supplier is accepted.
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  supplierId?: string;
}
