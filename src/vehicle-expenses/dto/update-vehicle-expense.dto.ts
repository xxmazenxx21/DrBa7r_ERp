import { PartialType } from '@nestjs/mapped-types';
import { CreateVehicleExpenseDto } from './create-vehicle-expense.dto';

// Every field optional (DRAFT only); the request is merged with the saved
// expense and checked again like a create. skipNullProperties: false -> null
// clears a nullable field and is rejected (400) for the other ones.
export class UpdateVehicleExpenseDto extends PartialType(
  CreateVehicleExpenseDto,
  { skipNullProperties: false },
) {}
