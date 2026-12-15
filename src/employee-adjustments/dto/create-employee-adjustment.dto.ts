import {
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  Max,
  MaxLength,
} from 'class-validator';
import { Type } from 'class-transformer';
import { MaxDecimalPlaces } from '../../utils/validation/max-decimal-places';
import { Trim } from '../../utils/validation/optional';
import { IsMonth } from '../../utils/document/month';
import { AdjustmentType } from '../../../generated/prisma/enums.js';

/**
 * POST /employee-adjustments (مكافأة / جزاء, Week 11 decision 5): on one
 * employee and one month, a fixed `amount` OR a number of `days`.
 */
export class CreateEmployeeAdjustmentDto {
  // الموظف (active, in the user's scope)
  @IsString()
  @IsNotEmpty()
  employeeId: string;

  // الشهر "2026-11"
  @IsMonth()
  month: string;

  // BONUS مكافأة | PENALTY جزاء
  @IsEnum(AdjustmentType)
  type: AdjustmentType;

  // المبلغ (> 0, max 2 decimals). Exactly ONE of amount / days.
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @IsPositive()
  @MaxDecimalPlaces(2)
  amount?: number | null;

  // عدد الأيام (> 0, max 2 decimals, e.g. 0.5): x his day rate in the payroll
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @IsPositive()
  @Max(999.99) // Decimal(5,2)
  @MaxDecimalPlaces(2)
  days?: number | null;

  // السبب (required)
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(250)
  reason: string;
}
