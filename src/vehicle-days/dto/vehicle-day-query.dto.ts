import {
  IsDateString,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
} from 'class-validator';
import { PaginationQueryDto } from '../../utils/pagination/pagination';
import { DocumentStatus } from '../../../generated/prisma/enums.js';

/** GET /vehicle-days filters (+ page, pageSize). */
export class VehicleDayQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  vehicleId?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  driverId?: string;

  // DRAFT = مفتوحة, POSTED = مقفولة, CANCELLED = ملغية
  @IsOptional()
  @IsEnum(DocumentStatus)
  status?: DocumentStatus;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  branchId?: string;

  // dayDate from / to, inclusive
  @IsOptional()
  @IsDateString()
  dateFrom?: string;

  @IsOptional()
  @IsDateString()
  dateTo?: string;
}
