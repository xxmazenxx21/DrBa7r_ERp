import { Prisma } from '../../generated/prisma/client.js';
import {
  JournalSource,
  VehicleExpenseType,
} from '../../generated/prisma/enums.js';
import { SystemAccount } from '../utils/accounting/system-accounts';
import type { JournalLineInput, RecordEntryInput } from './journal.service';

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

export interface VehicleDayEntryData {
  id: string;
  code: string;
  date: Date; // dayDate
  branchId: string;
  plateNumber: string; // the vehicle's
  custodyAccountId: string; // the vehicle's custody (عهدة العربية)
  cashAccountId: string; // the cash box that received: the day's, or the branch's
  driverId: string;
  driverName: string;
  expectedAmount: Prisma.Decimal; // the custody balance at closing (stored)
  handedAmount: Prisma.Decimal; // what the driver handed in
  cashShortage: Prisma.Decimal; // expected - handed (+ عجز / - زيادة); 0 on a negative custody
  goodsShortageAmount: Prisma.Decimal; // عجز بضاعة charged to the driver
  userId: string;
}

/**
 * يومية عربية VD, the settlement (قيد التسوية, the 8 rows of Week 7 Task 3):
 *   1 cashAccountId             debit   handedAmount         handed > 0
 *   2 the custody               credit  expectedAmount       expected > 0
 *   3 EMPLOYEE_RECEIVABLES 1107 debit   cashShortage         shortage (> 0), the driver
 *   4 CUSTODY_VARIANCE 5206     credit  -cashShortage        excess (< 0)
 *   5 the custody               debit   -expectedAmount      negative custody
 *   6 cashAccountId             credit  -expectedAmount      negative custody (paid back to the driver)
 *   7 EMPLOYEE_RECEIVABLES 1107 debit   goodsShortageAmount  > 0, the driver
 *   8 INVENTORY_VARIANCE 5102   credit  goodsShortageAmount  > 0
 * Built ONLY from the numbers stored on the day. No row (every amount 0) ->
 * no lines: JournalService writes no entry. Rows 7 and 8 move a loss the
 * stock count put on 5102 to the driver's account.
 * Description: "يومية عربية VD-2026-000001 - ن ص ر 1234 - سعيد محمود".
 */
export function buildVehicleDayEntry(d: VehicleDayEntryData): RecordEntryInput {
  const description = `يومية عربية ${d.code} - ${d.plateNumber} - ${d.driverName}`;
  const driver = {
    account: SystemAccount.EMPLOYEE_RECEIVABLES,
    employeeId: d.driverId,
  };
  const lines: JournalLineInput[] = [];
  if (d.handedAmount.gt(0)) {
    lines.push({
      account: d.cashAccountId,
      debit: d.handedAmount,
      description,
    });
  }
  if (d.expectedAmount.gt(0)) {
    lines.push({
      account: d.custodyAccountId,
      credit: d.expectedAmount,
      description,
    });
  }
  if (d.cashShortage.gt(0)) {
    lines.push({
      ...driver,
      debit: d.cashShortage,
      description: 'عجز نقدية',
    });
  }
  if (d.cashShortage.lt(0)) {
    lines.push({
      account: SystemAccount.CUSTODY_VARIANCE,
      credit: d.cashShortage.neg(),
      description: 'زيادة عهدة',
    });
  }
  if (d.expectedAmount.lt(0)) {
    lines.push(
      {
        account: d.custodyAccountId,
        debit: d.expectedAmount.neg(),
        description,
      },
      {
        account: d.cashAccountId,
        credit: d.expectedAmount.neg(),
        description: 'رد عهدة للسواق',
      },
    );
  }
  if (d.goodsShortageAmount.gt(0)) {
    lines.push(
      {
        ...driver,
        debit: d.goodsShortageAmount,
        description: 'عجز بضاعة',
      },
      {
        account: SystemAccount.INVENTORY_VARIANCE,
        credit: d.goodsShortageAmount,
        description: 'عجز بضاعة على السواق',
      },
    );
  }
  return {
    entryDate: d.date,
    description,
    sourceType: JournalSource.VD,
    sourceId: d.id,
    sourceCode: d.code,
    branchId: d.branchId,
    userId: d.userId,
    lines,
  };
}
