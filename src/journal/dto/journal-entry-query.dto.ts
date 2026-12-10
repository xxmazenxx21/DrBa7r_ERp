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

  // entries with ONE line that matches all of these (account / customer /
  // supplier / employee / vehicle)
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
  @IsString()
  @IsNotEmpty()
  employeeId?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  vehicleId?: string;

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
