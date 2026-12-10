import { BadRequestException } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import {
  AccountType,
  DocumentStatus,
  JournalSource,
} from '../../generated/prisma/enums.js';
import { SystemAccount } from '../utils/accounting/system-accounts';
import { toDate } from '../utils/document/document-lines';
import { ErrorCode, errorBody } from '../utils/errors/error-codes';

/**
 * THE balance definitions (Week 4 Task 8), in ONE place. Everything here is
 * an SQL aggregate (groupBy / aggregate): no function loads every journal
 * line to add it up in memory.
 *
 *   counted lines        = lines whose entry is not DRAFT and not deleted (rule 5)
 *   customerBalance(id)  = SUM(debit - credit) on CUSTOMERS (1103) lines with customerId = id  (he owes us)
 *   supplierBalance(id)  = SUM(credit - debit) on SUPPLIERS (2101) lines with supplierId = id  (we owe him)
 *   employeeBalance(id)  = SUM(debit - credit) on EMPLOYEE_RECEIVABLES (1107) lines with employeeId = id  (he owes us)
 *   accountBalance(acc)  = SUM(debit - credit) for ASSET / EXPENSE accounts
 *                        = SUM(credit - debit) for LIABILITY / EQUITY / REVENUE
 *                          (a group account = the sum of all its leaf descendants)
 * Reads only; `db` is this.prisma or a transaction (the credit-limit check).
 */

type Db = Prisma.TransactionClient;
type Decimal = Prisma.Decimal;
const ZERO = new Prisma.Decimal(0);
const dec = (v: Prisma.Decimal | null | undefined) => v ?? ZERO;

/** A balance / amount for a response: a string with 2 decimals ("859.52"). */
export const money = (v: Decimal) => v.toFixed(2);

/** Which side makes a balance grow. */
export type Nature = 'DEBIT' | 'CREDIT';

/** ASSET / EXPENSE grow with a debit; LIABILITY / EQUITY / REVENUE with a credit. */
export function natureOf(type: AccountType): Nature {
  return type === AccountType.ASSET || type === AccountType.EXPENSE
    ? 'DEBIT'
    : 'CREDIT';
}

/** The balance of debit / credit totals on the given side. */
export function signed(nature: Nature, debit: Decimal, credit: Decimal) {
  return nature === 'DEBIT' ? debit.minus(credit) : credit.minus(debit);
}

/** Filters on the entry of a line (the dates are @db.Date, "2026-11-30"). */
export interface EntryFilter {
  dateFrom?: string; // entryDate >= dateFrom
  dateTo?: string; // entryDate <= dateTo
  before?: string; // entryDate <  before (the opening balance of a statement)
}

/** A counted line (rule 5), optionally limited to entry dates. */
export function countedLine(
  filter: EntryFilter = {},
): Prisma.JournalLineWhereInput {
  const entryDate: Prisma.DateTimeFilter = {};
  if (filter.dateFrom) entryDate.gte = toDate(filter.dateFrom);
  if (filter.dateTo) entryDate.lte = toDate(filter.dateTo);
  if (filter.before) entryDate.lt = toDate(filter.before);
  return {
    journalEntry: {
      status: { not: DocumentStatus.DRAFT },
      deletedAt: null,
      ...(Object.keys(entryDate).length > 0 && { entryDate }),
    },
  };
}

// ------------------------------------------------------------ customers / suppliers

/**
 * The balances of many customers with ONE groupBy (for GET /customer).
 * A customer with no line -> 0. `filter` (optional, since Week 6 Task 7:
 * the aging report's asOf) limits the entry dates; the old calls pass none.
 */
