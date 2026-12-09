import {
  IsDateString,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { VehicleDocumentType } from '../../../generated/prisma/enums.js';
import { Trim } from '../../utils/validation/optional';

/** POST /vehicles/:id/documents: رخصة / تأمين / فحص / أخرى. */
export class CreateVehicleDocumentDto {
  // النوع
  @IsEnum(VehicleDocumentType)
  type: VehicleDocumentType;

  // رقم المستند / الوثيقة
  @IsOptional()
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  number?: string | null;

  // تاريخ الإصدار
  @IsOptional()
  @IsDateString()
  issueDate?: string | null;

  // تاريخ الانتهاء (>= issueDate). Renewing = PATCH a new expiryDate.
  @IsDateString()
  expiryDate: string;

  // ملاحظات
  @IsOptional()
  @IsString()
  @MaxLength(250)
  notes?: string | null;
}
