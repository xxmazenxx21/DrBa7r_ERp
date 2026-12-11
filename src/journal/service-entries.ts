import { Prisma } from '../../generated/prisma/client.js';
import { JournalSource } from '../../generated/prisma/enums.js';
import { SystemAccount } from '../utils/accounting/system-accounts';
import type { JournalLineInput, RecordEntryInput } from './journal.service';
import type { EntryWarehouse, StockEntryMovement } from './stock-entries';

/**
 * The automatic entries of the after-sales documents (Week 8): the scrap
 * note (إذن هالك SW, Task 2) and the maintenance order (أمر صيانة MO, Task 3).
 *
 * PURE, like stock-entries.ts: JournalService loads the stored document and
 * its stock movements inside the transaction (at posting, in the backfill and
 * in the integrity check) and calls them. The value is ALWAYS the movements'
 * totalCost (Week 4 rule 7), never recomputed.
 */

const ZERO = new Prisma.Decimal(0);

/** The value of goods that went OUT: sum(-totalCost) of their movements (stored negative). */
const valueOut = (movements: StockEntryMovement[]) =>
  movements.reduce((s, m) => s.minus(m.totalCost), ZERO);

// ------------------------------------------------------------ SW

export interface ScrapNoteEntryData {
  id: string;
  code: string;
  date: Date; // scrapDate
  branchId: string; // = the warehouse's branch
  warehouse: EntryWarehouse;
  movements: StockEntryMovement[]; // its SCRAP movements (negative)
  userId: string;
}

/**
 * إذن هالك SW (post):
 *   1 SCRAP_EXPENSE (5103)  debit   sum(-totalCost) of its SCRAP movements
 *   2 INVENTORY (1104)      credit  the same            (warehouseId)
 * Description: "إذن هالك SW-2026-000001 - تالف - فرع المعادي".
 * Goods of cost 0 -> every amount is 0 -> no entry. Cancel =
 * reverseDocument() (the SCRAP_CANCEL movements, at the same cost).
 */
export function buildScrapNoteEntry(doc: ScrapNoteEntryData): RecordEntryInput {
  const value = valueOut(doc.movements);
  const description = `إذن هالك ${doc.code} - ${doc.warehouse.name}`;
  const lineText = description.slice(0, 250); // JournalLine.description
  return {
    entryDate: doc.date,
    description: description.slice(0, 500),
    sourceType: JournalSource.SW,
    sourceId: doc.id,
    sourceCode: doc.code,
    branchId: doc.branchId,
    userId: doc.userId,
    lines: [
      {
        account: SystemAccount.SCRAP_EXPENSE,
        debit: value,
        description: lineText,
      },
      {
        account: SystemAccount.INVENTORY,
        credit: value,
        warehouseId: doc.warehouse.id,
        description: lineText,
      },
    ],
  };
}

// ------------------------------------------------------------ MO

export interface MaintenanceEntryData {
  id: string;
  code: string;
  date: Date; // deliveredDate
  branchId: string;
  customerName: string;
  productName: string;
  movements: (StockEntryMovement & { warehouseId: string })[]; // its MAINTENANCE movements (negative)
  userId: string;
}

/**
 * أمر صيانة MO, at the delivery (the spare parts given under the warranty):
 *   1 WARRANTY_EXPENSE (5104)  debit   sum(-totalCost) of all its MAINTENANCE movements
 *   2 INVENTORY (1104)         credit  the value of the parts of one warehouse
 *                                      (warehouseId): one line per warehouse
 * No customerId on 5104: it belongs on 1103 only (Week 4); the customer is
 * known from the order (sourceId) and is in the description:
 * "صيانة في الضمان MO-2026-000001 - سوبر ماركت النور - فرشة كهربائية".
 * An order without parts has no movement -> every amount is 0 -> no entry.
 * Cancel = reverseDocument() (the MAINTENANCE_CANCEL movements, the same cost).
 */
export function buildMaintenanceEntry(
  doc: MaintenanceEntryData,
): RecordEntryInput {
  const description = `صيانة في الضمان ${doc.code} - ${doc.customerName} - ${doc.productName}`;
  const lineText = description.slice(0, 250); // JournalLine.description
  const byWarehouse = new Map<string, StockEntryMovement[]>();
  for (const m of doc.movements) {
    byWarehouse.set(m.warehouseId, [
      ...(byWarehouse.get(m.warehouseId) ?? []),
      m,
    ]);
  }
  return {
    entryDate: doc.date,
    description: description.slice(0, 500),
    sourceType: JournalSource.MO,
    sourceId: doc.id,
    sourceCode: doc.code,
    branchId: doc.branchId,
    userId: doc.userId,
    lines: [
      {
        account: SystemAccount.WARRANTY_EXPENSE,
        debit: valueOut(doc.movements),
        description: lineText,
      },
      ...[...byWarehouse].map(([warehouseId, movements]): JournalLineInput => ({
        account: SystemAccount.INVENTORY,
        credit: valueOut(movements),
        warehouseId,
        description: lineText,
      })),
    ],
  };
}
