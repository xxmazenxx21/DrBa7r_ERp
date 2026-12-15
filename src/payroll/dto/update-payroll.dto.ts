import { PartialType, PickType } from '@nestjs/mapped-types';
import { CreatePayrollDto } from './create-payroll.dto';

// DRAFT only: payDate, cashAccountId, notes (null clears each of them). The
// branch and the month never change: delete the draft and make another one.
export class UpdatePayrollDto extends PartialType(
  PickType(CreatePayrollDto, ['payDate', 'cashAccountId', 'notes'] as const),
  { skipNullProperties: false },
) {}
