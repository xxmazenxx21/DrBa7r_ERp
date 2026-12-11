import { OmitType, PartialType } from '@nestjs/mapped-types';
import {
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { Trim } from '../../utils/validation/optional';
import { MaintenanceResult } from '../../../generated/prisma/enums.js';
import { CreateMaintenanceOrderDto } from './create-maintenance-order.dto';

/**
 * PATCH /maintenance-orders/:id (before DELIVERED / CANCELLED). customerId,
 * productId, salesInvoiceId and receivedDate change in RECEIVED only (else
 * 409); the branch never changes (-> 400).
 * skipNullProperties: false -> null clears the nullable fields and is
 * rejected (400) for the others.
 */
export class UpdateMaintenanceOrderDto extends PartialType(
  OmitType(CreateMaintenanceOrderDto, ['branchId'] as const),
  { skipNullProperties: false },
) {
  // تشخيص الفني. null clears.
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(500)
  diagnosis?: string | null;

  // النتيجة. null clears (not on a READY order).
  @IsOptional()
  @IsEnum(MaintenanceResult)
  result?: MaintenanceResult | null;

  // فاتورة الأجرة (out of warranty): POSTED, of this customer, not linked to
  // another order. null unlinks.
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  chargeInvoiceId?: string | null;
}
