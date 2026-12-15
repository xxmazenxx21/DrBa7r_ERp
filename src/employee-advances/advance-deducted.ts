import { Prisma } from '../../generated/prisma/client.js';
import { DocumentStatus } from '../../generated/prisma/enums.js';

/**
 * An installment counts only while its payroll is POSTED (Week 11 decisions 6,
 * 11): cancelling the payroll gives it back to the advance by itself.
 */
export const IN_POSTED_PAYROLL = {
  payrollLine: {
    payroll: { status: DocumentStatus.POSTED, deletedAt: null },
  },
} satisfies Prisma.PayrollAdvanceDeductionWhereInput;

/**
 * What the POSTED payrolls took back from each advance (an advance with none is
 * not in the map): THE ONE definition of `deducted`, so remaining = amount -
 * deducted is the same number in the advance's answers and in the payroll.
 * `exceptPayrollId`: the payroll being posted is already claimed as POSTED
 * when it computes its lines again: its own installments don't count.
 */
export async function advancesDeducted(
  db: Prisma.TransactionClient,
  advanceIds: string[],
  exceptPayrollId?: string,
): Promise<Map<string, Prisma.Decimal>> {
  const sums = await db.payrollAdvanceDeduction.groupBy({
    by: ['advanceId'],
    where: {
      advanceId: { in: advanceIds },
      ...IN_POSTED_PAYROLL,
      ...(exceptPayrollId && {
        NOT: { payrollLine: { payrollId: exceptPayrollId } },
      }),
    },
    _sum: { amount: true },
  });
  return new Map(
    sums.map((s) => [s.advanceId, s._sum.amount ?? new Prisma.Decimal(0)]),
  );
}
