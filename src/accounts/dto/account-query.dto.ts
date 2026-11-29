import {
  IsBoolean,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
} from 'class-validator';
import { AccountType } from '../../../generated/prisma/enums.js';
import { ToBoolean } from '../../utils/validation/boolean';
import { Trim } from '../../utils/validation/optional';

/**
 * GET /accounts query. Without ?flat=true the answer is the TREE and the
 * filters below are ignored; with ?flat=true it is a flat list (for a
 * dropdown) and the filters apply.
 */
export class AccountQueryDto {
  // true -> a flat list instead of the tree
  @IsOptional()
  @ToBoolean()
  @IsBoolean()
  flat?: boolean;

  // نوع الحساب
  @IsOptional()
  @IsEnum(AccountType)
  type?: AccountType;

  // true -> leaf accounts only (فرعي: the ones an entry can use)
  @IsOptional()
  @ToBoolean()
  @IsBoolean()
  leafOnly?: boolean;

  // part of the code or of the name
  @IsOptional()
  @Trim()
  @IsString()
  @IsNotEmpty()
  search?: string;
}
