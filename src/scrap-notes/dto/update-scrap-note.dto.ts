import { PartialType } from '@nestjs/mapped-types';
import { CreateScrapNoteDto } from './create-scrap-note.dto';

// Every field optional (DRAFT only). "lines", when sent, REPLACES all lines.
// skipNullProperties: false -> null clears notes and is rejected (400) for
// the other fields.
export class UpdateScrapNoteDto extends PartialType(CreateScrapNoteDto, {
  skipNullProperties: false,
}) {}
