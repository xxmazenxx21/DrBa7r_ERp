import { ConflictException } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client.js';
import { ErrorCode, errorBody } from '../errors/error-codes';

/**
 * A barcode is never repeated across Product AND ProductUnit together (Week 5
 * Task 8, decision 15): the scanner must find ONE thing. Call it INSIDE the
 * write's transaction, before the create / update, whenever a barcode is set
 * (null clears it: no check).
 *
 * 1) pg_advisory_xact_lock(hashtext('barcode')): two writes with a barcode
 *    run one after the other until commit, so a product and a unit created at
 *    the same moment with the same new barcode can't both pass.
 * 2) a Product with this barcode (deleted rows count, like the unique column),
 *    id != self.productId
 * 3) a ProductUnit with this barcode (deleted rows count), id !=
 *    self.productUnitId (a restored unit excludes its own row)
 * Found -> 409 ALREADY_EXISTS field barcode
 *   "barcode is already used by PRD-366658 فرشة (كرتونة)"
 *   (the unit name = the product's primary unit when it is a Product row).
 *
 * `ownTable`: the table the caller writes. Its duplicates are left to the
 * checks it had before Task 8, so their messages don't change (deleted row ->
 * assertNotUsedByDeleted 409 "barcode belongs to a deleted ..."; active row ->
 * the unique column + PrismaExceptionFilter 409 "barcode already exists").
 * Without it (the import, Task 9) both tables are checked here.
 */
export async function assertBarcodeFree(
  tx: Prisma.TransactionClient,
  barcode: string,
  self: { productId?: string; productUnitId?: string },
  ownTable?: 'Product' | 'ProductUnit',
): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('barcode'))`;

  if (ownTable !== 'Product') {
    const product = await tx.product.findFirst({
      where: {
        barcode,
        ...(self.productId ? { id: { not: self.productId } } : {}),
      },
      select: {
        code: true,
        name: true,
        primaryItemUnit: { select: { name: true } },
      },
    });
    if (product) {
      usedBy(product.code, product.name, product.primaryItemUnit.name);
    }
  }

  if (ownTable !== 'ProductUnit') {
    const unit = await tx.productUnit.findFirst({
      where: {
        barcode,
        ...(self.productUnitId ? { id: { not: self.productUnitId } } : {}),
      },
      select: {
        itemUnit: { select: { name: true } },
        product: { select: { code: true, name: true } },
      },
    });
    if (unit) usedBy(unit.product.code, unit.product.name, unit.itemUnit.name);
  }
}

function usedBy(code: string, name: string, unitName: string): never {
  throw new ConflictException(
    errorBody(
      409,
      `barcode is already used by ${code} ${name} (${unitName})`,
      ErrorCode.ALREADY_EXISTS,
      'barcode',
    ),
  );
}
