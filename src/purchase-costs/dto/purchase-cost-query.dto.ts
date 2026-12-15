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

/** GET /purchase-costs filters (+ page, pageSize). */
export class PurchaseCostQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsEnum(DocumentStatus)
  status?: DocumentStatus;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  purchaseInvoiceId?: string;

  // the supplier paid on credit (the payee, not the invoice's supplier)
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  supplierId?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  branchId?: string;

  // costDate from / to, inclusive
  @IsOptional()
  @IsDateString()
  dateFrom?: string;

  @IsOptional()
  @IsDateString()
  dateTo?: string;

  // part of the code or the reference (any case)
  @IsOptional()
  @Trim()
  @IsString()
  @IsNotEmpty()
  search?: string;
}
