import {
  IsDateString,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
} from 'class-validator';
import { PaginationQueryDto } from '../../utils/pagination/pagination';
import { Trim } from '../../utils/validation/optional';
import {
  DocumentStatus,
  VoucherPartyType,
} from '../../../generated/prisma/enums.js';

/** GET /receipt-vouchers and GET /payment-vouchers filters (+ page, pageSize). */
export class VoucherQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsEnum(VoucherPartyType)
  partyType?: VoucherPartyType;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  customerId?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  supplierId?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  accountId?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  employeeId?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  cashAccountId?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  branchId?: string;

  @IsOptional()
  @IsEnum(DocumentStatus)
  status?: DocumentStatus;

  // voucherDate from / to, inclusive
  @IsOptional()
  @IsDateString()
  dateFrom?: string;

  @IsOptional()
  @IsDateString()
  dateTo?: string;

  // part of the code, the reference or the notes (any case)
  @IsOptional()
  @Trim()
  @IsString()
  @IsNotEmpty()
  search?: string;
}
