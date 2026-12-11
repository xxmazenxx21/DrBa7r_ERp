import {
  IsDateString,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
} from 'class-validator';
import { PaginationQueryDto } from '../../utils/pagination/pagination';
import { Trim } from '../../utils/validation/optional';
import { DocumentStatus } from '../../../generated/prisma/enums.js';

/** GET /cash-transfers filters (+ page, pageSize). */
export class CashTransferQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsEnum(DocumentStatus)
  status?: DocumentStatus;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  branchId?: string;

  // the transfers FROM or TO this account
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  accountId?: string;

  // transferDate from / to, inclusive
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
