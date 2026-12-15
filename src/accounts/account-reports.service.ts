import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '../../generated/prisma/client.js';
import {
  AccountType,
  DocumentStatus,
  VoucherType,
} from '../../generated/prisma/enums.js';
import { ok } from '../utils/response/response';
import { SystemAccount } from '../utils/accounting/system-accounts';
import {
  deliveredDocStatus,
  EntryDocumentType,
  hasAmounts,
  JournalService,
  sourceKeyOf,
} from '../journal/journal.service';
import {
  accountTotals,
  buildStatement,
  countedLine,
  leafIds,
  money,
  natureOf,
} from '../journal/balances';
import { m2 } from '../journal/document-entries';
import { LedgerQueryDto } from './dto/ledger-query.dto';
import { TrialBalanceQueryDto } from './dto/trial-balance-query.dto';

type Decimal = Prisma.Decimal;
const ZERO = new Prisma.Decimal(0);
const ONE = new Prisma.Decimal(1);
const dec = (v: Prisma.Decimal | null | undefined) => v ?? ZERO;

/** One check of GET /accounts/integrity. */
export interface Check {
  name: string;
  ok: boolean;
  details: unknown;
}

/** Problems listed in a check's details: at most this many (count is exact). */
const MAX_LISTED = 50;

/**
 * The accountant's reports on the chart of accounts (Week 4 Task 8):
 *   GET /accounts/:id/ledger     كشف حساب (a group = all its leaf descendants)
 *   GET /accounts/trial-balance  ميزان المراجعة
 *   GET /accounts/integrity      فحص السلامة (5 checks)
 * Every amount comes from src/journal/balances.ts (SQL aggregates, counted
 * lines only); reads only.
 */
