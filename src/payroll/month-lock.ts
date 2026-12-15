import { BadRequestException } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import { DocumentStatus } from '../../generated/prisma/enums.js';
import { monthOf, monthText } from '../utils/document/month';
import { ErrorCode, errorBody } from '../utils/errors/error-codes';

/**
 * The month lock (قفل الشهر, Week 11 decision 10): after the payroll of a
 * branch and month is POSTED, no attendance or adjustment of ANY employee of
 * that branch in that month can be added, changed or deleted (400 BAD_REQUEST);
 * cancelling the payroll opens the month again. THE ONE place of that check:
 * every attendance / adjustment write calls it, inside its transaction and
 * after the employee's row is locked (a PATCH that moves a record calls it
 * for the old AND the new employee / month). Posting a payroll locks the same
 * rows, so a write either comes before the post (which then sees it and
 * refuses: "recalculate first") or after it (refused here).
 * `date` = the attendance day, or the 1st of the adjustment's month; `field` =
 * the field of the error.
 */
export async function assertMonthOpen(
  tx: Prisma.TransactionClient,
  employeeId: string,
  date: Date,
  field: 'date' | 'month' = 'date',
): Promise<void> {
  const month = monthOf(date);
  const posted = await tx.payroll.findFirst({
    where: {
      month,
      status: DocumentStatus.POSTED,
      deletedAt: null,
      branch: { employees: { some: { id: employeeId } } },
    },
    select: { id: true },
  });
  if (posted) {
    throw new BadRequestException(
      errorBody(
        400,
        `The payroll of ${monthText(month)} for this branch is POSTED: cancel it first`,
        ErrorCode.BAD_REQUEST,
        field,
      ),
    );
  }
}
