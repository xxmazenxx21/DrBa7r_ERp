import { Prisma } from '../../generated/prisma/client.js';
import { JournalSource } from '../../generated/prisma/enums.js';
import { SystemAccount } from '../utils/accounting/system-accounts';
import type { RecordEntryInput } from './journal.service';
import type { EntryWarehouse, StockEntryMovement } from './stock-entries';

/**
 * The automatic entries of the after-sales documents (Week 8): the scrap
 * note (إذن هالك SW, Task 2).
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
