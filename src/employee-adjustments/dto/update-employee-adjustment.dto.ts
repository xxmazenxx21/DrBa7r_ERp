import { PartialType } from '@nestjs/mapped-types';
import { CreateEmployeeAdjustmentDto } from './create-employee-adjustment.dto';

// Every field optional; merged with the saved adjustment, then checked again
// like a create. Sending amount clears days and the other way round (unless
// both are sent). skipNullProperties: false -> null is rejected (400) for the
// fields that can't be empty.
export class UpdateEmployeeAdjustmentDto extends PartialType(
  CreateEmployeeAdjustmentDto,
  { skipNullProperties: false },
) {}
