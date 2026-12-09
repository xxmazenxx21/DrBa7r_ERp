import { IsEnum, IsOptional, IsString } from 'class-validator';
import { VehicleStatus } from '../../../generated/prisma/enums.js';

/** GET /vehicles filters (a plain list for the dropdowns, no pages). */
export class VehicleQueryDto {
  @IsOptional()
  @IsString()
  branchId?: string;

  @IsOptional()
  @IsEnum(VehicleStatus)
  status?: VehicleStatus;

  @IsOptional()
  @IsString()
  driverId?: string;

  // plate number / name / code
  @IsOptional()
  @IsString()
  search?: string;
}
