import { PartialType } from '@nestjs/mapped-types';
import { CreateRoleDto } from './create-role.dto';

// name / description / permissions, all optional. "permissions" REPLACES the
// whole list. null clears description and is rejected (400) for the others.
export class UpdateRoleDto extends PartialType(CreateRoleDto, {
  skipNullProperties: false,
}) {}
