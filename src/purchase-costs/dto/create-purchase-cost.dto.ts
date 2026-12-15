import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { CostAllocationMethod } from '../../../generated/prisma/enums.js';
import { IsOptionalNotNull, Trim } from '../../utils/validation/optional';
import { PurchaseCostLineDto } from './purchase-cost-line.dto';

/**
 * POST /purchase-costs (مصاريف شراء, Week 10 Task 2): a new DRAFT on ONE
 * POSTED purchase invoice. The server gives the code (LC-2026-000001), the
 * branch and the warehouse (= the invoice's), the status, the total (= the
 * sum of the lines) and the allocation over the invoice's stock lines: any of
 * them in the body -> 400.
 */
export class CreatePurchaseCostDto {
  // التاريخ "2026-12-07": not before the invoice's date
  @IsDateString()
  costDate: string;

  // فاتورة الشراء: an active POSTED purchase invoice with a stock line, of
  // the user's branch scope
  @IsString()
  @IsNotEmpty()
  purchaseInvoiceId: string;

  // طريقة التوزيع: VALUE (default, stockUnitCost x baseQuantity) or
  // QUANTITY (the pieces)
  @IsOptionalNotNull()
  @IsEnum(CostAllocationMethod)
  allocationMethod?: CostAllocationMethod;

  // اتدفع من: a leaf cash account (cash box / bank). Exactly ONE of
  // cashAccountId / supplierId.
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  cashAccountId?: string | null;

  // آجل على مورد (شركة الشحن، المخلّص، أو مورد البضاعة): an active supplier
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  supplierId?: string | null;

  // المرجع (رقم البوليصة / الإيصال). null clears.
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(100)
  reference?: string | null;

  // ملاحظات. null clears.
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(500)
  notes?: string | null;

  // البنود: 1 to 20
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => PurchaseCostLineDto)
  lines: PurchaseCostLineDto[];
}
