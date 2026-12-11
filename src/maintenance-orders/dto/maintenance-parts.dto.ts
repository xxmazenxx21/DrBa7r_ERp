import {
  IsArray,
  IsNotEmpty,
  IsNumber,
  IsPositive,
  IsString,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { MaxDecimalPlaces } from '../../utils/validation/max-decimal-places';

/** One spare part (قطعة غيار). No cost: the server sets it at the delivery. */
export class MaintenancePartDto {
  // الصنف (a STOCK product)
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

  // من مخزن: of the order's branch, not the damaged one
  @IsString()
  @IsNotEmpty()
  warehouseId: string;
}

/** PUT /maintenance-orders/:id/parts: REPLACES all the parts ([] = none). */
export class MaintenancePartsDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => MaintenancePartDto)
  lines: MaintenancePartDto[];
}
