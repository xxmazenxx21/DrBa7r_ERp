import { PartialType } from '@nestjs/mapped-types';
import { CreateVehicleDocumentDto } from './create-vehicle-document.dto';

// PATCH /vehicle-documents/:id (the renewal = a new expiryDate).
// null clears number / issueDate / notes; null on type / expiryDate -> 400.
export class UpdateVehicleDocumentDto extends PartialType(
  CreateVehicleDocumentDto,
  { skipNullProperties: false },
) {}
