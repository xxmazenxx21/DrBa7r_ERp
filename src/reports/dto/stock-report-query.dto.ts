import { Type } from 'class-transformer';
import {
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';

/**
 * The stock reports (تقارير المخزن, Week 6 Task 5) read the CURRENT balance
 * (ProductInventory): no period. Every id: missing / deleted -> 404; the
 * branch through reportBranch(), a warehouse of another branch -> 403 field
 * warehouseId.
 */

/** GET /reports/reorder?branchId&warehouseId */
export class ReorderReportQueryDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  branchId?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  warehouseId?: string;
}

/** GET /reports/stock-value?branchId&warehouseId&categoryId */
export class StockValueQueryDto extends ReorderReportQueryDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  categoryId?: string;
}

/** GET /reports/expiry?days&branchId */
export class ExpiryReportQueryDto {
  // the rows that expire within this many days from today (1 - 365, default 30)
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(365)
  days?: number;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  branchId?: string;
}