export async function customerBalances(
  db: Db,
  ids: string[],
  filter: EntryFilter = {},
): Promise<Map<string, Decimal>> {
  const rows = await db.journalLine.groupBy({
    by: ['customerId'],
    where: {
      ...countedLine(filter),
      customerId: { in: ids },
      account: { systemKey: SystemAccount.CUSTOMERS },
    },
    _sum: { debit: true, credit: true },
  });
  const map = new Map<string, Decimal>(ids.map((id) => [id, ZERO]));
  for (const r of rows) {
    if (r.customerId) {
      map.set(r.customerId, dec(r._sum.debit).minus(dec(r._sum.credit)));
    }
  }
  return map;
}

/** The balance of ONE customer: + he owes us, - we owe him. */
export async function customerBalance(db: Db, id: string): Promise<Decimal> {
  return (await customerBalances(db, [id])).get(id)!;
}

/** The balances of many suppliers with ONE groupBy (for GET /supplier; `filter` as customerBalances). */
export async function supplierBalances(
  db: Db,
  ids: string[],
  filter: EntryFilter = {},
): Promise<Map<string, Decimal>> {
  const rows = await db.journalLine.groupBy({
    by: ['supplierId'],
    where: {
      ...countedLine(filter),
      supplierId: { in: ids },
      account: { systemKey: SystemAccount.SUPPLIERS },
    },
    _sum: { debit: true, credit: true },
  });
  const map = new Map<string, Decimal>(ids.map((id) => [id, ZERO]));
  for (const r of rows) {
    if (r.supplierId) {
      map.set(r.supplierId, dec(r._sum.credit).minus(dec(r._sum.debit)));
    }
  }
  return map;
}

/** The balance of ONE supplier: + we owe him, - he owes us. */
export async function supplierBalance(db: Db, id: string): Promise<Decimal> {
  return (await supplierBalances(db, [id])).get(id)!;
}

/**
 * The balances of the employees on EMPLOYEE_RECEIVABLES (1107 سلف وعهد
 * الموظفين, Week 7 Task 2) with ONE groupBy. `ids` given: exactly these (no
 * line -> 0); not given: every employee that has a counted line there.
 * `filter` (since Week 7 Task 4: the drivers' report's asOf) as customerBalances.
 */
export async function employeeBalances(
  db: Db,
  ids?: string[],
  filter: EntryFilter = {},
): Promise<Map<string, Decimal>> {
  const rows = await db.journalLine.groupBy({
    by: ['employeeId'],
    where: {
      ...countedLine(filter),
      ...(ids && { employeeId: { in: ids } }),
      account: { systemKey: SystemAccount.EMPLOYEE_RECEIVABLES },
    },
    _sum: { debit: true, credit: true },
  });
  const map = new Map<string, Decimal>((ids ?? []).map((id) => [id, ZERO]));
  for (const r of rows) {
    if (r.employeeId) {
      map.set(r.employeeId, dec(r._sum.debit).minus(dec(r._sum.credit)));
    }
  }
  return map;
}

/** The balance of ONE employee: + he owes us (سلفة / عجز), - we owe him. */
export async function employeeBalance(db: Db, id: string): Promise<Decimal> {
  return (await employeeBalances(db, [id])).get(id)!;
}

// ------------------------------------------------------------ accounts

export interface Totals {
  debit: Decimal;
  credit: Decimal;
}

/**
 * SUM(debit), SUM(credit) of the counted lines per account (ONE groupBy),
 * optionally from / up to a date (both inclusive, the entry date) and for
 * one branch (the line's branch). dateFrom since Week 6 Task 6 (the income
 * statement / VAT period); the old calls pass none.
 */
export async function accountTotals(
  db: Db,
  filter: { dateFrom?: string; dateTo?: string; branchId?: string } = {},
): Promise<Map<string, Totals>> {
  const rows = await db.journalLine.groupBy({
    by: ['accountId'],
    where: {
      ...countedLine({ dateFrom: filter.dateFrom, dateTo: filter.dateTo }),
      ...(filter.branchId && { branchId: filter.branchId }),
    },
    _sum: { debit: true, credit: true },
  });
  return new Map(
    rows.map((r) => [
      r.accountId,
      { debit: dec(r._sum.debit), credit: dec(r._sum.credit) },
    ]),
  );
}

