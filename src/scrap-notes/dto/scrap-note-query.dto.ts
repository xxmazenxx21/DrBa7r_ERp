import {
  IsDateString,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
} from 'class-validator';
import { PaginationQueryDto } from '../../utils/pagination/pagination';
import {
  DocumentStatus,
  ScrapReason,
} from '../../../generated/prisma/enums.js';

/**
 * GET /scrap-notes filters (+ page, pageSize). productId / reason / supplierId
 * are on the LINES: the notes with at least one line that matches all of them.
 */
export class ScrapNoteQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsEnum(DocumentStatus)
  status?: DocumentStatus;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  branchId?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  warehouseId?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  productId?: string;

  @IsOptional()
  @IsEnum(ScrapReason)
  reason?: ScrapReason;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  supplierId?: string;

  // scrapDate from / to, inclusive
  @IsOptional()
  @IsDateString()
  dateFrom?: string;

  @IsOptional()
  @IsDateString()
  dateTo?: string;
}
