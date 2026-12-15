import { IsNumber, Min } from 'class-validator';
import { Type } from 'class-transformer';
import { MaxDecimalPlaces } from '../../utils/validation/max-decimal-places';
import { IsOptionalNotNull } from '../../utils/validation/optional';

/**
 * PATCH /employees/:id/salary (بيانات المرتب, Week 11 decision 1). Send only
 * what changes; base currency, >= 0, max 2 decimals; null -> 400 (0 = none).
 */
export class UpdateSalaryDto {
  // المرتب الأساسي الشهري. 0 = not in the payroll
  @IsOptionalNotNull()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @MaxDecimalPlaces(2)
  basicSalary?: number;

  // البدل الثابت الشهري
  @IsOptionalNotNull()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @MaxDecimalPlaces(2)
  allowance?: number;

  // حصة الموظف الشهرية في التأمينات (a fixed amount)
  @IsOptionalNotNull()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @MaxDecimalPlaces(2)
  insuranceDeduction?: number;
}
