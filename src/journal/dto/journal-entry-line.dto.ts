import {
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';
import { MaxDecimalPlaces } from '../../utils/validation/max-decimal-places';
import { IsOptionalNotNull, Trim } from '../../utils/validation/optional';

/**
 * One line (سطر) of a manual entry: an amount on ONE side. A line with no
 * amount (debit and credit both 0 / not sent) is dropped.
 */
export class JournalEntryLineDto {
  // الحساب: an active LEAF account, never 1104 المخزون
  @IsString()
  @IsNotEmpty()
  accountId: string;

  // مدين (>= 0, max 2 decimals)
  @IsOptionalNotNull()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @MaxDecimalPlaces(2)
  debit?: number;

  // دائن (>= 0, max 2 decimals). Exactly one of debit / credit > 0.
  @IsOptionalNotNull()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @MaxDecimalPlaces(2)
  credit?: number;

  // العميل: required on 1103 العملاء, not allowed elsewhere
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  customerId?: string | null;

  // المورد: required on 2101 الموردين, not allowed elsewhere
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  supplierId?: string | null;

  // الموظف: required on 1107 سلف وعهد الموظفين, not allowed elsewhere (Week 7)
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  employeeId?: string | null;

  // العربية: optional, on an EXPENSE (مصروفات) account only (Week 7)
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  vehicleId?: string | null;

  // بيان السطر
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(250)
  description?: string | null;
}
