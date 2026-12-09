import { PartialType } from '@nestjs/mapped-types';
import { CreateVehicleDto } from './create-vehicle.dto';

// PATCH /vehicles/:id: every field but the code, the warehouse and the custody
// (those two are not in the DTO, so the whitelist rejects them).
// skipNullProperties: false -> null is validated: it clears a nullable field
// (driverId null = no driver) and is rejected (400) for a non-nullable one.
export class UpdateVehicleDto extends PartialType(CreateVehicleDto, {
  skipNullProperties: false,
}) {}
