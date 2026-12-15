import { BadRequestException } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client.js';
import type { AccountsService } from '../../accounts/accounts.service';
import { ErrorCode, errorBody } from '../errors/error-codes';
import { assertExists } from '../exists/assert-exists';

/**
 * Who a document pays (Week 7 VX, Week 10 LC, decision 3): exactly ONE of
 *   cashAccountId  paid now from a cash box / bank (an isCash leaf account)
 *   supplierId     on credit to a supplier (2101 with supplierId)
 * The ONE copy of these checks and of their messages, used by
 * VehicleExpensesService and PurchaseCostsService.
 */
export interface Payee {
  cashAccountId: string | null;
  supplierId: string | null;
}

/** none or both -> 400 BAD_REQUEST field cashAccountId "Send cashAccountId OR supplierId". */
export function assertOnePayee(payee: Payee): void {
  if (!payee.cashAccountId === !payee.supplierId) {
    throw new BadRequestException(
      errorBody(
        400,
        'Send cashAccountId OR supplierId',
        ErrorCode.BAD_REQUEST,
        'cashAccountId',
      ),
    );
  }
}

/**
 * The one that is sent exists: cashAccountId = an active leaf with isCash
 * (AccountsService.assertCashAccount: 400 DOES_NOT_EXIST, or 400 BAD_REQUEST
 * "cashAccountId must be a cash account (a leaf account with isCash)");
 * supplierId = an active supplier (400 DOES_NOT_EXIST).
 */
export async function assertPayeeExists(
  db: Prisma.TransactionClient,
  accounts: AccountsService,
  payee: Payee,
): Promise<void> {
  if (payee.cashAccountId) {
    await accounts.assertCashAccount(db, payee.cashAccountId);
  }
  if (payee.supplierId) {
    await assertExists(db.supplier, 'supplierId', payee.supplierId);
  }
}

/**
 * The payee of a PATCH, merged with the saved one: sending cashAccountId
 * clears supplierId and the other way round, unless both are sent (then the
 * "Send cashAccountId OR supplierId" 400 of assertOnePayee).
 */
export function mergePayee(
  sent: { cashAccountId?: string | null; supplierId?: string | null },
  current: Payee,
): Payee {
  return {
    cashAccountId:
      sent.cashAccountId !== undefined
        ? sent.cashAccountId
        : sent.supplierId
          ? null
          : current.cashAccountId,
    supplierId:
      sent.supplierId !== undefined
        ? sent.supplierId
        : sent.cashAccountId
          ? null
          : current.supplierId,
  };
}
