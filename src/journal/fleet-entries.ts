import { Prisma } from '../../generated/prisma/client.js';
import {
  JournalSource,
  VehicleExpenseType,
} from '../../generated/prisma/enums.js';
import { SystemAccount } from '../utils/accounting/system-accounts';
import type { RecordEntryInput } from './journal.service';

/**
 * The automatic entries of the fleet (الأسطول, Week 7). PURE, like
 * document-entries.ts / voucher-entries.ts: JournalService loads the stored
 * document inside the transaction (at posting, in the backfill and in the
 * integrity check) and calls them. Base currency, no tax (decision 9).
 */

/** نوع المصروف -> its expense account. */
const EXPENSE_ACCOUNT: Record<VehicleExpenseType, SystemAccount> = {
  [VehicleExpenseType.FUEL]: SystemAccount.FLEET_FUEL, // 5202
  [VehicleExpenseType.MAINTENANCE]: SystemAccount.FLEET_MAINTENANCE, // 5203
  [VehicleExpenseType.LICENSE_INSURANCE]: SystemAccount.FLEET_LICENSES, // 5204
  [VehicleExpenseType.TOLLS]: SystemAccount.FLEET_OTHER, // 5205
  [VehicleExpenseType.FINES]: SystemAccount.FLEET_OTHER, // 5205
  [VehicleExpenseType.OTHER]: SystemAccount.FLEET_OTHER, // 5205
};

/** نوع المصروف -> its name in the entry's description (البيان). */
const EXPENSE_LABEL: Record<VehicleExpenseType, string> = {
  [VehicleExpenseType.FUEL]: 'بنزين',
  [VehicleExpenseType.MAINTENANCE]: 'صيانة',
  [VehicleExpenseType.LICENSE_INSURANCE]: 'رخص وتأمين',
  [VehicleExpenseType.TOLLS]: 'كارتة ومواقف',
  [VehicleExpenseType.FINES]: 'مخالفات',
  [VehicleExpenseType.OTHER]: 'أخرى',
};

export interface VehicleExpenseEntryData {
  id: string;
  code: string;
  date: Date; // expenseDate
  branchId: string;
  vehicleId: string;
  plateNumber: string; // the vehicle's
  type: VehicleExpenseType;
  amount: Prisma.Decimal;
  cashAccountId: string | null; // exactly one of
  supplierId: string | null; //    these two
  userId: string;
}

/**
 * مصروف عربية VX:
 *   1 the type's expense account   debit   amount   (vehicleId)
 *   2 cashAccountId                credit  amount   (paid), or
 *     SUPPLIERS (2101)             credit  amount   (on credit, supplierId)
 * Description: "مصروف عربية VX-2026-000001 - ن ص ر 1234 - بنزين".
 * entryDate = expenseDate, branchId (entry and lines) = the expense's,
 * sourceType VX (sourceKey "VX:<id>"). vehicleId is on line 1 only (rule 3).
 */
export function buildVehicleExpenseEntry(
  x: VehicleExpenseEntryData,
): RecordEntryInput {
  const description = `مصروف عربية ${x.code} - ${x.plateNumber} - ${EXPENSE_LABEL[x.type]}`;
  return {
    entryDate: x.date,
    description,
    sourceType: JournalSource.VX,
    sourceId: x.id,
    sourceCode: x.code,
    branchId: x.branchId,
    userId: x.userId,
    lines: [
      {
        account: EXPENSE_ACCOUNT[x.type],
        debit: x.amount,
        vehicleId: x.vehicleId,
        description,
      },
      {
        ...(x.cashAccountId
          ? { account: x.cashAccountId }
          : { account: SystemAccount.SUPPLIERS, supplierId: x.supplierId }),
        credit: x.amount,
        description,
      },
    ],
  };
}
