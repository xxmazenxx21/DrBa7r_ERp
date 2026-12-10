import {
  IsDateString,
  IsEnum,
  IsInt,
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
import { VehicleExpenseType } from '../../../generated/prisma/enums.js';
import { MaxDecimalPlaces } from '../../utils/validation/max-decimal-places';
import { Trim } from '../../utils/validation/optional';

/** The highest odometer reading accepted (km): a typing guard, the column is an Int. */
const MAX_KM = 9_999_999;

/**
 * POST /vehicle-expenses (مصروف عربية, Week 7 Task 2): a new DRAFT. The server
 * gives the code (VX-2026-000001), the branch (= the vehicle's), the status
 * and, on post, the journal entry: any of them in the body -> 400.
 */
export class CreateVehicleExpenseDto {
  // العربية: an active (not deleted) vehicle, any status, in the user's scope
  @IsString()
  @IsNotEmpty()
  vehicleId: string;

  // تاريخ المصروف "2026-12-07"
  @IsDateString()
  expenseDate: string;

  // النوع: decides the expense account (FUEL 5202, MAINTENANCE 5203,
  // LICENSE_INSURANCE 5204, TOLLS / FINES / OTHER 5205)
  @IsEnum(VehicleExpenseType)
  type: VehicleExpenseType;

  // المبلغ (> 0, max 2 decimals, the base currency, no VAT)
  @Type(() => Number)
  @IsNumber()
  @IsPositive()
  @MaxDecimalPlaces(2)
  amount: number;

  // السواق: an employee. Not sent = the vehicle's driver; null = none.
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  driverId?: string | null;

  // اللترات: required on FUEL (> 0), not allowed on any other type
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @IsPositive()
  @MaxDecimalPlaces(2)
  liters?: number | null;

  // قراية العداد (كم): required on FUEL, optional on the others
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(MAX_KM)
  odometer?: number | null;

  // الصيانة الجاية عند كام كم: MAINTENANCE only, > odometer (then required)
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(MAX_KM)
  nextServiceKm?: number | null;

  // أو في تاريخ كام: MAINTENANCE only, >= expenseDate
  @IsOptional()
  @IsDateString()
  nextServiceDate?: string | null;

  // اتدفع من: a leaf cash account (the van's custody too). Exactly ONE of
  // cashAccountId / supplierId.
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  cashAccountId?: string | null;

  // آجل على مورد (ورشة): an active supplier
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  supplierId?: string | null;

  // رقم الإيصال. null clears.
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
}
