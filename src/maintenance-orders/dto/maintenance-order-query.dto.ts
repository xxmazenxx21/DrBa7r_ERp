import {
  IsBoolean,
  IsDateString,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
} from 'class-validator';
import { PaginationQueryDto } from '../../utils/pagination/pagination';
import { ToBoolean } from '../../utils/validation/boolean';
import { Trim } from '../../utils/validation/optional';
import { MaintenanceStatus } from '../../../generated/prisma/enums.js';

/** GET /maintenance-orders filters (+ page, pageSize). */
export class MaintenanceOrderQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsEnum(MaintenanceStatus)
  status?: MaintenanceStatus;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  branchId?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  customerId?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  productId?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  technicianId?: string;

  // true = في الضمان, false = برا الضمان
  @IsOptional()
  @ToBoolean()
  @IsBoolean()
  underWarranty?: boolean;

  // receivedDate from / to, inclusive
  @IsOptional()
  @IsDateString()
  dateFrom?: string;

  @IsOptional()
  @IsDateString()
  dateTo?: string;

  // part of the code, the serial number or the complaint (any case)
  @IsOptional()
  @Trim()
  @IsString()
  @IsNotEmpty()
  search?: string;
}
