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
  JournalSource,
} from '../../../generated/prisma/enums.js';

/** GET /journal-entries filters (+ page, pageSize). */
export class JournalEntryQueryDto extends PaginationQueryDto {
  // entryDate from / to, inclusive
  @IsOptional()
  @IsDateString()
  dateFrom?: string;

  @IsOptional()
  @IsDateString()
  dateTo?: string;

  // MANUAL, SI, PI ...
  @IsOptional()
  @IsEnum(JournalSource)
  sourceType?: JournalSource;

  // the document number, exact: "SI-2026-000001"
  @IsOptional()
  @Trim()
  @IsString()
  @IsNotEmpty()
  sourceCode?: string;

  // entries with at least one line on this account / customer / supplier
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  accountId?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  customerId?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  supplierId?: string;

  @IsOptional()
  @IsEnum(DocumentStatus)
  status?: DocumentStatus;

  // part of the code or the description (any case)
  @IsOptional()
  @Trim()
  @IsString()
  @IsNotEmpty()
  search?: string;
}
