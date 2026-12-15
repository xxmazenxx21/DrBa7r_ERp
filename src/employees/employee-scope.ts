import { Prisma } from '../../generated/prisma/client.js';
import type { AuthUser } from '../guards/auth.guard';
import { assertExists } from '../utils/exists/assert-exists';
import { assertBranchInScope } from '../utils/permissions/branch-scope';

type Tx = Prisma.TransactionClient;

/**
 * Locks the employees' rows (FOR NO KEY UPDATE, in id order, so two requests
 * never wait for each other) until the transaction ends. Every write of
 * attendance / an adjustment locks its employee first, and the post / cancel of
 * an advance right after claiming the advance: two of them on the same employee
 * run one after the other. Always BEFORE any numbering or entry.
 */
export async function lockEmployees(tx: Tx, ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await tx.$queryRaw`
    SELECT "id" FROM "Employee" WHERE "id" IN (${Prisma.join(ids)})
    ORDER BY "id" FOR NO KEY UPDATE`;
}

/**
 * The employee of an HR record sent in a body (Week 11 decision 14): active
 * (else 400 DOES_NOT_EXIST) and of a branch the user works on (else 403
 * FORBIDDEN), both on `field`.
 */
export async function employeeInScope(
  db: Tx,
  user: AuthUser,
  employeeId: string,
  field = 'employeeId',
) {
  const employee = await assertExists(db.employee, field, employeeId);
  assertBranchInScope(user, employee.branchId, field);
  return employee;
}
