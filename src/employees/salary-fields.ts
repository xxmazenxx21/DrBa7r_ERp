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

const HIDDEN = { from: '***', to: '***' }; // like a password change

/**
 * An audit line as this user may see it: without payroll.view the old and new
 * salary numbers of an Employee are "***" (the line and the names of the changed
 * fields stay: somebody changed the salary). Only the answer: the stored line
 * never changes.
 */
export function hideSalary<
  T extends { entityType: string; changes: Prisma.JsonValue },
>(line: T, user: Pick<AuthUser, 'isSuperAdmin' | 'permissions'>): T {
  const { changes } = line;
  if (
    line.entityType !== 'Employee' ||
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
        field in SALARY_OMIT ? HIDDEN : change,
      ]),
    ),
  };
}
