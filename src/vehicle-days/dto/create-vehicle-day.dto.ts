import {
  IsDateString,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';
import { IsOptionalNotNull, Trim } from '../../utils/validation/optional';

/** The highest odometer reading accepted (km): a typing guard, the column is an Int. */
export const MAX_KM = 9_999_999;

/**
 * POST /vehicle-days (فتح يومية عربية, Week 7 Task 3): a new DRAFT (= open)
 * day. The server gives the code (VD-2026-000001), the branch (= the
 * vehicle's) and the status: any of them in the body -> 400. What the driver
 * hands in comes later (PATCH), then POST /:id/post closes the day.
 */
export class CreateVehicleDayDto {
  // العربية: an ACTIVE vehicle in the user's branch scope
  @IsString()
  @IsNotEmpty()
  vehicleId: string;

  // تاريخ اليومية "2026-12-07"
  @IsDateString()
  dayDate: string;

  // السواق: an employee of the vehicle's branch. Not sent = the vehicle's driver.
  @IsOptionalNotNull()
  @IsString()
  @IsNotEmpty()
  driverId?: string;

  // عداد أول اليوم (كم)
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(MAX_KM)
  odometerStart?: number | null;

  // ملاحظات. null clears.
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(500)
  notes?: string | null;
}
