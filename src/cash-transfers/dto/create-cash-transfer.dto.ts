import {
  IsDateString,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';
import { MaxDecimalPlaces } from '../../utils/validation/max-decimal-places';
import { IsOptionalNotNull, Trim } from '../../utils/validation/optional';

/**
 * A cash transfer (تحويل نقدية, POST /cash-transfers, Week 8 Task 1): money
 * from one cash account (خزنة / بنك) to another. The server gives the code
 * (CT-2026-000001), the status and, on post, the journal entry.
 */
export class CreateCashTransferDto {
  // تاريخ التحويل "2026-12-07"
  @IsDateString()
  transferDate: string;

  // الفرع (an active branch, in the user's scope)
  @IsString()
  @IsNotEmpty()
  branchId: string;

  // من: an active leaf account with isCash (GET /accounts/cash), not a vehicle's custody
  @IsString()
  @IsNotEmpty()
  fromAccountId: string;

  // إلى: the same rules, and not the "from" account
  @IsString()
  @IsNotEmpty()
  toAccountId: string;

  // المبلغ (> 0, max 2 decimals, the default currency): what reaches "to"
  @Type(() => Number)
  @IsNumber()
  @IsPositive()
  @MaxDecimalPlaces(2)
  amount: number;

  // رسوم بنكية (>= 0, max 2 decimals, default 0): paid by "from" on top of the amount
  @IsOptionalNotNull()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @MaxDecimalPlaces(2)
  feeAmount?: number;

  // رقم الإيصال / التحويل. null clears.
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
