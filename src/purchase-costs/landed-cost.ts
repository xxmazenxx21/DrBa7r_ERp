import { BadRequestException } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import { CostAllocationMethod } from '../../generated/prisma/enums.js';
import { m2 } from '../journal/document-entries';
import { spreadByWeight } from '../reports/report-query';
import { ErrorCode, errorBody } from '../utils/errors/error-codes';
import type { DecimalInput } from '../utils/document/document-totals';

/**
 * Week 10: the PURE rules of مصاريف الشراء (landed cost), no database
 * (doc/week10/landed-cost.txt). The services (Task 2: the draft, Task 3:
 * post / cancel) read the numbers, these functions decide:
 *   allocationWeights()  the weight of every STOCK line of the invoice (decision 4)
 *   allocate()           the total spread over those lines: one share each (decision 4)
 *   onHandShare()        the part of a line's goods still in the warehouse (decision 5)
 *   splitCost()          a share -> its stock part (1104) and its COGS part (5101)
 *   displayShare()       onHandShare rounded to 6 decimals, for the saved column only
 */

type Decimal = Prisma.Decimal;
const ZERO = new Prisma.Decimal(0);
const ONE = new Prisma.Decimal(1);
const CENT = new Prisma.Decimal('0.01');

/** The message of an invoice without a stock line (allocate() and PurchaseCostsService). */
export const NO_STOCK_LINES = 'The purchase invoice has no stock lines';

const badRequest = (message: string, field: string) =>
  new BadRequestException(
    errorBody(400, message, ErrorCode.BAD_REQUEST, field),
  );

/** One STOCK line of the purchase invoice, as the allocation needs it. */
export interface CostLine {
  id: string; // the purchase invoice line id
  baseQuantity: DecimalInput; // الكمية بالقطعة
  stockUnitCost: DecimalInput; // تكلفة القطعة اللي دخلت المخزن (after discount, base currency)
}

/** A line and its weight (the input of allocate). */
export interface WeightedLine {
  id: string;
  weight: Decimal;
}

/** A line and its share of the total (the output of allocate). */
export interface LineShare {
  id: string;
  landedCost: Decimal; // 2 decimals, >= 0
}

/**
 * The weight of every line (decision 4). SERVICE lines are never passed
 * (the caller keeps the STOCK lines only):
 *   VALUE    = stockUnitCost x baseQuantity (what really entered the stock)
 *   QUANTITY = baseQuantity (the pieces)
 */
export function allocationWeights(
  method: CostAllocationMethod,
  lines: CostLine[],
): WeightedLine[] {
  return lines.map((line) => {
    const quantity = new Prisma.Decimal(line.baseQuantity);
    return {
      id: line.id,
      weight:
        method === CostAllocationMethod.QUANTITY
          ? quantity
          : quantity.times(new Prisma.Decimal(line.stockUnitCost)),
    };
  });
}

/** The invoice-line id order (plain string order, the same everywhere). */
const byId = <T extends { id: string }>(a: T, b: T) =>
  a.id < b.id ? -1 : a.id > b.id ? 1 : 0;

/**
 * Spreads `total` (2 decimals) over the lines by their weight (decision 4):
 * spreadByWeight of the reports, in the invoice-line id order: each share
 * m2(total x weight / sum of weights), the LAST line takes the rest, so the
 * shares always add up to the total exactly.
 * e.g. 150 over paste 240 / electric 760 (VALUE) -> 36.00 / 114.00;
 *      150 over 12 / 2 pieces (QUANTITY) -> 128.57 / 21.43.
 * Every share is >= 0: in the rare case where the earlier shares, each
 * rounded up by up to half a cent, leave a NEGATIVE rest for the last line
 * (a last line with a tiny or zero weight), the missing cents are taken back
 * from the lines before it, one cent at a time from the end, so the last
 * line gets 0.00 (the normal case is never touched).
 * No line -> 400 BAD_REQUEST field purchaseInvoiceId; every weight 0 (free
 * goods by VALUE) -> 400 BAD_REQUEST field allocationMethod.
 */
export function allocate(lines: WeightedLine[], total: Decimal): LineShare[] {
  if (lines.length === 0) {
    throw badRequest(NO_STOCK_LINES, 'purchaseInvoiceId');
  }
  if (lines.every((line) => line.weight.lte(0))) {
    throw badRequest(
      'The stock lines have no value: use allocationMethod QUANTITY',
      'allocationMethod',
    );
  }
  const sorted = [...lines].sort(byId);
  const parts = spreadByWeight(
    total,
    sorted.map((line) => (line.weight.lt(0) ? ZERO : line.weight)),
  );
  const last = parts.length - 1;
  for (let i = last - 1; i >= 0 && parts[last].lt(0); i--) {
    while (parts[last].lt(0) && parts[i].gt(0)) {
      parts[i] = parts[i].minus(CENT);
      parts[last] = parts[last].plus(CENT);
    }
  }
  return sorted.map((line, i) => ({ id: line.id, landedCost: parts[i] }));
}

/** A stock movement after the line's own one, as onHandShare reads it. */
export interface MovementAfter {
  quantity: DecimalInput; // + in / - out
  balanceAfter: DecimalInput;
}

/**
 * The part of a line's goods STILL in the warehouse (decision 5), from the
 * item card of the product in that warehouse AFTER the line's movement:
 * the product, over every movement that took goods out (quantity < 0), of
 * balanceAfter / balanceBefore (= balanceAfter - quantity). Goods coming in
 * don't change it (the cost stays inside the same average).
 *   no movement out                 -> 1
 *   40 -> 30 (the paste of the story) -> 0.75
 *   40 -> 10, then +50 (60), then 60 -> 30 -> 10/40 x 30/60 = 0.125
 *   a balance that reached 0        -> 0 (everything left)
 * FULL precision: nothing is rounded here (displayShare() is for the saved
 * column only; splitCost() rounds the money).
 */
export function onHandShare(movementsAfter: MovementAfter[]): Decimal {
  let share = ONE;
  for (const movement of movementsAfter) {
    const quantity = new Prisma.Decimal(movement.quantity);
    const balanceAfter = new Prisma.Decimal(movement.balanceAfter);
    if (balanceAfter.lte(0)) return ZERO;
    if (quantity.lt(0)) {
      share = share.times(balanceAfter).div(balanceAfter.minus(quantity));
    }
  }
  return share;
}

/** onHandShare rounded to 6 decimals: ONLY for PurchaseCostAllocation.onHandShare (display). */
export const displayShare = (share: Decimal): Decimal =>
  share.toDecimalPlaces(6, Prisma.Decimal.ROUND_HALF_UP);

/**
 * A line's share split in two: the part on the goods still in the
 * warehouse (raises their average, 1104) and the rest (the goods already
 * sold or gone, 5101).
 *   stockCost = m2(landedCost x share), cogsCost = landedCost - stockCost
 * e.g. 60 x 0.75 -> 45.00 / 15.00; 190 x 0.25 -> 47.50 / 142.50.
 */
export function splitCost(
  landedCost: Decimal,
  share: Decimal,
): { stockCost: Decimal; cogsCost: Decimal } {
  const stockCost = m2(landedCost.times(share));
  return { stockCost, cogsCost: landedCost.minus(stockCost) };
}
