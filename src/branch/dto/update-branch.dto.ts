import { PartialType } from '@nestjs/mapped-types';
import { IsNotEmpty, IsOptional, IsString } from 'class-validator';
import { CreateBranchDto } from './create-branch.dto';

// skipNullProperties: false -> null is validated: it clears a nullable field
// (declared @IsOptional()) and is rejected (400) for a non-nullable one.
export class UpdateBranchDto extends PartialType(CreateBranchDto, {
  skipNullProperties: false,
}) {
  // Week 4: خزنة الفرع. PATCH only (POST /branch doesn't accept it). An active
  // leaf account with isCash; null clears it (= the main cash box acc-1101).
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  cashAccountId?: string | null;
}
