import { ForbiddenException } from '@nestjs/common';
import type { AuthUser } from '../../guards/auth.guard';
import { ErrorCode, errorBody } from '../errors/error-codes';

/**
 * Branch scope (Week 5 Task 4, decision 6).
 *
 * A user whose role has `branches.all` (or the system administrator) sees and
 * works on every branch. Any other user works on HIS branch only
 * (`user.branchId`):
 *  - lists are filtered to his branch (branchWhere / warehouseWhere),
 *  - a document of another branch answers the SAME 404 as "not found"
 *    (nobody learns that it exists),
 *  - writing to another branch (branchId / warehouseId in the body) -> 403
 *    FORBIDDEN with the field (assertBranchInScope / assertWarehouseInScope).
 *
 * Every new list / get-by-id / write of a branch document uses these helpers.
 */

/** 403 FORBIDDEN field branchId: a scoped user without a branch. */
function noBranch(): ForbiddenException {
  return new ForbiddenException(
    errorBody(
      403,
      'Your user is not linked to a branch',
      ErrorCode.FORBIDDEN,
      'branchId',
    ),
  );
}

/** 403 FORBIDDEN on `field`: writing to another branch. */
function notYourBranch(field: string): ForbiddenException {
  return new ForbiddenException(
    errorBody(
      403,
      'You can only work on your own branch',
      ErrorCode.FORBIDDEN,
      field,
    ),
  );
}

/**
 * The branch the user is limited to; null = all branches (super admin or
 * branches.all). A scoped user with no branchId -> 403 field branchId
 * "Your user is not linked to a branch".
 */
export function scopeBranch(user: AuthUser): string | null {
  if (user.allBranches) return null;
  if (!user.branchId) throw noBranch();
  return user.branchId;
}

/** Prisma where for models with a branchId: {} (all branches) or { branchId }. */
export function branchWhere(user: AuthUser): { branchId?: string } {
  const branchId = scopeBranch(user);
  return branchId === null ? {} : { branchId };
}

/**
 * Prisma where for models with a warehouse relation: {} (all branches) or
 * { <relation>: { branchId } }. `relation` = the relation's name on the model
 * ('warehouse', 'inventory', 'fromWarehouse' ...).
 */
export function warehouseWhere(
  user: AuthUser,
  relation = 'warehouse',
): Record<string, { branchId: string }> {
  const branchId = scopeBranch(user);
  return branchId === null ? {} : { [relation]: { branchId } };
}

/**
 * A branch the user writes to (body branchId, or the branch of the linked
 * document). Not his -> 403 FORBIDDEN on `field` "You can only work on your
 * own branch". null (no branch) is refused for a scoped user too.
 */
export function assertBranchInScope(
  user: AuthUser,
  branchId: string | null | undefined,
  field = 'branchId',
): void {
  const own = scopeBranch(user);
  if (own !== null && branchId !== own) throw notYourBranch(field);
}

/** The part of prisma / a tx this helper uses. */
interface InventoryReader {
  inventory: {
    findUnique(args: {
      where: { id: string };
      select: { branchId: true };
    }): PromiseLike<{ branchId: string } | null>;
  };
}

/**
 * A warehouse the user writes to: reads Inventory.branchId with `db` (prisma
 * or a tx), then assertBranchInScope on `field`. A missing warehouse is left
 * to the caller's own check (assertExists -> 400 DOES_NOT_EXIST / 404).
 * Returns the warehouse's branchId (null when it doesn't exist).
 */
export async function assertWarehouseInScope(
  db: InventoryReader,
  user: AuthUser,
  warehouseId: string,
  field: string,
): Promise<string | null> {
  const own = scopeBranch(user);
  const warehouse = await db.inventory.findUnique({
    where: { id: warehouseId },
    select: { branchId: true },
  });
  if (own !== null && warehouse && warehouse.branchId !== own) {
    throw notYourBranch(field);
  }
  return warehouse?.branchId ?? null;
}
