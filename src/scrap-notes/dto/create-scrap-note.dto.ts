import {
  ArrayMinSize,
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
import { ScrapNoteLineDto } from './scrap-note-line.dto';

/**
 * Header (الرأس) + lines (البنود) of a scrap note (إذن هالك, POST /scrap-notes,
 * Week 8 Task 2). The server gives the code (SW-2026-000001), the branch (=
 * the warehouse's: branchId in the body -> 400), the status and, on post, the
 * costs and the journal entry.
 */
export class CreateScrapNoteDto {
  // تاريخ الهالك "2026-12-07"
  @IsDateString()
  scrapDate: string;

  // المخزن: any active warehouse in the user's scope, the damaged one included
  @IsString()
  @IsNotEmpty()
  warehouseId: string;

  // ملاحظات. null clears.
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(500)
  notes?: string | null;

  // البنود: at least one
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => ScrapNoteLineDto)
  lines: ScrapNoteLineDto[];
}
