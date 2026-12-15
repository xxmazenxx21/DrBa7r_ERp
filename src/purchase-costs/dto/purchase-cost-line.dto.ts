import {
  IsEnum,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  MaxLength,
} from 'class-validator';
import { Type } from 'class-transformer';
import { PurchaseCostType } from '../../../generated/prisma/enums.js';
import { MaxDecimalPlaces } from '../../utils/validation/max-decimal-places';
import { Trim } from '../../utils/validation/optional';

/** One line (بند) of a purchase cost: what was paid for (decision 2). */
export class PurchaseCostLineDto {
  // البند: SHIPPING شحن, CUSTOMS جمارك, CLEARANCE تخليص, INSURANCE تأمين,
  // LOADING تحميل وتفريغ, OTHER أخرى
  @IsEnum(PurchaseCostType)
  type: PurchaseCostType;

  // المبلغ (> 0, max 2 decimals, the base currency, no VAT: decision 12)
  @Type(() => Number)
  @IsNumber()
  @IsPositive()
  @MaxDecimalPlaces(2)
  amount: number;

  // ملاحظات البند. null = none.
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(250)
  notes?: string | null;
}