@Injectable()
export class AccountReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly journal: JournalService,
  ) {}

  // ------------------------------------------------------------ ledger

  /**
   * GET /accounts/:id/ledger?dateFrom&dateTo&branchId: the statement of an
   * account. A leaf: its own lines. A group: the lines of ALL its leaf
   * descendants (each line says its accountId / accountCode). The balance
   * follows the account's type (ASSET / EXPENSE: debit - credit, else credit
   * - debit). branchId = the line's branch (404 if missing / deleted).
   */
  async ledger(id: string, query: LedgerQueryDto) {
    const account = await this.prisma.account.findFirst({
      where: { id, deletedAt: null },
      select: { id: true, code: true, name: true, type: true, isGroup: true },
    });
    if (!account)
      throw new NotFoundException(`Account with id ${id} not found`);
    if (query.branchId) {
      const branch = await this.prisma.branch.findFirst({
        where: { id: query.branchId, deletedAt: null },
        select: { id: true },
      });
      if (!branch) {
        throw new NotFoundException(
          `Branch with id ${query.branchId} not found`,
        );
      }
    }
    const all = await this.prisma.account.findMany({
      select: { id: true, parentId: true, isGroup: true },
    });
    const statement = await buildStatement(
      this.prisma,
      {
        accountId: { in: leafIds(all, id) },
        ...(query.branchId && { branchId: query.branchId }),
      },
      natureOf(account.type),
      query,
      true,
    );
    return ok('Account ledger returned successfully', {
      account,
      ...statement,
    });
  }

  // ------------------------------------------------------------ trial balance

  /**
   * GET /accounts/trial-balance?dateTo&includeZero: one row per LEAF account
   * that has counted lines up to dateTo (includeZero=true: every active
   * leaf, also those with no line): debit / credit = the sums of its lines,
   * balanceDebit = debit - credit when positive, balanceCredit = credit -
   * debit when positive. totals of the 4 columns; balanced = the debit and
   * credit columns are equal (both pairs).
   */
  async trialBalance(query: TrialBalanceQueryDto) {
    const totals = await accountTotals(this.prisma, { dateTo: query.dateTo });
    const accounts = await this.prisma.account.findMany({
      where: {
        isGroup: false,
        OR: [{ deletedAt: null }, { id: { in: [...totals.keys()] } }],
      },
      select: { id: true, code: true, name: true, type: true },
      orderBy: { code: 'asc' },
    });
    const sum = {
      debit: ZERO,
      credit: ZERO,
      balanceDebit: ZERO,
      balanceCredit: ZERO,
    };
    const rows: object[] = [];
    for (const a of accounts) {
      const t = totals.get(a.id);
      if (!t && !query.includeZero) continue;
      const debit = t?.debit ?? ZERO;
      const credit = t?.credit ?? ZERO;
      const diff = debit.minus(credit);
      const balanceDebit = diff.gt(0) ? diff : ZERO;
      const balanceCredit = diff.lt(0) ? diff.negated() : ZERO;
      sum.debit = sum.debit.plus(debit);
      sum.credit = sum.credit.plus(credit);
      sum.balanceDebit = sum.balanceDebit.plus(balanceDebit);
      sum.balanceCredit = sum.balanceCredit.plus(balanceCredit);
      rows.push({
        accountId: a.id,
        code: a.code,
        name: a.name,
        type: a.type,
        debit: money(debit),
        credit: money(credit),
        balanceDebit: money(balanceDebit),
        balanceCredit: money(balanceCredit),
      });
    }
    return ok('Trial balance returned successfully', {
      dateTo: query.dateTo ?? null,
      accounts: rows,
      totals: {
        debit: money(sum.debit),
        credit: money(sum.credit),
        balanceDebit: money(sum.balanceDebit),
        balanceCredit: money(sum.balanceCredit),
      },
      balanced:
        sum.debit.eq(sum.credit) && sum.balanceDebit.eq(sum.balanceCredit),
    });
  }

  // ------------------------------------------------------------ integrity

  /** GET /accounts/integrity: the 5 checks; ok = every check is ok. */
  async integrity() {
    const checks: Check[] = [
      await this.entriesBalanced(),
      await this.ledgerBalanced(),
      await this.documentsHaveEntries(),
      await this.partyLines(),
      await this.inventoryValue(),
    ];
    return ok('Integrity check done', {
      ok: checks.every((c) => c.ok),
      checks,
    });
  }

  /**
   * 1 ENTRIES_BALANCED: no (not deleted) entry with totalDebit != totalCredit,
   * or whose lines don't add up (sum of debits != sum of credits, or != the
   * header totals).
   */
  private async entriesBalanced(): Promise<Check> {
    const bad = await this.prisma.$queryRaw<
      {
        id: string;
        code: string;
        totalDebit: Decimal;
        totalCredit: Decimal;
        linesDebit: Decimal;
        linesCredit: Decimal;
      }[]
    >`
      SELECT e."id", e."code", e."totalDebit", e."totalCredit",
             COALESCE(SUM(l."debit"), 0)  AS "linesDebit",
             COALESCE(SUM(l."credit"), 0) AS "linesCredit"
      FROM "JournalEntry" e
      LEFT JOIN "JournalLine" l ON l."journalEntryId" = e."id"
      WHERE e."deletedAt" IS NULL
      GROUP BY e."id"
      HAVING e."totalDebit" <> e."totalCredit"
          OR COALESCE(SUM(l."debit"), 0) <> COALESCE(SUM(l."credit"), 0)
          OR COALESCE(SUM(l."debit"), 0) <> e."totalDebit"
      ORDER BY e."code"`;
    return {
      name: 'ENTRIES_BALANCED',
      ok: bad.length === 0,
      details: {
        unbalanced: bad.length,
        entries: bad.slice(0, MAX_LISTED).map((e) => ({
          id: e.id,
          code: e.code,
          totalDebit: money(new Prisma.Decimal(e.totalDebit)),
          totalCredit: money(new Prisma.Decimal(e.totalCredit)),
          linesDebit: money(new Prisma.Decimal(e.linesDebit)),
          linesCredit: money(new Prisma.Decimal(e.linesCredit)),
        })),
      },
    };
  }

  /** 2 LEDGER_BALANCED: sum of debits = sum of credits over every counted line. */
  private async ledgerBalanced(): Promise<Check> {
    const sum = await this.prisma.journalLine.aggregate({
      where: countedLine(),
      _sum: { debit: true, credit: true },
    });
    const debit = dec(sum._sum.debit);
    const credit = dec(sum._sum.credit);
    return {
      name: 'LEDGER_BALANCED',
      ok: debit.eq(credit),
      details: {
        totalDebit: money(debit),
        totalCredit: money(credit),
        difference: money(debit.minus(credit)),
      },
    };
  }

  /**
   * 3 DOCUMENTS_HAVE_ENTRIES: every active PI / PR / SI / SR / ST / SC / RV
   * / PV / VX / VD / CT / SW / LC / EA / PY (/ MO DELIVERED) that is POSTED has its original entry (POSTED), every CANCELLED
   * one its original (CANCELLED) + the reversal. A document with no entry is
   * fine when the entry it would get has no amount at all (every amount 0,
   * a count with no difference, a transfer of 0 value): recordDocument()
   * writes none on purpose. That is decided by building the entry with the
   * SAME code as posting (JournalService.buildDocumentEntry + hasAmounts),
   * without writing anything.
   */
  private async documentsHaveEntries(): Promise<Check> {
    const where = {
      deletedAt: null,
      status: { in: [DocumentStatus.POSTED, DocumentStatus.CANCELLED] },
    };
    const select = { id: true, code: true, status: true };
    const [pi, pr, si, sr, st, sc, vouchers, vx, vd, ct, sw, lc, ea, py, mo] =
      await Promise.all([
        this.prisma.purchaseInvoice.findMany({ where, select }),
        this.prisma.purchaseReturn.findMany({ where, select }),
        this.prisma.salesInvoice.findMany({ where, select }),
        this.prisma.salesReturn.findMany({ where, select }),
        this.prisma.stockTransfer.findMany({ where, select }),
        this.prisma.stockCount.findMany({ where, select }),
        this.prisma.voucher.findMany({
          where,
          select: { ...select, voucherType: true },
        }),
        this.prisma.vehicleExpense.findMany({ where, select }),
        this.prisma.vehicleDay.findMany({ where, select }),
        this.prisma.cashTransfer.findMany({ where, select }),
        this.prisma.scrapNote.findMany({ where, select }),
        this.prisma.purchaseCost.findMany({ where, select }), // Week 10
        this.prisma.employeeAdvance.findMany({ where, select }), // Week 11
        this.prisma.payroll.findMany({ where, select }), // Week 11
        // the maintenance orders that were delivered (no other one has an entry)
        this.prisma.maintenanceOrder.findMany({
          where: { deletedAt: null, deliveredBy: { not: null } },
          select: { id: true, code: true, status: true },
        }),
      ]);
    type Doc = { id: string; code: string; status: DocumentStatus };
    const docs: [EntryDocumentType, Doc][] = [
      ...pi.map((d): [EntryDocumentType, Doc] => ['PI', d]),
      ...pr.map((d): [EntryDocumentType, Doc] => ['PR', d]),
      ...si.map((d): [EntryDocumentType, Doc] => ['SI', d]),
      ...sr.map((d): [EntryDocumentType, Doc] => ['SR', d]),
      ...st.map((d): [EntryDocumentType, Doc] => ['ST', d]),
      ...sc.map((d): [EntryDocumentType, Doc] => ['SC', d]),
      ...vouchers.map((d): [EntryDocumentType, Doc] => [
        d.voucherType === VoucherType.RECEIPT ? 'RV' : 'PV',
        d,
      ]),
      ...vx.map((d): [EntryDocumentType, Doc] => ['VX', d]),
      ...vd.map((d): [EntryDocumentType, Doc] => ['VD', d]),
      ...ct.map((d): [EntryDocumentType, Doc] => ['CT', d]),
      ...sw.map((d): [EntryDocumentType, Doc] => ['SW', d]),
      ...lc.map((d): [EntryDocumentType, Doc] => ['LC', d]),
      ...ea.map((d): [EntryDocumentType, Doc] => ['EA', d]),
      ...py.map((d): [EntryDocumentType, Doc] => ['PY', d]),
      ...mo.map((d): [EntryDocumentType, Doc] => [
        'MO',
        { ...d, status: deliveredDocStatus(d.status) },
      ]),
    ];
    const entries = await this.prisma.journalEntry.findMany({
      where: {
        sourceKey: { not: null },
        sourceType: {
          in: [
            'PI',
            'PR',
            'SI',
            'SR',
            'ST',
            'SC',
            'RV',
            'PV',
            'VX',
            'VD',
            'CT',
            'SW',
            'LC',
            'EA',
            'PY',
            'MO',
          ],
        },
      },
      select: { sourceKey: true, status: true, deletedAt: true },
    });
    const byKey = new Map(entries.map((e) => [e.sourceKey!, e]));

    const problems: object[] = [];
    let noEntryOnPurpose = 0;
    for (const [type, doc] of docs) {
      const key = sourceKeyOf(type, doc.id)!;
      const original = byKey.get(key);
      const reversal = byKey.get(`${key}:REVERSAL`);
      const problem = (text: string) =>
        problems.push({
          type,
          id: doc.id,
          code: doc.code,
          status: doc.status,
          problem: text,
        });

      if (!original) {
        let empty = false;
        try {
          empty = !hasAmounts(
            await this.journal.buildDocumentEntry(
              this.prisma,
              type,
              doc.id,
              'integrity',
            ),
          );
        } catch (error) {
          problem(
            `no entry, and its entry can't be built: ${(error as Error).message}`,
          );
          continue;
        }
        if (!empty) problem('no entry');
        else if (reversal) problem('a reversal without its original entry');
        else noEntryOnPurpose++;
        continue;
      }
      if (original.deletedAt) problem('its entry is deleted');
      else if (doc.status === DocumentStatus.POSTED) {
        if (original.status !== DocumentStatus.POSTED) {
          problem(`its entry is ${original.status} (expected POSTED)`);
        }
        if (reversal)
          problem('the document is POSTED but its entry has a reversal');
      } else {
        if (original.status !== DocumentStatus.CANCELLED) {
          problem(`its entry is ${original.status} (expected CANCELLED)`);
        }
        if (!reversal)
          problem('the document is CANCELLED but its entry has no reversal');
      }
    }
    return {
      name: 'DOCUMENTS_HAVE_ENTRIES',
      ok: problems.length === 0,
      details: {
        documents: docs.length,
        noEntryOnPurpose,
        problemCount: problems.length,
        problems: problems.slice(0, MAX_LISTED),
      },
    };
  }

  /**
   * 4 PARTY_LINES (customers = the sum of the customers): no counted line on
   * 1103 CUSTOMERS without customerId, on 2101 SUPPLIERS without supplierId,
   * on 1104 INVENTORY without warehouseId, on 1107 EMPLOYEE_RECEIVABLES
   * without employeeId (Week 7 Task 2). Then 1103 = the sum of the
   * customers' balances (same for 2101 / suppliers, 1104 / warehouses, 1107 /
   * employees). And no counted line with a vehicleId on an account that is
   * not an EXPENSE one (Week 7 rule 3).
   */
  private async partyLines(): Promise<Check> {
    const missing = async (
      key: SystemAccount,
      field: 'customerId' | 'supplierId' | 'warehouseId' | 'employeeId',
    ) =>
      this.prisma.journalLine.count({
        where: {
          ...countedLine(),
          account: { systemKey: key },
          [field]: null,
        },
      });
    const customers = await missing(SystemAccount.CUSTOMERS, 'customerId');
    const suppliers = await missing(SystemAccount.SUPPLIERS, 'supplierId');
    const inventory = await missing(SystemAccount.INVENTORY, 'warehouseId');
    const employees = await missing(
      SystemAccount.EMPLOYEE_RECEIVABLES,
      'employeeId',
    );
    const vehicles = await this.prisma.journalLine.count({
      where: {
        ...countedLine(),
        vehicleId: { not: null },
        account: { type: { not: AccountType.EXPENSE } },
      },
    });
    return {
      name: 'PARTY_LINES',
      ok: customers + suppliers + inventory + employees + vehicles === 0,
      details: {
        customersLinesWithoutCustomerId: customers,
        suppliersLinesWithoutSupplierId: suppliers,
        inventoryLinesWithoutWarehouseId: inventory,
        employeeLinesWithoutEmployeeId: employees,
        vehicleLinesOnNonExpenseAccounts: vehicles,
      },
    };
  }

  /**
   * 5 INVENTORY_VALUE: the balance of 1104 (debit - credit of its counted
   * lines, per warehouseId) against the value of the stock, sum(quantity x
   * costPrice) of the active ProductInventory rows, per warehouse and in
   * total. difference = m2(ledger - stock value); ok when |total difference|
   * < 1.00 (rounding cents only).
   */
  private async inventoryValue(): Promise<Check> {
    const ledgerRows = await this.prisma.journalLine.groupBy({
      by: ['warehouseId'],
      where: {
        ...countedLine(),
        account: { systemKey: SystemAccount.INVENTORY },
      },
      _sum: { debit: true, credit: true },
    });
    const stockRows = await this.prisma.$queryRaw<
      { warehouseId: string; value: Decimal }[]
    >`
      SELECT "inventoryId" AS "warehouseId", SUM("quantity" * "costPrice") AS "value"
      FROM "ProductInventory"
      WHERE "deletedAt" IS NULL
      GROUP BY "inventoryId"`;

    const ledger = new Map<string | null, Decimal>(
      ledgerRows.map((r) => [
        r.warehouseId,
        dec(r._sum.debit).minus(dec(r._sum.credit)),
      ]),
    );
    const stock = new Map<string, Decimal>(
      stockRows.map((r) => [r.warehouseId, new Prisma.Decimal(r.value)]),
    );
    const ids = [...new Set([...ledger.keys(), ...stock.keys()])];
    const warehouses = await this.prisma.inventory.findMany({
      where: { id: { in: ids.filter((id): id is string => id !== null) } },
      select: { id: true, name: true },
    });
    const nameOf = new Map(warehouses.map((w) => [w.id, w.name]));

    let totalLedger = ZERO;
    let totalStock = ZERO;
    const rows = ids
      .map((id) => {
        const l = ledger.get(id) ?? ZERO;
        const v = (id && stock.get(id)) || ZERO;
        totalLedger = totalLedger.plus(l);
        totalStock = totalStock.plus(v);
        return {
          warehouseId: id,
          name: id ? (nameOf.get(id) ?? null) : null,
          ledger: money(l),
          stockValue: money(m2(v)),
          difference: money(m2(l.minus(v))),
        };
      })
      .sort((a, b) => String(a.name).localeCompare(String(b.name)));
    const difference = totalLedger.minus(totalStock);
    return {
      name: 'INVENTORY_VALUE',
      ok: difference.abs().lt(ONE),
      details: {
        warehouses: rows,
        total: {
          ledger: money(totalLedger),
          stockValue: money(m2(totalStock)),
          difference: money(m2(difference)),
        },
      },
    };
  }
}
