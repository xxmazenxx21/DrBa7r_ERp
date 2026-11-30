import { PartialType } from '@nestjs/mapped-types';
import { CreateVoucherDto } from './create-voucher.dto';

// Every field optional (DRAFT only); the request is merged with the saved
// voucher and checked again like a create. skipNullProperties: false -> null
// clears reference / notes / the party ids, and is rejected (400) for the
// other fields.
export class UpdateVoucherDto extends PartialType(CreateVoucherDto, {
  skipNullProperties: false,
}) {}
