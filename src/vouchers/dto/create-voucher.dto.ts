import {
  IsDateString,
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  MaxLength,
} from 'class-validator';
import { Type } from 'class-transformer';
import { VoucherPartyType } from '../../../generated/prisma/enums.js';
import { MaxDecimalPlaces } from '../../utils/validation/max-decimal-places';
import { Trim } from '../../utils/validation/optional';

/**
 * A receipt voucher (سند قبض, POST /receipt-vouchers) or a payment voucher
 * (سند صرف, POST /payment-vouchers): the same body. The type comes from the
 * route (voucherType in the body -> 400); the server gives the code
 * (RV-2026-000001 / PV-...), the status and, on post, the journal entry.
 */
export class CreateVoucherDto {
  // تاريخ السند "2026-11-30"
  @IsDateString()
  voucherDate: string;

  // الفرع (an active branch)
  @IsString()
  @IsNotEmpty()
  branchId: string;

  // الخزنة / البنك: an active leaf account with isCash (GET /accounts/cash).
  // The frontend suggests the branch's cash box (branch.cashAccountId ?? acc-1101).
  @IsString()
  @IsNotEmpty()
  cashAccountId: string;

  // نوع الطرف: CUSTOMER -> customerId, SUPPLIER -> supplierId,
  // ACCOUNT -> accountId, EMPLOYEE -> employeeId (Week 7 Task 2); the others
  // must be empty (null / not sent).
  @IsEnum(VoucherPartyType)
  partyType: VoucherPartyType;

  // العميل (partyType CUSTOMER)
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  customerId?: string | null;

  // المورد (partyType SUPPLIER)
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  supplierId?: string | null;

  // الحساب (partyType ACCOUNT): an active leaf, not the cash account, not
  // 1103 / 2101 / 1104 / 1107
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  accountId?: string | null;

  // الموظف (partyType EMPLOYEE): 1107 سلف وعهد الموظفين (Week 7 Task 2)
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  employeeId?: string | null;

  // المبلغ (> 0, max 2 decimals, the default currency)
  @Type(() => Number)
  @IsNumber()
  @IsPositive()
  @MaxDecimalPlaces(2)
  amount: number;

  // رقم الإيصال / التحويل. null clears.
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(100)
  reference?: string | null;

  // البيان / ملاحظات. null clears.
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(500)
  notes?: string | null;
}
