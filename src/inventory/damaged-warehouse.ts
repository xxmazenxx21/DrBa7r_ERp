import { BadRequestException } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import { AuditAction } from '../../generated/prisma/enums.js';
import type { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../guards/auth.guard';
import { ErrorCode, errorBody } from '../utils/errors/error-codes';

type Tx = Prisma.TransactionClient;

/**
 * The damaged-goods warehouse of a branch (مخزن التالف, Week 8 Task 2, rule 3
 * of the week): THE ONLY place that finds it or makes it, and the only
 * "is this a damaged warehouse?" check.
 *
 * It is a NORMAL warehouse (a row of Inventory) with isDamaged = true: one
 * active per branch (the partial unique index "Inventory_branchId_damaged_key"),
 * named "تالف - <branch name>", made by itself the first time a DAMAGED sales
 * return needs it. Transfers (both ways), counts, scrap notes and purchase
 * returns use it like any warehouse; assertNotDamaged() refuses it elsewhere.
 */

/**
 * The id of the branch's damaged warehouse, made now (+ an audit CREATE line)
 * when there is none, inside the CALLER's transaction.
 *
 * Two requests at once: the insert is ON CONFLICT DO NOTHING (skipDuplicates),
 * so the second one waits for the first, inserts nothing, and reads the
 * first one's row. (Catching the P2002 instead would not work: in PostgreSQL
 * a failed statement aborts the whole transaction, so nothing can be read
 * again in it.)
 */
export async function damagedWarehouseId(
  tx: Tx,
  branchId: string,
  user: AuthUser,
  audit: Pick<AuditService, 'log'>,
): Promise<string> {
  const where = { branchId, isDamaged: true, deletedAt: null };
  const found = await tx.inventory.findFirst({ where, select: { id: true } });
  if (found) return found.id;

  const branch = await tx.branch.findUniqueOrThrow({
    where: { id: branchId },
    select: { name: true },
  });
  const [created] = await tx.inventory.createManyAndReturn({
    data: [
      {
        branchId,
        isDamaged: true,
        name: `تالف - ${branch.name}`,
        address: 'مخزن التالف',
      },
    ],
    skipDuplicates: true,
  });
  if (!created) {
    // another request made it a moment ago
    const other = await tx.inventory.findFirstOrThrow({
      where,
      select: { id: true },
    });
    return other.id;
  }
  await audit.log(tx, {
    user,
    action: AuditAction.CREATE,
    entityType: 'Inventory',
    entityId: created.id,
    entityCode: created.name,
    branchId,
  });
  return created.id;
}

/** The part of prisma / a tx that assertNotDamaged() uses. */
interface InventoryCounter {
  inventory: {
    count(args: {
      where: { id: string; isDamaged: boolean };
    }): PromiseLike<number>;
  };
}

/**
 * 400 BAD_REQUEST on `field` when the warehouse is a damaged one. Used by
 * everything that must refuse it: sales / purchase invoices and quotations,
 * the opening stock (screen and Excel), the spare parts of a maintenance
 * order. A missing warehouse passes: the caller's own check refuses it.
 */
export async function assertNotDamaged(
  db: InventoryCounter,
  warehouseId: string,
  field = 'warehouseId',
): Promise<void> {
  const damaged = await db.inventory.count({
    where: { id: warehouseId, isDamaged: true },
  });
  if (damaged > 0) {
    throw new BadRequestException(
      errorBody(
        400,
        "This is the damaged-goods warehouse: it can't be used here",
        ErrorCode.BAD_REQUEST,
        field,
      ),
    );
  }
}
