import {
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
} from 'class-validator';
import { PaginationQueryDto } from '../../utils/pagination/pagination';
import { AuditAction } from '../../../generated/prisma/enums.js';

const YMD = /^\d{4}-\d{2}-\d{2}$/;

/**
 * GET /audit-logs?action=&userId=&entityType=&entityId=&entityCode=&branchId=
 *   &dateFrom=&dateTo=&page=&pageSize=
 * Every filter is an exact match. dateFrom / dateTo = YYYY-MM-DD in Cairo
 * time on createdAt (from the start of dateFrom to the end of dateTo).
 */
export class AuditLogQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsEnum(AuditAction)
  action?: AuditAction;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  userId?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  entityType?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  entityId?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  entityCode?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  branchId?: string;

  @IsOptional()
  @Matches(YMD, { message: 'dateFrom must be a date YYYY-MM-DD' })
  dateFrom?: string;

  @IsOptional()
  @Matches(YMD, { message: 'dateTo must be a date YYYY-MM-DD' })
  dateTo?: string;
}
