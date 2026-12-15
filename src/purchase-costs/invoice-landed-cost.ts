import { Prisma } from '../../generated/prisma/client.js';
import { DocumentStatus, ItemType } from '../../generated/prisma/enums.js';
import { money } from '../journal/balances';

/**
 * Week 10 Task 4: the landed cost (التكلفة الواصلة) shown on ONE purchase
 * invoice. PURE: PurchaseInvoicesService reads the POSTED purchase costs of
 * the invoice, this file adds the 3 fields to the answer. Computed on every
 * read, never stored (doc/week10/landed-cost.txt, "On the invoice").
 */

type Decimal = Prisma.Decimal;
const ZERO = new Prisma.Decimal(0);

/** A purchase invoice as withLandedCost() needs it (the detail answer). */
interface InvoiceWithLines {
  status: DocumentStatus;
  lines: {
    id: string;
    baseQuantity: Decimal;
    stockUnitCost: Decimal;
    product: { itemType: ItemType };
  }[];
}

/** A POSTED purchase cost of the invoice: its total and its allocation rows. */
export interface PostedCost {
  totalAmount: Decimal;
  allocations: { purchaseInvoiceLineId: string; landedCost: Decimal }[];
}

/**
 * The landed cost of ONE piece (التكلفة الواصلة للقطعة):
 *   q4(stockUnitCost + landedCost / baseQuantity)
 * e.g. paste 20 + 60 / 12 = 25; electric 380 + 190 / 2 = 475.
 * A number to SHOW: what a piece of THIS invoice cost until it entered the
 * warehouse. It is not the average (a sale takes the average).
 */
export function landedUnitCost(
  stockUnitCost: Decimal,
  landedCost: Decimal,
  baseQuantity: Decimal,
): Decimal {
  return stockUnitCost
    .plus(landedCost.div(baseQuantity))
    .toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);
}

/**
 * The answer of ONE invoice + (never stored):
 *   landedCost             the sum of the POSTED costs' totalAmount ("0.00" when none)
 *   lines[].landedCost     the sum of the line's allocations ("0.00": none, or a SERVICE)
 *   lines[].landedUnitCost landedUnitCost() for a STOCK line of a POSTED / CANCELLED
 *                          invoice; null for a SERVICE line and for a DRAFT invoice
 *                          (its stockUnitCost is not known before the post)
 * All 3 are in COST_FIELDS: the interceptor hides them without cost.view.
 */
export function withLandedCost<T extends InvoiceWithLines>(
  invoice: T,
  costs: PostedCost[],
) {
  const byLine = new Map<string, Decimal>();
  for (const { allocations } of costs) {
    for (const { purchaseInvoiceLineId: id, landedCost } of allocations) {
      byLine.set(id, (byLine.get(id) ?? ZERO).plus(landedCost));
    }
  }
  const lines = invoice.lines as T['lines'][number][];
  return {
    ...invoice,
    landedCost: money(
      costs.reduce((sum, cost) => sum.plus(cost.totalAmount), ZERO),
    ),
    lines: lines.map((line) => {
      const landedCost = byLine.get(line.id) ?? ZERO;
      const inStock =
        invoice.status !== DocumentStatus.DRAFT &&
        line.product.itemType !== ItemType.SERVICE;
      return {
        ...line,
        landedCost: money(landedCost),
        landedUnitCost: inStock
          ? landedUnitCost(line.stockUnitCost, landedCost, line.baseQuantity)
          : null,
      };
    }),
  };
}
