import { Prisma } from '../../generated/prisma/client.js';
import { JournalSource } from '../../generated/prisma/enums.js';
import { SystemAccount } from '../utils/accounting/system-accounts';
import type { RecordEntryInput } from './journal.service';

/**
 * The automatic entries of HR (الموارد البشرية, Week 11): the employee
 * advance EA and the payroll PY. PURE, like cash-entries.ts:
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

export interface PayrollEntryData {
  id: string;
  code: string;
  date: Date; // payDate
  month: string; // "2026-11"
  branchId: string;
  branchName: string; // for the description
  cashAccountId: string;
  // the STORED lines, in the order the entry shows the employees
  lines: {
    employeeId: string;
    earned: Prisma.Decimal;
    insuranceDeduction: Prisma.Decimal;
    advanceDeduction: Prisma.Decimal;
    netSalary: Prisma.Decimal; // >= 0 (checked before posting)
  }[];
  userId: string;
}

/**
 * مسير الرواتب PY (decision 9, posting = paying), from the saved lines:
 *   1 SALARIES (5208)                  debit   the sum of earned
 *   2 SOCIAL_INSURANCE_PAYABLE (2103)  credit  the sum of insuranceDeduction
 *   3 EMPLOYEE_RECEIVABLES (1107)      credit  advanceDeduction, ONE line per
 *                                              employee who has one (employeeId)
 *   4 cashAccountId                    credit  the sum of netSalary
 * It balances because every line has earned = insurance + advances + net. A
 * line of 0 (no insurance, nothing left to pay) is dropped by record().
 * Description: "مسير رواتب PY-2026-000001 - فرع المعادي - 2026-11". entryDate =
 * payDate; branchId (entry and lines) = the payroll's; sourceType PY.
 * e.g. PY-1: 5208 Dr 4431.87 / 2103 Cr 250 / 1107 أحمد Cr 500 / بنك مصر Cr 3681.87.
 */
export function buildPayrollEntry(p: PayrollEntryData): RecordEntryInput {
  const description = `مسير رواتب ${p.code} - ${p.branchName} - ${p.month}`;
  const lineText = description.slice(0, 250); // JournalLine.description
  const sum = (
    key: 'earned' | 'insuranceDeduction' | 'netSalary',
  ): Prisma.Decimal =>
    p.lines.reduce((a, l) => a.plus(l[key]), new Prisma.Decimal(0));
  return {
    entryDate: p.date,
    description: description.slice(0, 500),
    sourceType: JournalSource.PY,
    sourceId: p.id,
    sourceCode: p.code,
    branchId: p.branchId,
    userId: p.userId,
    lines: [
      {
        account: SystemAccount.SALARIES,
        debit: sum('earned'),
        description: lineText,
      },
      {
        account: SystemAccount.SOCIAL_INSURANCE_PAYABLE,
        credit: sum('insuranceDeduction'),
        description: lineText,
      },
      ...p.lines
        .filter((l) => l.advanceDeduction.gt(0))
        .map((l) => ({
          account: SystemAccount.EMPLOYEE_RECEIVABLES,
          credit: l.advanceDeduction,
          employeeId: l.employeeId,
          description: lineText,
        })),
      {
        account: p.cashAccountId,
        credit: sum('netSalary'),
        description: lineText,
      },
    ],
  };
}
