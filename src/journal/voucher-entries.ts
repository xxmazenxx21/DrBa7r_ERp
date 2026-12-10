import { Prisma } from '../../generated/prisma/client.js';
import {
  JournalSource,
  VoucherPartyType,
  VoucherType,
} from '../../generated/prisma/enums.js';
import { SystemAccount } from '../utils/accounting/system-accounts';
import type { JournalLineInput, RecordEntryInput } from './journal.service';

/**
 * The automatic entry of a receipt / payment voucher (Week 4 Task 7).
 * PURE, like document-entries.ts / stock-entries.ts: JournalService loads the
 * stored voucher inside the transaction (at posting, and in the backfill of
 * Task 6) and calls it. The amount is stored in the base currency
 * (decision 14), so there is no exchange rate.
 */

export interface VoucherEntryData {
  id: string;
  code: string;
  voucherType: VoucherType;
  date: Date; // voucherDate
  branchId: string;
  cashAccountId: string;
  partyType: VoucherPartyType;
  customerId: string | null;
  supplierId: string | null;
  accountId: string | null;
  employeeId: string | null;
  partyName: string; // the customer's / supplier's / account's / employee's name
  amount: Prisma.Decimal;
  notes: string | null;
  userId: string;
}

/**
 * سند قبض RV (money in):   1 cash box (cashAccountId)  debit  amount
 *                          2 the party                 credit amount
 * سند صرف PV (money out):  1 the party                 debit  amount
 *                          2 cash box                  credit amount
 * The party line: CUSTOMER -> CUSTOMERS (1103) + customerId, SUPPLIER ->
 * SUPPLIERS (2101) + supplierId, ACCOUNT -> accountId, EMPLOYEE ->
 * EMPLOYEE_RECEIVABLES (1107) + employeeId (Week 7 Task 2: PV = an advance to
 * the employee, RV = he paid it back).
 * Description: "سند قبض RV-2026-000001 - صيدلية الشفاء" (the voucher's notes
 * instead of the party name when it has notes). entryDate = voucherDate,
 * branchId = the voucher's; sourceType RV / PV (sourceKey "RV:<id>").
 */
export function buildVoucherEntry(v: VoucherEntryData): RecordEntryInput {
  const receipt = v.voucherType === VoucherType.RECEIPT;
  const label = `${receipt ? 'سند قبض' : 'سند صرف'} ${v.code}`;
  const description = `${label} - ${v.notes ?? v.partyName}`;
  const lineText = description.slice(0, 250);

  const party: JournalLineInput =
    v.partyType === VoucherPartyType.CUSTOMER
      ? { account: SystemAccount.CUSTOMERS, customerId: v.customerId }
      : v.partyType === VoucherPartyType.SUPPLIER
        ? { account: SystemAccount.SUPPLIERS, supplierId: v.supplierId }
        : v.partyType === VoucherPartyType.EMPLOYEE
          ? {
              account: SystemAccount.EMPLOYEE_RECEIVABLES,
              employeeId: v.employeeId,
            }
          : { account: v.accountId! };
  const cash: JournalLineInput = { account: v.cashAccountId };

  return {
    entryDate: v.date,
    description: description.slice(0, 500),
    sourceType: receipt ? JournalSource.RV : JournalSource.PV,
    sourceId: v.id,
    sourceCode: v.code,
    branchId: v.branchId,
    userId: v.userId,
    lines: receipt
      ? [
          { ...cash, debit: v.amount, description: lineText },
          { ...party, credit: v.amount, description: lineText },
        ]
      : [
          { ...party, debit: v.amount, description: lineText },
          { ...cash, credit: v.amount, description: lineText },
        ],
  };
}
