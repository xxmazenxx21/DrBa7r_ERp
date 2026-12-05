import { IsNotEmpty, IsString, MinLength } from 'class-validator';

export class ChangePasswordDto {
  // The password the user has now (checked with bcrypt).
  @IsString()
  @IsNotEmpty()
  currentPassword: string;

  // Same rule as the password of POST /users: at least 6 characters.
  @IsString()
  @IsNotEmpty()
  @MinLength(6, { message: 'Password must be at least 6 characters long' })
  newPassword: string;
}
