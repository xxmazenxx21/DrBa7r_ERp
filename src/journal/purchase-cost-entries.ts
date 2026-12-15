import { Prisma } from '../../generated/prisma/client.js';
import { JournalSource } from '../../generated/prisma/enums.js';
import { SystemAccount } from '../utils/accounting/system-accounts';
import { differenceLine } from './document-entries';
import type { JournalLineInput, RecordEntryInput } from './journal.service';

/**
 * The automatic entry of مصاريف الشراء LC (Week 10 Task 3). PURE, like
 * document-entries.ts / fleet-entries.ts: JournalService loads the STORED
 * document (its header, its allocations' cogsCost, its LANDED_COST
 * movements) inside the transaction and calls it. It never recomputes a
 * share or an average: the numbers come from what posting already saved.
 * Base currency, no tax (decision 12).
 */

const ZERO = new Prisma.Decimal(0);

export interface PurchaseCostEntryData {
  id: string;
  code: string; // LC-2026-000001
  date: Date; // costDate
  branchId: string; // the document's (= the invoice's)
  warehouseId: string; // the document's (= the invoice's)
  invoiceCode: string; // PI-2026-000002
  payeeName: string; // the supplier's name, or the cash account's
  cashAccountId: string | null; // exactly one of
  supplierId: string | null; //    these two
  totalAmount: Prisma.Decimal;
  /** The LANDED_COST movements of the document (totalCost > 0, base currency). */
  movements: { totalCost: Prisma.Decimal }[];
  /** The cogsCost of every allocation (null = 0). */
  allocations: { cogsCost: Prisma.Decimal | null }[];
  userId: string;
}

/**
 * مصاريف شراء LC:
 *   1 INVENTORY (1104)          debit   sum(totalCost) of its LANDED_COST
 *                                       movements (Week 4 rule 7), warehouseId
 *   2 COGS (5101)               debit   sum(cogsCost) of its allocations
 *   3 cashAccountId             credit  totalAmount (paid), or
 *     SUPPLIERS (2101)          credit  totalAmount (on credit, supplierId)
 *   4 INVENTORY_VARIANCE (5102)         whatever balances 1 - 3 (always 0:
 *                                       stockCost + cogsCost = landedCost and
 *                                       the shares add up to totalAmount; a
 *                                       0 line is dropped by record())
 * Description: "مصاريف شراء LC-2026-000001 - PI-2026-000002 - شركة السريع للشحن".
 * entryDate = costDate, branchId = the document's, sourceType LC (sourceKey
 * "LC:<id>"). A line with amount 0 (no stock left: 1 is 0; nothing sold:
 * 2 is 0) is dropped by record().
 * e.g. LC-1 (150 on credit, before any sale): 1104 Dr 150 / 2101 Cr 150;
 *      LC-2 (250 cash, after the sale): 1104 Dr 92.50 / 5101 Dr 157.50 / 1101 Cr 250.
 */
export function buildPurchaseCostEntry(
  x: PurchaseCostEntryData,
): RecordEntryInput {
  const description =
    `مصاريف شراء ${x.code} - ${x.invoiceCode} - ${x.payeeName}`.slice(0, 500);
  const stock = x.movements.reduce((s, m) => s.plus(m.totalCost), ZERO);
  const cogs = x.allocations.reduce((s, a) => s.plus(a.cogsCost ?? ZERO), ZERO);
  const main: JournalLineInput[] = [
    {
      account: SystemAccount.INVENTORY,
      debit: stock,
      warehouseId: x.warehouseId,
      description,
    },
    {
      account: SystemAccount.COGS,
      debit: cogs,
      description: `نصيب البضاعة المباعة ${x.code}`,
    },
    {
      ...(x.cashAccountId
        ? { account: x.cashAccountId }
        : { account: SystemAccount.SUPPLIERS, supplierId: x.supplierId }),
      credit: x.totalAmount,
      description,
    },
  ];
  return {
    entryDate: x.date,
    description,
    sourceType: JournalSource.LC,
    sourceId: x.id,
    sourceCode: x.code,
    branchId: x.branchId,
    userId: x.userId,
    lines: [...main, differenceLine(main, `فرق مصاريف شراء ${x.code}`)],
  };
}
