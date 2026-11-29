import {
  IsArray,
  IsDateString,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { Trim } from '../../utils/validation/optional';
import { JournalEntryLineDto } from './journal-entry-line.dto';

/**
 * A manual journal entry (قيد يدوي). The server gives the code
 * (JE-2026-000001), the status (DRAFT), sourceType MANUAL and the totals.
 */
export class CreateJournalEntryDto {
  // تاريخ القيد "2026-11-01"
  @IsDateString()
  entryDate: string;

  // البيان
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  description: string;

  // الفرع (optional; null clears)
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  branchId?: string | null;

  // السطور: at least 2 with an amount, total debit = total credit
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => JournalEntryLineDto)
  lines: JournalEntryLineDto[];
}
