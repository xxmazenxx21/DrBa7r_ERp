import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsNotEmpty,
  IsNumber,
  IsString,
  Max,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';
import { MaxDecimalPlaces } from '../../utils/validation/max-decimal-places';
import { IsOptionalNotNull } from '../../utils/validation/optional';

/**
 * PATCH /products/tax-percent (Week 9 Task 1, decision 12): ONE rate for a
 * list of products OR for a whole category. Exactly one of productIds /
 * categoryId (none or both -> 400 VALIDATION_FAILED, checked by the service).
 */
export class UpdateProductsTaxDto {
  // نسبة الضريبة % الجديدة: 0..100, 2 decimals
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(100)
  @MaxDecimalPlaces(2)
  taxPercent: number;

  // الأصناف: 1..500 ids, no repeats (active products)
  @IsOptionalNotNull()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @ArrayUnique()
  @IsString({ each: true })
  @IsNotEmpty({ each: true })
  productIds?: string[];

  // القسم: every active product of this category (not its sub-categories)
  @IsOptionalNotNull()
  @IsString()
  @IsNotEmpty()
  categoryId?: string;
}
