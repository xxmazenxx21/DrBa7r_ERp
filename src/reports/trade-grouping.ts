import { Prisma } from '../../generated/prisma/client.js';
import { toBase } from '../journal/document-entries';
import { taxBreakdown } from '../utils/document/document-tax';
import { spreadByWeight } from './report-query';

/**
 * The grouping of the sales / purchases reports (Week 6 Task 4), PURE (no
 * database): the service loads the documents with their lines, this file
 * spreads and groups them. Unit tests: trade-grouping.spec.ts.
 *
 * Per document (decision 4 / rule 4, the same numbers as its entry):
 *   net = toBase(subTotal - discountValue, rate), tax = toBase(taxValue, rate)
 *   (rate = the invoice's exchangeRate; a return = its invoice's, see
 *   returnRate()). The net is spread over ALL the document's lines with
 *   spreadByWeight() by lineTotal (decision 6: the last line takes the
 *   rounding), so the lines of a document always add up to its entry.
 *   The tax (Week 9 Task 4, decision 9): a document whose lines all have the
 *   SAME rate -> exactly the same spread by lineTotal over all its lines (the
 *   old numbers). Lines with different rates -> spreadTax(): the tax goes to
 *   the lines of each rate group only (a 0% line gets 0), and the lines
 *   still add up to toBase(taxValue).
 * Then every line goes to its group (its product / category, the document's
 * party / branch / user / day / month); a product / category filter keeps
 * only the matching lines AFTER the spread (the totals are then those
 * items'). lineCost and baseQuantity are taken as stored (the cost is in the
 * base currency already).
 */

type Decimal = Prisma.Decimal;
const ZERO = new Prisma.Decimal(0);

/** A named thing a line can be grouped by. */
export interface Named {
  id: string;
  code: string | null;
  name: string | null;
}

/** One document line as the grouping needs it. */
export interface TradeLine {
  lineTotal: Decimal; // in the document currency: the weight of the spread
  taxPercent: Decimal; // the line's own rate (Week 9: a snapshot)
  baseQuantity: Decimal; // in the primary unit
  lineCost: Decimal; // base currency (0 for purchases: not used)
  product: Named;
  category: Named;
}

/** One POSTED invoice or return with all its lines. */
export interface TradeDoc {
  id: string;
  isReturn: boolean;
  date: Date; // invoiceDate / returnDate (@db.Date)
  rate: Decimal; // invoice exchangeRate, a return: returnRate(its invoice)
  subTotal: Decimal;
  discountValue: Decimal;
  taxValue: Decimal;
  party: Named; // customer / supplier
  branch: Named;
  user: Named; // who created the document (a return: who created the return)
  lines: TradeLine[]; // ALL its lines, in a fixed order
}

export const SALES_GROUP_BY = [
  'product',
  'category',
  'customer',
  'user',
  'branch',
  'day',
  'month',
] as const;
export const PURCHASES_GROUP_BY = [
  'product',
  'category',
  'supplier',
  'branch',
  'day',
  'month',
] as const;
export type TradeGroupBy =
  (typeof SALES_GROUP_BY)[number] | (typeof PURCHASES_GROUP_BY)[number];

/** A line after the spread: its share of the document's net and tax. */
export interface SpreadLine extends TradeLine {
  amount: Decimal; // base currency, before tax
  tax: Decimal; // base currency
}

/** The lines of a document with their share of its net / tax (decision 6). */
export function spreadDoc(doc: TradeDoc): SpreadLine[] {
  const weights = doc.lines.map((l) => l.lineTotal);
  const amounts = spreadByWeight(
    toBase(doc.subTotal.minus(doc.discountValue), doc.rate),
    weights,
  );
  const taxes = spreadTax(doc);
  return doc.lines.map((l, i) => ({ ...l, amount: amounts[i], tax: taxes[i] }));
}

/** true when every line of the document has the same rate (14 = "14.00"). */
const oneRate = (lines: TradeLine[]) =>
  lines.every((l) => l.taxPercent.equals(lines[0].taxPercent));

/**
 * The tax of every line (in the document's line order), base currency
 * (Week 9 Task 4, decision 9):
 *   - ONE rate on all the lines: toBase(taxValue) spread over all the lines
 *     by lineTotal: exactly the numbers before Week 9;
 *   - different rates: the document's taxBreakdown() (its rate groups,
 *     ascending, in the document currency); toBase(taxValue) is spread over
 *     the groups by their taxValue, then each group's share over its OWN
 *     lines by lineTotal (spreadByWeight both times, the last takes the
 *     rest). A 0% group's taxValue is 0, so its lines get 0; the parts still
 *     add up to toBase(taxValue), the entry's 2102 / 1105.
 * @example brush 180 @14, paste 140 @14, electric 650 @0, fee 150 @0, net
 *   1064, tax 42.56: groups 0% (tax 0.00), 14% (42.56) -> brush 23.94,
 *   paste 18.62, electric 0.00, fee 0.00
 */
