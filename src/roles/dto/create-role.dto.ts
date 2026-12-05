import {
  IsArray,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { Trim } from '../../utils/validation/optional';

export class CreateRoleDto {
  // اسم الدور: unique among the roles (a deleted role's name counts -> 409).
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  name: string;

  // الوصف: optional; PATCH null clears it.
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(250)
  description?: string | null;

  // Keys of P (src/utils/permissions/permissions.ts), e.g. "sales-invoices.post".
  // An unknown key -> 400 BAD_REQUEST field "permissions.N" (RolesService).
  // Stored without duplicates, sorted A-Z. [] is allowed (a role that can only
  // use the @AnyUser endpoints).
  @IsArray()
  @IsString({ each: true })
  permissions: string[];
}