/**
 * Adds the leaf totals up the tree: a group = the sum of ALL its leaf
 * descendants. `accounts` = every account (id, parentId); works on the
 * account list in memory, not on lines.
 */
export function rollUp(
  accounts: { id: string; parentId: string | null }[],
  totals: Map<string, Totals>,
): Map<string, Totals> {
  const parentOf = new Map(accounts.map((a) => [a.id, a.parentId]));
  const out = new Map<string, Totals>(
    accounts.map((a) => [a.id, { debit: ZERO, credit: ZERO }]),
  );
  for (const [accountId, t] of totals) {
    // the account itself, then every ancestor
    for (
      let id: string | null | undefined = accountId;
      id;
      id = parentOf.get(id)
    ) {
      const acc = out.get(id) ?? { debit: ZERO, credit: ZERO };
      out.set(id, {
        debit: acc.debit.plus(t.debit),
        credit: acc.credit.plus(t.credit),
      });
    }
  }
  return out;
}

/** The balance of every account (group = its leaf descendants), as Decimals. */
export async function accountBalances(
  db: Db,
  accounts: { id: string; parentId: string | null; type: AccountType }[],
): Promise<Map<string, Decimal>> {
  const rolled = rollUp(accounts, await accountTotals(db));
  return new Map(
    accounts.map((a) => {
      const t = rolled.get(a.id)!;
      return [a.id, signed(natureOf(a.type), t.debit, t.credit)];
    }),
  );
}

/**
 * The balance of ONE leaf account (Week 7 Task 1: a vehicle's custody, عهدة
 * العربية): ONE aggregate of its counted lines, signed by the account's type.
 * A group account has no lines of its own: use accountBalances() for it.
 * `filter` (since Week 7 Task 3) limits the entry dates; not given = all.
 */
export async function leafBalance(
  db: Db,
  account: { id: string; type: AccountType },
  filter: EntryFilter = {},
): Promise<Decimal> {
  const sum = await db.journalLine.aggregate({
    where: { ...countedLine(filter), accountId: account.id },
    _sum: { debit: true, credit: true },
  });
  return signed(
    natureOf(account.type),
    dec(sum._sum.debit),
    dec(sum._sum.credit),
  );
}

/**
 * The balance of a vehicle's custody (عهدة العربية, an ASSET leaf under 1106):
 * + the driver has our money, - he spent more than he collected. `filter`
 * { dateTo } = the balance at the end of that day, what closing a vehicle
 * day expects (Week 7 decision 14). The same leafBalance(), not a second
 * definition.
 */
export function custodyBalance(
  db: Db,
  custodyAccountId: string,
  filter: EntryFilter = {},
): Promise<Decimal> {
  return leafBalance(
    db,
    { id: custodyAccountId, type: AccountType.ASSET },
    filter,
  );
}

/** The ids of an account's leaf descendants (itself when it is a leaf). */
export function leafIds(
  accounts: { id: string; parentId: string | null; isGroup: boolean }[],
  rootId: string,
): string[] {
  const children = new Map<string, string[]>();
  for (const a of accounts) {
    if (a.parentId) {
      children.set(a.parentId, [...(children.get(a.parentId) ?? []), a.id]);
    }
  }
  const out: string[] = [];
  const stack = [rootId];
  while (stack.length) {
    const id = stack.pop()!;
    const kids = children.get(id) ?? [];
    // a "group" with no child left still counts as itself (it can't have lines anyway)
    if (kids.length === 0) out.push(id);
    else stack.push(...kids);
  }
  return out;
}

// ------------------------------------------------------------ statements

