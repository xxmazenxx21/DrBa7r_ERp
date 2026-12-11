import {
  IsDateString,
  IsEnum,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { IsOptionalNotNull, Trim } from '../../utils/validation/optional';
import { MaintenanceResult } from '../../../generated/prisma/enums.js';

/** POST /maintenance-orders/:id/status */
export class MaintenanceStatusDto {
  // تحت الصيانة / جاهز (the delivery and the cancel have their own endpoints)
  @IsIn(['IN_REPAIR', 'READY'])
  status: 'IN_REPAIR' | 'READY';

  // النتيجة: READY needs it, here or already on the order
  @IsOptionalNotNull()
  @IsEnum(MaintenanceResult)
  result?: MaintenanceResult;

  // تشخيص الفني. null clears.
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(500)
  diagnosis?: string | null;
}

/** POST /maintenance-orders/:id/deliver (the whole body is optional) */
export class DeliverMaintenanceOrderDto {
  // تاريخ التسليم: not before receivedDate. Not sent = today.
  @IsOptionalNotNull()
  @IsDateString()
  deliveredDate?: string;
}

/** POST /maintenance-orders/:id/cancel (the whole body is optional) */
export class CancelMaintenanceOrderDto {
  // السبب: kept in the audit log
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(250)
  reason?: string | null;
}
