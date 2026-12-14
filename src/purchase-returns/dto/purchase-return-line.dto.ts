import {
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';
import { MaxDecimalPlaces } from '../../utils/validation/max-decimal-places';
import { IsOptionalNotNull, Trim } from '../../utils/validation/optional';

/**
 * One line (بند) of a purchase return.
 * - Linked return (purchaseInvoiceId sent): send purchaseInvoiceLineId +
 *   quantity. productId / itemUnitId / unitCost come from the invoice line
 *   (anything sent for them is ignored).
 * - Not linked: send productId, itemUnitId, quantity and unitCost.
 */
export class PurchaseReturnLineDto {
  // بند الفاتورة الأصلي (linked returns only)
  @IsOptionalNotNull()
  @IsString()
  @IsNotEmpty()
  purchaseInvoiceLineId?: string;

  // الصنف (not linked)
  @IsOptionalNotNull()
  @IsString()
  @IsNotEmpty()
  productId?: string;

  // الوحدة (not linked): the primary unit or one of the product's units
  @IsOptionalNotNull()
  @IsString()
  @IsNotEmpty()
  itemUnitId?: string;

  // الكمية in the line's unit (> 0, max 4 decimals)
  @Type(() => Number)
  @IsNumber()
  @IsPositive()
  @MaxDecimalPlaces(4)
  quantity: number;

  // سعر الوحدة (not linked), >= 0
  @IsOptionalNotNull()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @MaxDecimalPlaces(4)
  unitCost?: number;

  // نسبة الضريبة % of THIS line (0-100, 2 decimals), Week 9. Not sent (or
  // null) -> the header taxPercent sent in the same request (old screens),
  // else the product's taxPercent. Saved on the line (a snapshot).
  // Not linked only: a linked line takes its invoice line's rate (a value
  // sent there is ignored, like productId / itemUnitId / unitCost).
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(100)
  @MaxDecimalPlaces(2)
  taxPercent?: number | null;

  // ملاحظات
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(250)
  notes?: string | null;
}
