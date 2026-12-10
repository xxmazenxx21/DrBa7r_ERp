import { PartialType, PickType } from '@nestjs/mapped-types';
import {
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';
import { MaxDecimalPlaces } from '../../utils/validation/max-decimal-places';
import { IsOptionalNotNull } from '../../utils/validation/optional';
import { CreateVehicleDayDto, MAX_KM } from './create-vehicle-day.dto';

/**
 * PATCH /vehicle-days/:id (DRAFT only). The vehicle and the date never change
 * (sending them -> 400): delete the day and open another one.
 * skipNullProperties: false -> null clears odometerStart / notes and is
 * rejected (400) for driverId.
 */
export class UpdateVehicleDayDto extends PartialType(
  PickType(CreateVehicleDayDto, [
    'driverId',
    'odometerStart',
    'notes',
  ] as const),
  { skipNullProperties: false },
) {
  // عداد آخر اليوم (كم), >= odometerStart. null clears.
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(MAX_KM)
  odometerEnd?: number | null;

  // اللي السواق سلّمه (>= 0). Required to close the day. null clears.
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @MaxDecimalPlaces(2)
  handedAmount?: number | null;

  // الخزنة اللي استلمت: a leaf cash account. null = the branch's cash box.
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  cashAccountId?: string | null;

  // عجز بضاعة على السواق (>= 0): 0 = the company takes the loss
  @IsOptionalNotNull()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @MaxDecimalPlaces(2)
  goodsShortageAmount?: number;
}
