import {
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  MaxLength,
} from 'class-validator';
import { Type } from 'class-transformer';
import { MaxDecimalPlaces } from '../../utils/validation/max-decimal-places';
import { Trim } from '../../utils/validation/optional';
import { ScrapReason } from '../../../generated/prisma/enums.js';

/**
 * One line (بند) of a scrap note: which product, how many, why. No cost: the
 * warehouse's average, set by the server on post (unitCost / totalCost in the
 * request -> 400).
 */
export class ScrapNoteLineDto {
  // الصنف (a STOCK product; SERVICE -> 400; once per note)
  @IsString()
  @IsNotEmpty()
  productId: string;

  // الوحدة: the primary unit or one of the product's units
  @IsString()
  @IsNotEmpty()
  itemUnitId: string;

  // الكمية in itemUnitId (> 0, max 4 decimals)
  @Type(() => Number)
  @IsNumber()
  @IsPositive()
  @MaxDecimalPlaces(4)
  quantity: number;

  // السبب: BROKEN كسر / EXPIRED صلاحية / DEFECT عيب صناعة / LOST فقد / OTHER أخرى
  @IsEnum(ScrapReason)
  reason: ScrapReason;

  // المورد المسؤول (for the reports only, no money). null = none.
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  supplierId?: string | null;

  // ملاحظات
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(250)
  notes?: string | null;
}
