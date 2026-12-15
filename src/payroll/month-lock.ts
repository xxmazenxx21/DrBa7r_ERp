import { Prisma } from '../../generated/prisma/client.js';

/**
 * The month lock (قفل الشهر, Week 11 decision 10): after the payroll of a
 * branch and month is POSTED, no attendance or adjustment of its employees in
 * that month can be added, changed or deleted. THE ONE place of that check:
 * every attendance / adjustment write calls it, inside its transaction and
 * after the employee's row is locked (a PATCH that moves a record calls it
 * for the old AND the new employee / month).
 *
 * Prompt 1: there is no payroll yet, so it checks nothing. Prompt 2 fills it.
 * `date` = the attendance day, or the 1st of the adjustment's month.
 */
export function assertMonthOpen(
  ...args: [tx: Prisma.TransactionClient, employeeId: string, date: Date]
): Promise<void> {
  void args;
  return Promise.resolve();
}
