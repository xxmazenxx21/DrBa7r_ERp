import { IsBoolean, IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { IsOptionalNotNull, Trim } from '../../utils/validation/optional';

/**
 * POST /accounts. The server sets everything else: code (parent code + the
 * next number), type (= the parent's), isGroup (false: a new account is a
 * leaf), systemKey (never: only the default chart has system accounts).
 */
export class CreateAccountDto {
  // اسم الحساب
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  name: string;

  // الحساب الرئيسي: required, an active account (the 5 roots are fixed).
  @IsString()
  @IsNotEmpty()
  parentId: string;

  // خزنة / بنك؟ (shown in the vouchers' cash list). Default false.
  @IsOptionalNotNull()
  @IsBoolean()
  isCash?: boolean;
}
