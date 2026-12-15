import { PartialType } from '@nestjs/mapped-types';
import { CreateEmployeeAdvanceDto } from './create-employee-advance.dto';

// Every field optional (DRAFT only); the request is merged with the saved
// advance and checked again like a create. skipNullProperties: false -> null
// clears notes, and is rejected (400) for the other fields.
export class UpdateEmployeeAdvanceDto extends PartialType(
  CreateEmployeeAdvanceDto,
  { skipNullProperties: false },
) {}
