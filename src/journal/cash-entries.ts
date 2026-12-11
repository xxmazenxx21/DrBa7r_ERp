import { Prisma } from '../../generated/prisma/client.js';
import { JournalSource } from '../../generated/prisma/enums.js';
import { SystemAccount } from '../utils/accounting/system-accounts';
import type { JournalLineInput, RecordEntryInput } from './journal.service';

/**
 * The automatic entry of a cash transfer (تحويل النقدية CT, Week 8 Task 1).
 * PURE, like voucher-entries.ts / fleet-entries.ts: JournalService loads the
 * stored transfer inside the transaction (at posting, in the backfill and in
 * the integrity check) and calls it. Base currency, no exchange rate.
 */

export interface CashTransferEntryData {
  id: string;
  code: string;
  date: Date; // transferDate
  branchId: string;
  fromAccountId: string;
  fromName: string; // the account's name, for the description
  toAccountId: string;
  toName: string;
  amount: Prisma.Decimal; // > 0: what reaches "to"
  feeAmount: Prisma.Decimal; // >= 0: the bank's fee, paid by "from" on top
  userId: string;
}

/**
 * تحويل نقدية CT:
 *   1 toAccountId            debit   amount
 *   2 BANK_CHARGES (5207)    debit   feeAmount            (only when > 0)
 *   3 fromAccountId          credit  amount + feeAmount
 * Description: "تحويل نقدية CT-2026-000001 من الخزنة الرئيسية إلى بنك مصر".
 * entryDate = transferDate; branchId (entry and lines) = the transfer's;
 * sourceType CT (sourceKey "CT:<id>").
 */
export function buildCashTransferEntry(
  t: CashTransferEntryData,
): RecordEntryInput {
  const description = `تحويل نقدية ${t.code} من ${t.fromName} إلى ${t.toName}`;
  const lineText = description.slice(0, 250); // JournalLine.description
  const lines: JournalLineInput[] = [
    { account: t.toAccountId, debit: t.amount, description: lineText },
  ];
  if (t.feeAmount.gt(0)) {
    lines.push({
      account: SystemAccount.BANK_CHARGES,
      debit: t.feeAmount,
      description: lineText,
    });
  }
  lines.push({
    account: t.fromAccountId,
    credit: t.amount.plus(t.feeAmount),
    description: lineText,
  });
  return {
    entryDate: t.date,
    description: description.slice(0, 500),
    sourceType: JournalSource.CT,
    sourceId: t.id,
    sourceCode: t.code,
    branchId: t.branchId,
    userId: t.userId,
    lines,
  };
}
