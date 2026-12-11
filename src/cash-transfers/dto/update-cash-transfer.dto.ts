import { PartialType } from '@nestjs/mapped-types';
import { CreateCashTransferDto } from './create-cash-transfer.dto';

// Every field optional (DRAFT only); the request is merged with the saved
// transfer and checked again like a create. skipNullProperties: false -> null
// clears reference / notes, and is rejected (400) for the other fields.
export class UpdateCashTransferDto extends PartialType(CreateCashTransferDto, {
  skipNullProperties: false,
}) {}
