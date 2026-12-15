import { IsEnum, IsNotEmpty, IsOptional, IsString } from 'class-validator';
import { PaginationQueryDto } from '../../utils/pagination/pagination';
import { IsMonth } from '../../utils/document/month';
import { AdjustmentType } from '../../../generated/prisma/enums.js';

/** GET /employee-adjustments filters (+ page, pageSize). */
export class EmployeeAdjustmentQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  employeeId?: string;

  // the employee's branch
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  branchId?: string;

  // "2026-11"
  @IsOptional()
  @IsMonth()
  month?: string;

  @IsOptional()
  @IsEnum(AdjustmentType)
  type?: AdjustmentType;
}
