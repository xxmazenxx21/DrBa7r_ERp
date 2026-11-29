import { PartialType } from '@nestjs/mapped-types';
import { CreateJournalEntryDto } from './create-journal-entry.dto';

// MANUAL DRAFT only. Every field optional; "lines", when sent, REPLACES all
// lines. skipNullProperties: false -> null clears branchId and is rejected
// (400) for the other fields.
export class UpdateJournalEntryDto extends PartialType(CreateJournalEntryDto, {
  skipNullProperties: false,
}) {}
