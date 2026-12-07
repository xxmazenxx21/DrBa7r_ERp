import { Prisma } from '../../generated/prisma/client.js';
import { daysBetween } from './expiry-allocation';

type Decimal = Prisma.Decimal;
const ZERO = new Prisma.Decimal(0);

/**
 * The aging of ONE party (أعمار الديون, Week 6 Task 7, decision 12). Pure:
 * no DB, unit-tested in aging-allocation.spec.ts.
 *
 * Input = the net of every journal entry of the party on its control account
 * (customer: debit - credit on 1103, supplier: credit - debit on 2101):
 *   amount > 0  a DEBT (an invoice, an opening balance ...) dated `date` =
 *               the invoice's dueDate if it has one, else the entry date;
 *               `invoiceId` = the invoice it is (SI / PI), else null
 *   amount < 0  a PAYMENT (a voucher, a return ...); `settles` = the invoice a
 *               return belongs to (SR salesInvoiceId / PR purchaseInvoiceId)
 * The settling:
 *   1. a return first settles ITS OWN invoice (as much as is left of it);
 *   2. everything else (and what a return has left) settles the OLDEST
 *      debts first: by date, then reference (FIFO);
 *   3. what is still left of a debt goes to its bucket by age = asOf - its
 *      date in days: 0-30 (a date after asOf too), 31-60, 61-90, over 90;
 *   4. payments bigger than the debts -> advance (مدفوع مقدم).
 * balance = the buckets - advance (= the party's balance up to asOf).
 */
export interface AgingItem {
  ref: string; // the reference shown: the entry's sourceCode (else its code)
  date: Date; // @db.Date: the debt date (dueDate or entry date) / the entry date
  amount: Decimal; // + debt, - payment (never 0: dropped by the caller)
  invoiceId?: string | null; // a debt: the invoice it is
  settles?: string | null; // a payment: the invoice it settles first (a return)
}

export interface AgingResult {
  balance: Decimal;
  d0_30: Decimal;
  d31_60: Decimal;
  d61_90: Decimal;
  over90: Decimal;
  advance: Decimal;
  oldestDocument: string | null; // the oldest debt with something left
  oldestDays: number | null; // its age in days
}

export function ageParty(items: AgingItem[], asOf: Date): AgingResult {
  const debts = items
    .filter((i) => i.amount.gt(0))
    .map((i) => ({ ...i, rest: i.amount }))
    .sort(
      (a, b) =>
        a.date.getTime() - b.date.getTime() || a.ref.localeCompare(b.ref),
    );
  let pool = ZERO; // what the payments have left for the FIFO step
  for (const p of items.filter((i) => i.amount.lt(0))) {
    let credit = p.amount.neg();
    const own = p.settles
      ? debts.find((d) => d.invoiceId === p.settles && d.rest.gt(0))
      : undefined;
    if (own) {
      const used = Prisma.Decimal.min(credit, own.rest);
      own.rest = own.rest.minus(used);
      credit = credit.minus(used);
    }
    pool = pool.plus(credit);
  }
  for (const d of debts) {
    if (pool.lte(0)) break;
    const used = Prisma.Decimal.min(pool, d.rest);
    d.rest = d.rest.minus(used);
    pool = pool.minus(used);
  }

  const result: AgingResult = {
    balance: ZERO,
    d0_30: ZERO,
    d31_60: ZERO,
    d61_90: ZERO,
    over90: ZERO,
    advance: pool,
    oldestDocument: null,
    oldestDays: null,
  };
  for (const d of debts) {
    if (d.rest.lte(0)) continue;
    const days = daysBetween(d.date, asOf);
    const bucket =
      days <= 30
        ? 'd0_30'
        : days <= 60
          ? 'd31_60'
          : days <= 90
            ? 'd61_90'
            : 'over90';
    result[bucket] = result[bucket].plus(d.rest);
    if (result.oldestDocument === null) {
      result.oldestDocument = d.ref;
      result.oldestDays = days;
    }
  }
  result.balance = result.d0_30
    .plus(result.d31_60)
    .plus(result.d61_90)
    .plus(result.over90)
    .minus(result.advance);
  return result;
}
