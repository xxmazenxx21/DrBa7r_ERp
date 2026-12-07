import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '../../generated/prisma/client.js';
import { AccountType, DocumentStatus } from '../../generated/prisma/enums.js';
import { ok } from '../utils/response/response';
import { cairoDate } from '../utils/document/document-lines';
import {
  COST_OF_SALES_GROUP_ID,
  SystemAccount,
} from '../utils/accounting/system-accounts';
import {
  accountTotals,
  money,
  natureOf,
  signed,
  type Totals,
} from '../journal/balances';
import { returnRate, toBase } from '../journal/document-entries';
import { assertQueryId, reportPeriod } from './report-query';
import {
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
 * statement, balance sheet, VAT. NOT branch-scoped (like the trial balance:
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
   * SI / SR / PI / PR of the period (their own date) with taxValue != 0:
   * taxableAmount = toBase(subTotal - discountValue), taxValue =
   * toBase(taxValue) (a return at its invoice's rate, negative), by date
   * then code. matchesLedger = the documents' tax (SI - SR) = outputTax AND
   * (PI - PR) = inputTax. ONE groupBy + one query per document type.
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
    const posted = {
      status: DocumentStatus.POSTED,
      deletedAt: null,
      taxValue: { not: 0 },
    };
    const amounts = {
      id: true,
      code: true,
      subTotal: true,
      discountValue: true,
      taxValue: true,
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

    type Doc = {
      type: 'SI' | 'SR' | 'PI' | 'PR';
      id: string;
      code: string;
      date: Date;
      taxableAmount: Decimal;
      taxValue: Decimal;
    };
    const docOf = (
      type: Doc['type'],
      d: {
        id: string;
        code: string;
        subTotal: Decimal;
        discountValue: Decimal;
        taxValue: Decimal;
      },
      date: Date,
      rate: Decimal,
      sign: 1 | -1,
    ): Doc => ({
      type,
      id: d.id,
      code: d.code,
      date,
      taxableAmount: toBase(d.subTotal.minus(d.discountValue), rate).times(
        sign,
      ),
      taxValue: toBase(d.taxValue, rate).times(sign),
    });
    const documents = [
      ...si.map((d) => docOf('SI', d, d.invoiceDate, d.exchangeRate, 1)),
      ...sr.map((d) =>
        docOf('SR', d, d.returnDate, returnRate(d.salesInvoice), -1),
      ),
      ...pi.map((d) => docOf('PI', d, d.invoiceDate, d.exchangeRate, 1)),
      ...pr.map((d) =>
        docOf('PR', d, d.returnDate, returnRate(d.purchaseInvoice), -1),
      ),
    ].sort(
      (a, b) =>
        a.date.getTime() - b.date.getTime() || a.code.localeCompare(b.code),
    );
    const sum = (types: Doc['type'][], key: 'taxableAmount' | 'taxValue') =>
      documents
        .filter((d) => types.includes(d.type))
        .reduce((s, d) => s.plus(d[key]), ZERO);
    const salesTax = sum(['SI', 'SR'], 'taxValue');
    const purchasesTax = sum(['PI', 'PR'], 'taxValue');

    return ok('VAT report returned successfully', {
      dateFrom: query.dateFrom ?? null,
      dateTo: query.dateTo ?? null,
      outputTax: money(outputTax),
      inputTax: money(inputTax),
      netVat: money(outputTax.minus(inputTax)),
      taxableSales: money(sum(['SI', 'SR'], 'taxableAmount')),
      taxablePurchases: money(sum(['PI', 'PR'], 'taxableAmount')),
      documents: documents.map((d) => ({
        type: d.type,
        id: d.id,
        code: d.code,
        date: ymdOf(d.date),
        taxableAmount: money(d.taxableAmount),
        taxValue: money(d.taxValue),
      })),
      matchesLedger:
        salesTax.equals(outputTax) && purchasesTax.equals(inputTax),
    });
  }
}
