import { Prisma } from '../../generated/prisma/client.js';
import { PurchaseCostType } from '../../generated/prisma/enums.js';
import { money } from '../journal/balances';

/**
 * Week 10 Task 4: the numbers of GET /purchase-costs/summary (تقرير مصاريف
 * الشراء). PURE: PurchaseCostsService.summary() reads the POSTED purchase
 * costs, this file adds them up (doc/week10/landed-cost.txt, "The summary").
 */

type Decimal = Prisma.Decimal;
const ZERO = new Prisma.Decimal(0);

/** A POSTED purchase cost, as the summary reads it. */
export interface SummaryCost {
  totalAmount: Decimal;
  lines: { type: PurchaseCostType; amount: Decimal }[];
  allocations: { stockCost: Decimal | null; cogsCost: Decimal | null }[];
  purchaseInvoice: { id: string; code: string; supplier: { name: string } };
}

/**
 * count, the 3 totals (totalAmount = stockCost + cogsCost as they were
 * POSTED), byType in the enum order (only the types that have an amount) and
 * byInvoice, one row per purchase invoice, by its code. Amounts: 2 decimals.
 */
export function summarizeCosts(costs: SummaryCost[]) {
  let totalAmount = ZERO;
  let stockCost = ZERO;
  let cogsCost = ZERO;
  const types = new Map<PurchaseCostType, Decimal>();
  const invoices = new Map<
    string,
    { code: string; supplierName: string; amount: Decimal }
  >();

  for (const cost of costs) {
    totalAmount = totalAmount.plus(cost.totalAmount);
    for (const row of cost.allocations) {
      stockCost = stockCost.plus(row.stockCost ?? ZERO);
      cogsCost = cogsCost.plus(row.cogsCost ?? ZERO);
    }
    for (const { type, amount } of cost.lines) {
      types.set(type, (types.get(type) ?? ZERO).plus(amount));
    }
    const { id, code, supplier } = cost.purchaseInvoice;
    invoices.set(id, {
      code,
      supplierName: supplier.name,
      amount: (invoices.get(id)?.amount ?? ZERO).plus(cost.totalAmount),
    });
  }

  return {
    count: costs.length,
    totalAmount: money(totalAmount),
    stockCost: money(stockCost),
    cogsCost: money(cogsCost),
    byType: Object.values(PurchaseCostType)
      .map((type) => ({ type, amount: types.get(type) ?? ZERO }))
      .filter((row) => !row.amount.isZero())
      .map((row) => ({ type: row.type, amount: money(row.amount) })),
    byInvoice: [...invoices]
      .map(([purchaseInvoiceId, row]) => ({
        purchaseInvoiceId,
        code: row.code,
        supplierName: row.supplierName,
        amount: money(row.amount),
      }))
      .sort((a, b) => a.code.localeCompare(b.code)),
  };
}
