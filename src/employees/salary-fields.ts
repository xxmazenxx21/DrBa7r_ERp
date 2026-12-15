import { Prisma } from '../../generated/prisma/client.js';
import type { AuthUser } from '../guards/auth.guard';
import { P } from '../utils/permissions/permissions';

/**
 * Week 11 decision 1: the salary is confidential. Every read / write that
 * answers an Employee row uses this `omit`, so the 3 fields NEVER appear in an
 * old /employees answer; only /employees/:id/salary (payroll.view /
 * payroll.create) shows them. The audit log hides them too (hideSalary).
 */
export const SALARY_OMIT = {
  basicSalary: true,
  allowance: true,
  insuranceDeduction: true,
} satisfies Prisma.EmployeeOmit;

/**
 * The money of the payroll in the audit log, per entityType: without
 * payroll.view every one of these values is "***". A Payroll line has the
 * header's totals (recalculating writes them); the amounts of a PayrollLine are
 * listed too, although today only the NUMBER of lines is written ("lines").
 */
const PAYROLL_MONEY: Record<string, readonly string[]> = {
  Employee: Object.keys(SALARY_OMIT),
  EmployeeAdvance: [
    'amount',
    'installmentAmount',
  ] satisfies (keyof Prisma.EmployeeAdvanceOmit)[],
  Payroll: [
    'earnedTotal',
    'insuranceTotal',
    'advanceTotal',
    'netTotal',
    'basicSalary',
    'allowance',
    'insuranceDeduction',
    'dayRate',
    'hourRate',
    'bonuses',
    'penalties',
    'absenceDeduction',
    'lateDeduction',
    'overtimeAmount',
    'earned',
    'advanceDeduction',
    'netSalary',
  ] satisfies (keyof Prisma.PayrollOmit | keyof Prisma.PayrollLineOmit)[],
};

const HIDDEN = { from: '***', to: '***' }; // like a password change

/**
 * An audit line as this user may see it: without payroll.view the old and new
 * money of an Employee's salary, an EmployeeAdvance and a Payroll is "***" (the
 * line and the names of the changed fields stay: somebody changed the salary).
 * Only the answer: the stored line never changes.
 */
export function hideSalary<
  T extends { entityType: string; changes: Prisma.JsonValue },
>(line: T, user: Pick<AuthUser, 'isSuperAdmin' | 'permissions'>): T {
  const { changes } = line;
  const money = PAYROLL_MONEY[line.entityType];
  if (
    !money ||
    user.isSuperAdmin ||
    user.permissions.includes(P.PAYROLL_VIEW) ||
    changes === null ||
    typeof changes !== 'object' ||
    Array.isArray(changes)
  ) {
    return line;
  }
  return {
    ...line,
    changes: Object.fromEntries(
      Object.entries(changes).map(([field, change]) => [
        field,
        money.includes(field) ? HIDDEN : change,
      ]),
    ),
  };
}
