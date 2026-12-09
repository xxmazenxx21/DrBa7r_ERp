import {
  IsDateString,
  IsIn,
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
 * The party types a voucher accepts today. EMPLOYEE (1107 + employeeId) is in
 * the enum since Week 7 Task 1 (migration week7_fleet) but the vouchers take it
 * only from Week 7 Task 2; until then it is refused like any unknown value.
 */
export type VoucherParty = Exclude<VoucherPartyType, 'EMPLOYEE'>;
export const VOUCHER_PARTIES: VoucherParty[] = [
  VoucherPartyType.CUSTOMER,
  VoucherPartyType.SUPPLIER,
  VoucherPartyType.ACCOUNT,
];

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
  // ACCOUNT -> accountId; the other two must be empty (null / not sent).
  // (@IsIn, not @IsEnum: EMPLOYEE is in the enum since Week 7 Task 1 but is
  // accepted only from Task 2; the 400 message is the same as before)
  @IsIn(VOUCHER_PARTIES)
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
  // 1103 / 2101 / 1104
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  accountId?: string | null;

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