export function spreadTax(doc: TradeDoc): Decimal[] {
  const total = toBase(doc.taxValue, doc.rate);
  const lines = doc.lines;
  if (lines.length === 0) return [];
  if (oneRate(lines)) {
    return spreadByWeight(
      total,
      lines.map((l) => l.lineTotal),
    );
  }
  const groups = taxBreakdown(lines, doc.subTotal, doc.discountValue);
  const groupTax = spreadByWeight(
    total,
    groups.map((g) => g.taxValue),
  );
  const taxes: Decimal[] = lines.map(() => ZERO);
  groups.forEach((group, g) => {
    const mine = lines
      .map((l, i) => ({ l, i }))
      .filter(({ l }) => l.taxPercent.equals(group.taxPercent));
    const parts = spreadByWeight(
      groupTax[g],
      mine.map(({ l }) => l.lineTotal),
    );
    mine.forEach(({ i }, k) => (taxes[i] = parts[k]));
  });
  return taxes;
}

/** The running sums of one row (or of the totals). */
export interface TradeSums {
  invoices: Set<string>; // distinct document ids
  returns: Set<string>;
  quantity: Decimal; // in - out: sold - returned / bought - returned
  invoicesQuantity: Decimal; // the invoices only (the scrap rate's soldQty, Week 8)
  invoicesAmount: Decimal;
  returnsAmount: Decimal;
  invoicesTax: Decimal;
  returnsTax: Decimal;
  invoicesCost: Decimal;
  returnsCost: Decimal;
}

export interface TradeRow extends TradeSums {
  key: string; // the id, or "2026-11-30" (day) / "2026-11" (month)
  code: string | null;
  name: string | null;
}

/** Sums with nothing in them (also the Dashboard's empty day). */
export const emptySums = (): TradeSums => ({
  invoices: new Set(),
  returns: new Set(),
  quantity: ZERO,
  invoicesQuantity: ZERO,
  invoicesAmount: ZERO,
  returnsAmount: ZERO,
  invoicesTax: ZERO,
  returnsTax: ZERO,
  invoicesCost: ZERO,
  returnsCost: ZERO,
});

/** The group of one line. */
function groupOf(groupBy: TradeGroupBy, doc: TradeDoc, line: TradeLine) {
  const day = doc.date.toISOString().slice(0, 10);
  switch (groupBy) {
    case 'product':
      return line.product;
    case 'category':
      return line.category;
    case 'customer':
    case 'supplier':
      return doc.party;
    case 'user':
      return doc.user;
    case 'branch':
      return doc.branch;
    case 'day':
      return { id: day, code: null, name: day };
    case 'month':
      return { id: day.slice(0, 7), code: null, name: day.slice(0, 7) };
  }
}

function addLine(sums: TradeSums, doc: TradeDoc, line: SpreadLine): void {
  if (doc.isReturn) {
    sums.returns.add(doc.id);
    sums.quantity = sums.quantity.minus(line.baseQuantity);
    sums.returnsAmount = sums.returnsAmount.plus(line.amount);
    sums.returnsTax = sums.returnsTax.plus(line.tax);
    sums.returnsCost = sums.returnsCost.plus(line.lineCost);
  } else {
    sums.invoices.add(doc.id);
    sums.quantity = sums.quantity.plus(line.baseQuantity);
    sums.invoicesQuantity = sums.invoicesQuantity.plus(line.baseQuantity);
    sums.invoicesAmount = sums.invoicesAmount.plus(line.amount);
    sums.invoicesTax = sums.invoicesTax.plus(line.tax);
    sums.invoicesCost = sums.invoicesCost.plus(line.lineCost);
  }
}

/** net = invoices - returns of a row / the totals. */
export const netOf = (s: TradeSums) => s.invoicesAmount.minus(s.returnsAmount);

/**
 * Groups the documents' lines. `keep` = the product / category filter (on
 * the lines, after the spread). Rows: day / month by date, the others by the
 * net amount (largest first; then by code / name for a stable order).
 */
export function groupTrade(
  docs: TradeDoc[],
  groupBy: TradeGroupBy,
  keep: (line: TradeLine) => boolean = () => true,
): { rows: TradeRow[]; totals: TradeSums } {
  const rows = new Map<string, TradeRow>();
  const totals = emptySums();
  for (const doc of docs) {
    for (const line of spreadDoc(doc)) {
      if (!keep(line)) continue;
      const g = groupOf(groupBy, doc, line);
      let row = rows.get(g.id);
      if (!row) {
        row = { key: g.id, code: g.code, name: g.name, ...emptySums() };
        rows.set(g.id, row);
      }
      addLine(row, doc, line);
      addLine(totals, doc, line);
    }
  }
  const byDate = groupBy === 'day' || groupBy === 'month';
  const sorted = [...rows.values()].sort((a, b) => {
    if (byDate) return a.key.localeCompare(b.key);
    const diff = netOf(b).comparedTo(netOf(a));
    if (diff !== 0) return diff;
    return (a.code ?? a.name ?? a.key).localeCompare(b.code ?? b.name ?? b.key);
  });
  return { rows: sorted, totals };
}
