import {
  IsDateString,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
} from 'class-validator';
import { PaginationQueryDto } from '../../utils/pagination/pagination';
import { Trim } from '../../utils/validation/optional';
import {
  DocumentStatus,
  VehicleExpenseType,
} from '../../../generated/prisma/enums.js';

/** GET /vehicle-expenses filters (+ page, pageSize). */
export class VehicleExpenseQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  vehicleId?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  driverId?: string;

  @IsOptional()
  @IsEnum(VehicleExpenseType)
  type?: VehicleExpenseType;

  @IsOptional()
  @IsEnum(DocumentStatus)
  status?: DocumentStatus;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  branchId?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  supplierId?: string;

  // expenseDate from / to, inclusive
  @IsOptional()
  @IsDateString()
  dateFrom?: string;

  @IsOptional()
  @IsDateString()
  dateTo?: string;

  // part of the code, the reference or the notes (any case)
  @IsOptional()
  @Trim()
  @IsString()
  @IsNotEmpty()
  search?: string;
}
