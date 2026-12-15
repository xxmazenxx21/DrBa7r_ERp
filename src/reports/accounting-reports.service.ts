import { Injectable, InternalServerErrorException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '../../generated/prisma/client.js';
import {
  AccountType,
  DocumentStatus,
  JournalSource,
} from '../../generated/prisma/enums.js';
import { ok } from '../utils/response/response';
import { cairoDate } from '../utils/document/document-lines';
import {
  COST_OF_SALES_GROUP_ID,
  SystemAccount,
} from '../utils/accounting/system-accounts';
import {
  accountTotals,
  countedLine,
  customerBalances,
  money,
  natureOf,
  signed,
  supplierBalances,
  type Totals,
} from '../journal/balances';
import { returnRate } from '../journal/document-entries';
import { assertHistoryId, assertQueryId, reportPeriod } from './report-query';
import { ageParty, type AgingItem, type AgingResult } from './aging-allocation';
import { vatSums } from './vat-report';
import {
  AgingReportQueryDto,
  BalanceSheetQueryDto,
  IncomeStatementQueryDto,
  VatReportQueryDto,
} from './dto/accounting-report-query.dto';

type Decimal = Prisma.Decimal;
const ZERO = new Prisma.Decimal(0);

/** "2026-11-30" of a @db.Date value. */
const ymdOf = (d: Date) => d.toISOString().slice(0, 10);

/** An account of the chart, as the statements need it. */
interface ChartAccount {
  id: string;
  code: string;
  name: string;
  type: AccountType;
  parentId: string | null;
  isGroup: boolean;
  deletedAt: Date | null;
  systemKey: string | null;
}

/** One part of a statement: its accounts (by code) and their total. */
interface Section {
  accounts: { accountId: string; code: string; name: string; amount: string }[];
  total: Decimal;
}

/**
 * The accounts of a section: the LEAVES that pass `pick`, each with its
 * balance on its own side (natureOf: ASSET / EXPENSE debit - credit, the
 * others credit - debit). A leaf with no counted line in `totals` is hidden
 * unless includeZero (then only an active one is added, with 0.00). By code.
 */
function section(
  chart: ChartAccount[],
  totals: Map<string, Totals>,
  pick: (a: ChartAccount) => boolean,
  includeZero: boolean,
): Section {
  let total = ZERO;
  const accounts: Section['accounts'] = [];
  for (const a of chart) {
    if (a.isGroup || !pick(a)) continue;
    const t = totals.get(a.id);
    if (!t && !(includeZero && a.deletedAt === null)) continue;
    const amount = t ? signed(natureOf(a.type), t.debit, t.credit) : ZERO;
    total = total.plus(amount);
    accounts.push({
      accountId: a.id,
      code: a.code,
      name: a.name,
      amount: money(amount),
    });
  }
  return { accounts, total };
}

const view = (s: Section) => ({ accounts: s.accounts, total: money(s.total) });

/** revenue - expenses of a set of totals (every REVENUE / EXPENSE leaf). */
function profitOf(chart: ChartAccount[], totals: Map<string, Totals>) {
  let profit = ZERO;
  for (const a of chart) {
    const t = totals.get(a.id);
    if (!t || a.isGroup) continue;
    if (a.type === AccountType.REVENUE)
      profit = profit.plus(t.credit.minus(t.debit));
    if (a.type === AccountType.EXPENSE)
      profit = profit.minus(t.debit.minus(t.credit));
  }
  return profit;
}

/**
 * The accounting reports of Week 6 (التقارير المحاسبية): Task 6 income
 * statement, balance sheet, VAT; Task 7 aging. NOT branch-scoped (like the trial balance:
 * reports.accounts). Every journal number comes from accountTotals() /
 * countedLine() of src/journal/balances.ts (rule 3: no other balance
 * definition). Reads only.
 */
@Injectable()
export class AccountingReportsService {
  constructor(private readonly prisma: PrismaService) {}

  /** The whole chart (ONE query), by code. */
  private chart(): Promise<ChartAccount[]> {
    return this.prisma.account.findMany({
      select: {
        id: true,
        code: true,
        name: true,
        type: true,
        parentId: true,
        isGroup: true,
        deletedAt: true,
        systemKey: true,
      },
      orderBy: { code: 'asc' },
    });
  }

  // ------------------------------------------------------------ income statement

  /**
   * GET /reports/income-statement?dateFrom&dateTo&branchId&includeZero
   * (قائمة الدخل) on the counted lines of the period (branchId = the line's
   * branch, a filter only):
   *   revenue            REVENUE leaves, credit - debit (4102 is negative)
   *   costOfSales        EXPENSE leaves under the group 51 تكلفة المبيعات
   *                      (COST_OF_SALES_GROUP_ID, any depth), debit - credit
   *   grossIncome        revenue - costOfSales (مجمل الربح; NOT grossProfit:
   *                      that is a cost key, hidden without cost.view)
   *   operatingExpenses  every other EXPENSE leaf
   *   netProfit          grossIncome - operatingExpenses
   * A new account the client adds under a group shows up by itself.
   */
  async incomeStatement(query: IncomeStatementQueryDto) {
    reportPeriod(query); // checks dateFrom <= dateTo
    await assertQueryId(this.prisma.branch, 'Branch', query.branchId);
    const [chart, totals] = await Promise.all([
      this.chart(),
      accountTotals(this.prisma, {
        dateFrom: query.dateFrom,
        dateTo: query.dateTo,
        branchId: query.branchId,
      }),
    ]);
    const parentOf = new Map(chart.map((a) => [a.id, a.parentId]));
    const underCostGroup = (a: ChartAccount) => {
      for (let id = a.parentId; id; id = parentOf.get(id) ?? null) {
        if (id === COST_OF_SALES_GROUP_ID) return true;
      }
      return false;
    };
    const includeZero = query.includeZero === true;
    const revenue = section(
      chart,
      totals,
      (a) => a.type === AccountType.REVENUE,
      includeZero,
    );
    const costOfSales = section(
      chart,
      totals,
      (a) => a.type === AccountType.EXPENSE && underCostGroup(a),
      includeZero,
    );
    const operatingExpenses = section(
      chart,
      totals,
      (a) => a.type === AccountType.EXPENSE && !underCostGroup(a),
      includeZero,
    );
    const grossIncome = revenue.total.minus(costOfSales.total);
    return ok('Income statement returned successfully', {
      dateFrom: query.dateFrom ?? null,
      dateTo: query.dateTo ?? null,
      branchId: query.branchId ?? null,
      revenue: view(revenue),
      costOfSales: view(costOfSales),
      grossIncome: money(grossIncome),
      operatingExpenses: view(operatingExpenses),
      netProfit: money(grossIncome.minus(operatingExpenses.total)),
    });
  }

  // ------------------------------------------------------------ balance sheet

  /**
   * GET /reports/balance-sheet?asOf&includeZero (الميزانية): every counted
   * line up to asOf (default today in Cairo). ASSET leaves debit - credit,
   * LIABILITY / EQUITY leaves credit - debit. No year closing, so the profit
   * is added to equity: retainedEarnings = revenue - expenses BEFORE 1 January
   * of asOf's year, currentYearProfit = from 1 January to asOf. balanced =
   * assets = liabilities + equity. 2 groupBys (up to asOf, up to 31 December
   * of the year before).
   */
  async balanceSheet(query: BalanceSheetQueryDto) {
    const asOf = query.asOf ?? ymdOf(cairoDate());
    const lastYearEnd = `${Number(asOf.slice(0, 4)) - 1}-12-31`;
    const [chart, totals, before] = await Promise.all([
      this.chart(),
      accountTotals(this.prisma, { dateTo: asOf }),
      accountTotals(this.prisma, { dateTo: lastYearEnd }),
    ]);
    const includeZero = query.includeZero === true;
    const of = (type: AccountType) =>
      section(chart, totals, (a) => a.type === type, includeZero);
    const assets = of(AccountType.ASSET);
    const liabilities = of(AccountType.LIABILITY);
    const equity = of(AccountType.EQUITY);
    const retainedEarnings = profitOf(chart, before);
    const currentYearProfit = profitOf(chart, totals).minus(retainedEarnings);
    const equityTotal = equity.total
      .plus(retainedEarnings)
      .plus(currentYearProfit);
    const totalLiabilitiesAndEquity = liabilities.total.plus(equityTotal);
    return ok('Balance sheet returned successfully', {
      asOf,
      assets: view(assets),
      liabilities: view(liabilities),
      equity: {
        accounts: equity.accounts,
        retainedEarnings: money(retainedEarnings),
        currentYearProfit: money(currentYearProfit),
        total: money(equityTotal),
      },
      totalLiabilitiesAndEquity: money(totalLiabilitiesAndEquity),
      balanced: assets.total.equals(totalLiabilitiesAndEquity),
    });
  }

  // ------------------------------------------------------------ VAT

  /**
   * GET /reports/vat?dateFrom&dateTo (تقرير الضريبة, decision 13): the tax
   * from the journal (VAT_OUTPUT 2102 credit - debit, VAT_INPUT 1105 debit -
   * credit, found by systemKey), the base and the documents from the POSTED
   * SI / SR / PI / PR of the period (their own date). documents[] = those
   * with taxValue != 0, by date then code: taxableAmount = the part with a
   * rate > 0, exemptAmount = the 0% part (Week 9 Task 4), taxValue =
   * toBase(taxValue) (a return at its invoice's rate, negative); a
   * one-rate document keeps taxableAmount = toBase(subTotal - discountValue).
   * exemptSales / exemptPurchases and byRate: over ALL the POSTED documents
   * of the period (vat-report.ts). matchesLedger = the documents' tax
   * (SI - SR) = outputTax AND (PI - PR) = inputTax. ONE groupBy + one query
   * per document type (with its lines' lineTotal / taxPercent).
   */
  async vat(query: VatReportQueryDto) {
    const period = reportPeriod(query);
    const date =
      period.dateFrom || period.dateTo
        ? {
            ...(period.dateFrom && { gte: period.dateFrom }),
            ...(period.dateTo && { lte: period.dateTo }),
          }
        : undefined;
    // ALL the posted documents (Week 9 Task 4: the exempt part also counts
    // those with taxValue 0); documents[] keeps taxValue != 0 (vatSums)
    const posted = {
      status: DocumentStatus.POSTED,
      deletedAt: null,
    };
    const amounts = {
      id: true,
      code: true,
      subTotal: true,
      discountValue: true,
      taxValue: true,
      lines: {
        select: { lineTotal: true, taxPercent: true },
        orderBy: { id: 'asc' },
      },
    } as const;
    const [vatAccounts, totals, si, sr, pi, pr] = await Promise.all([
      this.prisma.account.findMany({
        where: {
          systemKey: {
            in: [SystemAccount.VAT_OUTPUT, SystemAccount.VAT_INPUT],
          },
        },
        select: { id: true, systemKey: true },
      }),
      accountTotals(this.prisma, {
        dateFrom: query.dateFrom,
        dateTo: query.dateTo,
      }),
      this.prisma.salesInvoice.findMany({
        where: { ...posted, invoiceDate: date },
        select: { ...amounts, invoiceDate: true, exchangeRate: true },
      }),
      this.prisma.salesReturn.findMany({
        where: { ...posted, returnDate: date },
        select: {
          ...amounts,
          returnDate: true,
          salesInvoice: { select: { exchangeRate: true } },
        },
      }),
      this.prisma.purchaseInvoice.findMany({
        where: { ...posted, invoiceDate: date },
        select: { ...amounts, invoiceDate: true, exchangeRate: true },
      }),
      this.prisma.purchaseReturn.findMany({
        where: { ...posted, returnDate: date },
        select: {
          ...amounts,
          returnDate: true,
          purchaseInvoice: { select: { exchangeRate: true } },
        },
      }),
    ]);

    const balance = (key: SystemAccount, nature: 'DEBIT' | 'CREDIT') => {
      const id = vatAccounts.find((a) => a.systemKey === key)?.id;
      const t = id ? totals.get(id) : undefined;
      return t ? signed(nature, t.debit, t.credit) : ZERO;
    };
    const outputTax = balance(SystemAccount.VAT_OUTPUT, 'CREDIT');
    const inputTax = balance(SystemAccount.VAT_INPUT, 'DEBIT');

    const sums = vatSums([
      ...si.map((d) => ({
        ...d,
        type: 'SI' as const,
        date: d.invoiceDate,
        rate: d.exchangeRate,
      })),
      ...sr.map((d) => ({
        ...d,
        type: 'SR' as const,
        date: d.returnDate,
        rate: returnRate(d.salesInvoice),
      })),
      ...pi.map((d) => ({
        ...d,
        type: 'PI' as const,
        date: d.invoiceDate,
        rate: d.exchangeRate,
      })),
      ...pr.map((d) => ({
        ...d,
        type: 'PR' as const,
        date: d.returnDate,
        rate: returnRate(d.purchaseInvoice),
      })),
    ]);

    return ok('VAT report returned successfully', {
      dateFrom: query.dateFrom ?? null,
      dateTo: query.dateTo ?? null,
      outputTax: money(outputTax),
      inputTax: money(inputTax),
      netVat: money(outputTax.minus(inputTax)),
      taxableSales: money(sums.taxableSales),
      taxablePurchases: money(sums.taxablePurchases),
      exemptSales: money(sums.exemptSales),
      exemptPurchases: money(sums.exemptPurchases),
      byRate: sums.byRate.map((r) => ({
        taxPercent: r.taxPercent.toString(),
        taxableSales: money(r.taxableSales),
        salesTax: money(r.salesTax),
        taxablePurchases: money(r.taxablePurchases),
        purchasesTax: money(r.purchasesTax),
      })),
      documents: sums.documents.map((d) => ({
        type: d.type,
        id: d.id,
        code: d.code,
        date: ymdOf(d.date),
        taxableAmount: money(d.taxableAmount),
        exemptAmount: money(d.exemptAmount),
        taxValue: money(d.taxValue),
      })),
      matchesLedger:
        sums.salesTax.equals(outputTax) && sums.purchasesTax.equals(inputTax),
    });
  }

  // ------------------------------------------------------------ aging (Task 7)

  /**
   * GET /reports/aging?type&asOf&customerId&supplierId (أعمار الديون,
   * decision 12). NOT branch-scoped. 3 queries in all, none per party:
   *   1. the lines of the control account (CUSTOMERS 1103 / SUPPLIERS 2101)
   *      with their party, entry POSTED and isReversal false (a cancelled
   *      entry and its reversal are both left out: they cancel each other),
   *      entryDate <= asOf (= the counted lines of balances.ts up to asOf,
   *      minus those pairs);
   *   2. the invoices / returns of those entries (dueDate; the invoice of a
   *      return) and the parties' code / name;
   *   3. the parties' balances up to asOf (customerBalances /
   *      supplierBalances, ONE groupBy): every row's balance must equal it,
   *      else 500 (a bug, never a wrong report).
   * Net per entry per party (customer debit - credit, supplier credit -
   * debit; 0 dropped, e.g. a CASH invoice), reference = sourceCode, then
   * ageParty() (aging-allocation.ts, pure). A party with balance 0 and no
   * advance is not listed. Rows: largest balance first, then code.
   */
  async aging(query: AgingReportQueryDto) {
    const asOf = query.asOf ?? ymdOf(cairoDate());
    const customers = query.type === 'customers';
    await assertHistoryId(this.prisma.customer, 'Customer', query.customerId);
    await assertHistoryId(this.prisma.supplier, 'Supplier', query.supplierId);

    const lines = await this.prisma.journalLine.findMany({
      where: {
        AND: [
          countedLine({ dateTo: asOf }),
          {
            journalEntry: {
              status: DocumentStatus.POSTED,
              isReversal: false,
            },
          },
        ],
        account: {
          systemKey: customers
            ? SystemAccount.CUSTOMERS
            : SystemAccount.SUPPLIERS,
        },
        ...(customers
          ? { customerId: query.customerId ?? { not: null } }
          : { supplierId: query.supplierId ?? { not: null } }),
        ...(customers && query.supplierId && { supplierId: query.supplierId }),
        ...(!customers && query.customerId && { customerId: query.customerId }),
      },
      select: {
        debit: true,
        credit: true,
        customerId: true,
        supplierId: true,
        journalEntry: {
          select: {
            id: true,
            code: true,
            entryDate: true,
            sourceType: true,
            sourceId: true,
            sourceCode: true,
          },
        },
      },
    });

    // the net of every entry per party
    type Net = {
      partyId: string;
      entry: (typeof lines)[number]['journalEntry'];
      amount: Decimal;
    };
    const nets = new Map<string, Net>();
    for (const l of lines) {
      const partyId = (customers ? l.customerId : l.supplierId)!;
      const key = `${partyId}:${l.journalEntry.id}`;
      const amount = customers
        ? l.debit.minus(l.credit)
        : l.credit.minus(l.debit);
      const net = nets.get(key);
      if (net) net.amount = net.amount.plus(amount);
      else nets.set(key, { partyId, entry: l.journalEntry, amount });
    }
    const kept = [...nets.values()].filter((n) => !n.amount.isZero());
    const partyIds = [...new Set(kept.map((n) => n.partyId))];
    const idsOf = (type: JournalSource) => [
      ...new Set(
        kept
          .filter((n) => n.entry.sourceType === type && n.entry.sourceId)
          .map((n) => n.entry.sourceId!),
      ),
    ];

    // the debts' dueDate, the returns' invoice, the parties, their balances
    const select = { id: true, code: true, name: true } as const;
    const [invoices, returns, parties, balances] = customers
      ? await Promise.all([
          this.prisma.salesInvoice.findMany({
            where: { id: { in: idsOf(JournalSource.SI) } },
            select: { id: true, dueDate: true },
          }),
          this.prisma.salesReturn
            .findMany({
              where: { id: { in: idsOf(JournalSource.SR) } },
              select: { id: true, salesInvoiceId: true },
            })
            .then((r) =>
              r.map((x) => ({ id: x.id, invoiceId: x.salesInvoiceId })),
            ),
          this.prisma.customer.findMany({
            where: { id: { in: partyIds } },
            select,
          }),
          customerBalances(this.prisma, partyIds, { dateTo: asOf }),
        ])
      : await Promise.all([
          this.prisma.purchaseInvoice.findMany({
            where: { id: { in: idsOf(JournalSource.PI) } },
            select: { id: true, dueDate: true },
          }),
          this.prisma.purchaseReturn
            .findMany({
              where: { id: { in: idsOf(JournalSource.PR) } },
              select: { id: true, purchaseInvoiceId: true },
            })
            .then((r) =>
              r.map((x) => ({ id: x.id, invoiceId: x.purchaseInvoiceId })),
            ),
          this.prisma.supplier.findMany({
            where: { id: { in: partyIds } },
            select,
          }),
          supplierBalances(this.prisma, partyIds, { dateTo: asOf }),
        ]);
    const dueDate = new Map(invoices.map((i) => [i.id, i.dueDate]));
    const invoiceOfReturn = new Map(returns.map((r) => [r.id, r.invoiceId]));
    const invoiceType = customers ? JournalSource.SI : JournalSource.PI;
    const returnType = customers ? JournalSource.SR : JournalSource.PR;

    const itemsOf = new Map<string, AgingItem[]>();
    for (const n of kept) {
      const e = n.entry;
      const invoiceId = e.sourceType === invoiceType ? e.sourceId : null;
      const returnId = e.sourceType === returnType ? e.sourceId : null;
      const item: AgingItem = {
        ref: e.sourceCode ?? e.code,
        // a debt is dated by its invoice's dueDate when it has one
        date: (invoiceId && dueDate.get(invoiceId)) || e.entryDate,
        amount: n.amount,
        invoiceId,
        settles: returnId ? (invoiceOfReturn.get(returnId) ?? null) : null,
      };
      const list = itemsOf.get(n.partyId);
      if (list) list.push(item);
      else itemsOf.set(n.partyId, [item]);
    }

    const asOfDate = new Date(`${asOf}T00:00:00.000Z`);
    const rows: (AgingResult & { party: (typeof parties)[number] })[] = [];
    for (const party of parties) {
      const r = ageParty(itemsOf.get(party.id) ?? [], asOfDate);
      const ledger = balances.get(party.id) ?? ZERO;
      if (!r.balance.equals(ledger)) {
        throw new InternalServerErrorException(
          `Aging of ${party.code} is ${money(r.balance)} but its balance is ${money(ledger)}`,
        );
      }
      if (r.balance.isZero() && r.advance.isZero()) continue;
      rows.push({ ...r, party });
    }
    rows.sort(
      (a, b) =>
        b.balance.comparedTo(a.balance) ||
        a.party.code.localeCompare(b.party.code),
    );

    const KEYS = [
      'balance',
      'd0_30',
      'd31_60',
      'd61_90',
      'over90',
      'advance',
    ] as const;
    const totals = Object.fromEntries(
      KEYS.map((k) => [k, money(rows.reduce((s, r) => s.plus(r[k]), ZERO))]),
    );
    return ok('Aging report returned successfully', {
      type: query.type,
      asOf,
      rows: rows.map((r) => ({
        partyId: r.party.id,
        code: r.party.code,
        name: r.party.name,
        ...Object.fromEntries(KEYS.map((k) => [k, money(r[k])])),
        oldestDocument: r.oldestDocument,
        oldestDays: r.oldestDays,
      })),
      totals,
    });
  }
}
