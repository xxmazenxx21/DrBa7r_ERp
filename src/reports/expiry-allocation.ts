import { Prisma } from '../../generated/prisma/client.js';

/**
 * The ESTIMATED expiry of the stock (الصلاحية التقديرية, Week 6 Task 5),
 * PURE (unit tests: expiry-allocation.spec.ts). The stock rows have no
 * expiry date: only the purchase lines do. So we ASSUME the oldest goods were
 * sold first: the current quantity Q of an item is given to its POSTED
 * purchase lines that have an expiryDate, NEWEST first (invoiceDate desc,
 * then code desc), each taking min(what is left of Q, its baseQuantity).
 * Whatever is left (opening stock, a transfer, more than was bought with a
 * date) has an unknown expiry.
 *
 * e.g. 50 @ 2027-03-31 (older invoice) + 40 @ 2027-06-30 (newer), Q = 60
 *   -> 40 @ 2027-06-30 + 20 @ 2027-03-31, unknown 0.
 */

type Decimal = Prisma.Decimal;
const ZERO = new Prisma.Decimal(0);

/** A purchase line with an expiry date, as the allocation needs it. */
export interface ExpiryLot {
  expiryDate: Date; // @db.Date
  baseQuantity: Decimal; // in the primary unit
}

export interface ExpiryAllocation {
  lots: { expiryDate: Date; quantity: Decimal }[]; // newest first; one per date
  unknown: Decimal; // the rest of Q (0 when the purchases cover it)
}

/**
 * Gives `quantity` to `lots` (ALREADY ordered newest purchase first). Lots of
 * the same expiry date are merged; a lot that gets nothing is not listed.
 * quantity <= 0 -> no lot, unknown 0.
 */
export function allocateExpiry(
  quantity: Decimal,
  lots: ExpiryLot[],
): ExpiryAllocation {
  let rest = quantity.gt(0) ? quantity : ZERO;
  const byDate = new Map<number, { expiryDate: Date; quantity: Decimal }>();
  for (const lot of lots) {
    if (rest.lte(0)) break;
    const take = Prisma.Decimal.min(rest, lot.baseQuantity);
    if (take.lte(0)) continue;
    rest = rest.minus(take);
    const key = lot.expiryDate.getTime();
    const seen = byDate.get(key);
    if (seen) seen.quantity = seen.quantity.plus(take);
    else byDate.set(key, { expiryDate: lot.expiryDate, quantity: take });
  }
  return { lots: [...byDate.values()], unknown: rest };
}

/** Whole days from `from` to `to` (both @db.Date): negative = in the past. */
export function daysBetween(from: Date, to: Date): number {
  return Math.round((to.getTime() - from.getTime()) / 86_400_000);
}
