import {
  IsString,
  IsNotEmpty,
  IsOptional,
  IsEmail,
  MinLength,
} from 'class-validator';
import { IsUsername } from '../../utils/validation/username';

export class CreateUserDto {
  // trimmed; 3-30 chars: letters, digits . _ - (no spaces)
  @IsUsername()
  username: string;

  @IsString()
  @IsNotEmpty()
  @MinLength(6, { message: 'Password must be at least 6 characters long' })
  password: string;

  @IsEmail()
  @IsOptional()
  email?: string | null;

  @IsString()
  @IsOptional()
  employeeId?: string | null;

  @IsString()
  @IsOptional()
  branchId?: string | null;

  // the user's role: id of an ACTIVE AppRole row (e.g. 'role-sales'); the role
  // decides the permissions (Week 5 Task 2). Missing / deleted -> 400 DOES_NOT_EXIST.
  @IsString()
  @IsNotEmpty()
  roleId: string;
}
