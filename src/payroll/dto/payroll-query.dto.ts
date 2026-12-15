import { IsEnum, IsNotEmpty, IsOptional, IsString } from 'class-validator';
import { PaginationQueryDto } from '../../utils/pagination/pagination';
import { IsMonth } from '../../utils/document/month';
import { DocumentStatus } from '../../../generated/prisma/enums.js';

/** GET /payrolls filters (+ page, pageSize). */
export class PayrollQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  branchId?: string;

  // "2026-11"
  @IsOptional()
  @IsMonth()
  month?: string;

  @IsOptional()
  @IsEnum(DocumentStatus)
  status?: DocumentStatus;
}