export interface StatementLine {
  date: Date; // the entry date
  entryId: string;
  entryCode: string;
  sourceType: JournalSource;
  sourceId: string | null;
  sourceCode: string | null;
  description: string;
  debit: string;
  credit: string;
  balance: string; // the balance AFTER this line
  accountId?: string; // ledger only (a group account has lines of several leaves)
  accountCode?: string;
}

export interface Statement {
  openingBalance: string;
  lines: StatementLine[];
  totalDebit: string;
  totalCredit: string;
  closingBalance: string;
}

/**
 * A statement (كشف حساب) of the counted lines matching `where` (the
 * customer's / supplier's lines, or the lines of an account's leaves):
 *  - openingBalance = the balance of the lines BEFORE dateFrom (0 without
 *    dateFrom): ONE aggregate
 *  - lines from dateFrom to dateTo (both optional), ordered by entryDate,
 *    then the entry's createdDate (then its code), then lineNo; balance on
 *    each line = the balance after it
 *  - totals of the listed lines; closingBalance = the last balance.
 * `nature` decides the sign (customer DEBIT, supplier CREDIT, an account
 * its type). No pagination: the dates are the filter.
 */
export async function buildStatement(
  db: Db,
  where: Prisma.JournalLineWhereInput,
  nature: Nature,
  range: { dateFrom?: string; dateTo?: string },
  withAccount = false,
): Promise<Statement> {
  let opening = ZERO;
  if (range.dateFrom) {
    const before = await db.journalLine.aggregate({
      where: { ...where, ...countedLine({ before: range.dateFrom }) },
      _sum: { debit: true, credit: true },
    });
    opening = signed(nature, dec(before._sum.debit), dec(before._sum.credit));
  }

  const rows = await db.journalLine.findMany({
    where: {
      ...where,
      ...countedLine({ dateFrom: range.dateFrom, dateTo: range.dateTo }),
    },
    select: {
      debit: true,
      credit: true,
      description: true,
      accountId: true,
      account: { select: { code: true } },
      journalEntry: {
        select: {
          id: true,
          code: true,
          entryDate: true,
          sourceType: true,
          sourceId: true,
          sourceCode: true,
          description: true,
        },
      },
    },
    orderBy: [
      { journalEntry: { entryDate: 'asc' } },
      { journalEntry: { createdDate: 'asc' } },
      { journalEntry: { code: 'asc' } },
      { lineNo: 'asc' },
    ],
  });

  let balance = opening;
  let totalDebit = ZERO;
  let totalCredit = ZERO;
  const lines = rows.map((r): StatementLine => {
    balance = balance.plus(signed(nature, r.debit, r.credit));
    totalDebit = totalDebit.plus(r.debit);
    totalCredit = totalCredit.plus(r.credit);
    const e = r.journalEntry;
    return {
      date: e.entryDate,
      entryId: e.id,
      entryCode: e.code,
      sourceType: e.sourceType,
      sourceId: e.sourceId,
      sourceCode: e.sourceCode,
      description: r.description ?? e.description,
      debit: money(r.debit),
      credit: money(r.credit),
      balance: money(balance),
      ...(withAccount && {
        accountId: r.accountId,
        accountCode: r.account.code,
      }),
    };
  });
  return {
    openingBalance: money(opening),
    lines,
    totalDebit: money(totalDebit),
    totalCredit: money(totalCredit),
    closingBalance: money(balance),
  };
}

/**
 * 400 BAD_REQUEST field id "<Customer|Supplier|Employee> balance is 79.76: settle it
 * before deleting" when the balance isn't 0 (Week 4 Task 8).
 */
export function assertZeroBalance(
  who: 'Customer' | 'Supplier' | 'Employee',
  balance: Decimal,
): void {
  if (!balance.isZero()) {
    throw new BadRequestException(
      errorBody(
        400,
        `${who} balance is ${money(balance)}: settle it before deleting`,
        ErrorCode.BAD_REQUEST,
        'id',
      ),
    );
  }
}
