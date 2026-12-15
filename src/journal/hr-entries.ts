import { Prisma } from '../../generated/prisma/client.js';
import { JournalSource } from '../../generated/prisma/enums.js';
import { SystemAccount } from '../utils/accounting/system-accounts';
import type { RecordEntryInput } from './journal.service';

/**
 * The automatic entries of HR (الموارد البشرية, Week 11): the employee
 * advance EA (and the payroll PY, Prompt 2). PURE, like cash-entries.ts:
 * JournalService loads the stored document inside the transaction (at posting
 * and in the integrity check) and calls it. Base currency, no exchange rate.
 */

export interface EmployeeAdvanceEntryData {
  id: string;
  code: string;
  date: Date; // advanceDate
  branchId: string;
  employeeId: string;
  employeeName: string; // for the description
  cashAccountId: string;
  amount: Prisma.Decimal; // > 0
  userId: string;
}

/**
 * سلفة موظف EA:
 *   1 EMPLOYEE_RECEIVABLES (1107)   debit   amount   (employeeId)
 *   2 cashAccountId                 credit  amount
 * Description: "سلفة EA-2026-000001 - أحمد سمير". entryDate = advanceDate;
 * branchId (entry and lines) = the advance's; sourceType EA (sourceKey "EA:<id>").
 */
export function buildEmployeeAdvanceEntry(
  a: EmployeeAdvanceEntryData,
): RecordEntryInput {
  const description = `سلفة ${a.code} - ${a.employeeName}`;
  const lineText = description.slice(0, 250); // JournalLine.description
  return {
    entryDate: a.date,
    description: description.slice(0, 500),
    sourceType: JournalSource.EA,
    sourceId: a.id,
    sourceCode: a.code,
    branchId: a.branchId,
    userId: a.userId,
    lines: [
      {
        account: SystemAccount.EMPLOYEE_RECEIVABLES,
        debit: a.amount,
        employeeId: a.employeeId,
        description: lineText,
      },
      { account: a.cashAccountId, credit: a.amount, description: lineText },
    ],
  };
}
