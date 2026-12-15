import { PartialType } from '@nestjs/mapped-types';
import { CreatePurchaseCostDto } from './create-purchase-cost.dto';

// Every field optional (DRAFT only). "lines", when sent, REPLACES all the
// lines; the request is merged with the saved document and the whole
// document is checked and computed again (the allocation too), like a
// create. skipNullProperties: false -> null clears cashAccountId /
// supplierId / reference / notes and is rejected (400) for the other fields.
export class UpdatePurchaseCostDto extends PartialType(CreatePurchaseCostDto, {
  skipNullProperties: false,
}) {}
