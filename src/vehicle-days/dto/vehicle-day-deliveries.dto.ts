import {
  IsArray,
  IsBoolean,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { IsOptionalNotNull, Trim } from '../../utils/validation/optional';

/** One delivery (توصيلة): a POSTED sales invoice the driver took to its customer. */
export class VehicleDayDeliveryDto {
  // فاتورة البيع: POSTED, the day's branch
  @IsString()
  @IsNotEmpty()
  salesInvoiceId: string;

  // اتسلّمت؟ (default true; false = it came back)
  @IsOptionalNotNull()
  @IsBoolean()
  delivered?: boolean;

  // ملاحظات. null clears.
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(250)
  notes?: string | null;
}

/** PUT /vehicle-days/:id/deliveries (DRAFT only): REPLACES the whole list ([] clears it). */
export class VehicleDayDeliveriesDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => VehicleDayDeliveryDto)
  deliveries: VehicleDayDeliveryDto[];
}
