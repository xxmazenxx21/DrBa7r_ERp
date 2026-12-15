import {
  IsDateString,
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
import { IsMonth } from '../../utils/document/month';

/**
 * An employee advance (سلفة موظف, POST /employee-advances, Week 11). The
 * server gives the code (EA-2026-000001), the branch (the employee's), the
 * status and, on post, the journal entry.
 */
export class CreateEmployeeAdvanceDto {
  // تاريخ السلفة "2026-11-05"
  @IsDateString()
  advanceDate: string;

  // الموظف (active, in the user's branch scope)
  @IsString()
  @IsNotEmpty()
  employeeId: string;

  // المبلغ (> 0, max 2 decimals, the default currency)
  @Type(() => Number)
  @IsNumber()
  @IsPositive()
  @MaxDecimalPlaces(2)
  amount: number;

  // القسط الشهري (> 0, max 2 decimals, not more than the amount)
  @Type(() => Number)
  @IsNumber()
  @IsPositive()
  @MaxDecimalPlaces(2)
  installmentAmount: number;

  // أول شهر خصم "2026-11" (not before the advance's month)
  @IsMonth()
  startMonth: string;

  // اتصرفت من: an active leaf account with isCash (GET /accounts/cash)
  @IsString()
  @IsNotEmpty()
  cashAccountId: string;

  // ملاحظات. null clears.
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(500)
  notes?: string | null;
}
