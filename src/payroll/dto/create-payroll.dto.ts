import {
  IsDateString,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { Trim } from '../../utils/validation/optional';
import { IsMonth } from '../../utils/document/month';

/**
 * A payroll (مسير رواتب, POST /payrolls, Week 11 decision 7): a branch + a
 * month. The server gives the code (PY-2026-000001), the employees and every
 * number; payDate and cashAccountId may wait until the post.
 */
export class CreatePayrollDto {
  // الفرع (active, in the user's scope)
  @IsString()
  @IsNotEmpty()
  branchId: string;

  // الشهر "2026-11" (not after the current month)
  @IsMonth()
  month: string;

  // تاريخ الصرف "2026-12-07" (not before the 1st of the month; required to post)
  @IsOptional()
  @IsDateString()
  payDate?: string | null;

  // الصرف من: an active leaf account with isCash (required to post)
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  cashAccountId?: string | null;

  // ملاحظات
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(500)
  notes?: string | null;
}
