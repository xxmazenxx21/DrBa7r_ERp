import { OmitType, PartialType } from '@nestjs/mapped-types';
import { CreateAccountDto } from './create-account.dto';

/**
 * PATCH /accounts/:id: name and isCash only. parentId (and code, type,
 * isGroup, systemKey) are not fields here, so the whitelist rejects them
 * (400 "property parentId should not exist"): an account never moves.
 * skipNullProperties: false -> null is validated (both columns are NOT
 * nullable, so null -> 400).
 */
export class UpdateAccountDto extends PartialType(
  OmitType(CreateAccountDto, ['parentId'] as const),
  { skipNullProperties: false },
) {}
