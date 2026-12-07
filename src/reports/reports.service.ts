import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '../../generated/prisma/client.js';
import {
  DocumentStatus,
  PaymentType,
  VoucherType,
} from '../../generated/prisma/enums.js';
import type { AuthUser } from '../guards/auth.guard';
import { ok } from '../utils/response/response';
import { cairoDate, toDate } from '../utils/document/document-lines';
import { countedLine, money } from '../journal/balances';
import { returnRate, toBase } from '../journal/document-entries';
import { margin, reportBranch } from './report-query';
import { DailyReportQueryDto } from './dto/daily-report-query.dto';

type Decimal = Prisma.Decimal;
const ZERO = new Prisma.Decimal(0);
const dec = (v: Prisma.Decimal | null | undefined) => v ?? ZERO;

/** "2026-11-30" of a @db.Date value. */
const ymdOf = (d: Date) => d.toISOString().slice(0, 10);

/** The amounts of a group of trade documents (sales.cash, sales.returns ...). */
interface DocSums {
  count: number;
  amount: Decimal; // base(subTotal - discountValue): before tax
  taxValue: Decimal; // base(taxValue)
  totalWithTax: Decimal; // base(netTotal)
}

const emptySums = (): DocSums => ({
  count: 0,
  amount: ZERO,
  taxValue: ZERO,
  totalWithTax: ZERO,
});

/** One trade document in the base currency (the same m2(x x rate) as its entry). */
interface BaseDoc {
  amount: Decimal;
  taxValue: Decimal;
  totalWithTax: Decimal;
}

function toBaseDoc(
  doc: {
    subTotal: Decimal;
    discountValue: Decimal;
    taxValue: Decimal;
    netTotal: Decimal;
  },
  rate: Decimal,
): BaseDoc {
  return {
    amount: toBase(doc.subTotal.minus(doc.discountValue), rate),
    taxValue: toBase(doc.taxValue, rate),
    totalWithTax: toBase(doc.netTotal, rate),
  };
}

function add(sums: DocSums, doc: BaseDoc): void {
  sums.count++;
  sums.amount = sums.amount.plus(doc.amount);
  sums.taxValue = sums.taxValue.plus(doc.taxValue);
  sums.totalWithTax = sums.totalWithTax.plus(doc.totalWithTax);
}

const sumsView = (s: DocSums) => ({
  count: s.count,
  amount: money(s.amount),
  taxValue: money(s.taxValue),
  totalWithTax: money(s.totalWithTax),
});

/** The order of the daily report's document list (then by code). */
const DOC_TYPES = ['SI', 'SR', 'PI', 'PR', 'RV', 'PV'] as const;
type DocType = (typeof DOC_TYPES)[number];

/**
 * Week 6 reports (التقارير). Rule 1: a report only READS: no create /
 * update / delete, no AuditService.log, no table of its own. Every money
 * amount is a string with 2 decimals (money()); the cost keys (totalCost,
 * grossProfit, grossMargin, avgCost, stockValue) are named as such and
 * removed by the CostFieldsInterceptor for a user without cost.view (never
 * here).
 */
@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService) {}

  // ------------------------------------------------------------ daily (Task 3)

  /**
   * GET /reports/daily?date&branchId: one day of one branch (or of the whole
   * company). date = the document date (none = today in Cairo, from the
   * clock); branchId through reportBranch() (null = every branch).
   *   sales      POSTED sales invoices (invoiceDate = the day) by payment type
   *              + POSTED sales returns (returnDate = the day; at their
   *              invoice's rate); net = cash + credit - returns
   *   cash       every isCash account: opening = counted lines before the
   *              day, in / out = debits / credits of the day, the day's lines
   *              by entry code; an account with opening 0 and no line that
   *              day is not listed. Lines of the branch (the line's branchId).
   *   profit     netSales = sales.net.amount, totalCost = invoices' totalCost
   *              - returns' totalCost, grossProfit, grossMargin
   *   newCredit  the day's CREDIT sales invoices
   *   documents  the day's POSTED SI SR PI PR RV PV, by type then code
   * Queries: one per document type + 3 on the journal lines; none per document.
   */
  async daily(query: DailyReportQueryDto, user: AuthUser) {
    const day = query.date ? toDate(query.date) : cairoDate();
    const ymd = ymdOf(day);
    const branchId = await reportBranch(this.prisma, user, query.branchId);
    const inBranch = branchId ? { branchId } : {};
    const posted = { status: DocumentStatus.POSTED, deletedAt: null };
    const amounts = {
      subTotal: true,
      discountValue: true,
      taxValue: true,
      netTotal: true,
    } as const;
    const createdByUser = { select: { username: true } };

    // reads on the pool (not a tx): in parallel
    const [
      branch,
      salesInvoices,
      salesReturns,
      purchaseInvoices,
      purchaseReturns,
      vouchers,
    ] = await Promise.all([
      branchId
        ? this.prisma.branch.findFirst({
            where: { id: branchId },
            select: { id: true, code: true, name: true },
          })
        : null,
      this.prisma.salesInvoice.findMany({
        where: { ...posted, ...inBranch, invoiceDate: day },
        select: {
          id: true,
          code: true,
          paymentType: true,
          exchangeRate: true,
          ...amounts,
          paidAmount: true,
          remainingAmount: true,
          totalCost: true,
          customer: { select: { name: true } },
          createdByUser,
        },
        orderBy: { code: 'asc' },
      }),
      this.prisma.salesReturn.findMany({
        where: { ...posted, ...inBranch, returnDate: day },
        select: {
          id: true,
          code: true,
          ...amounts,
          totalCost: true,
          salesInvoice: { select: { exchangeRate: true } },
          createdByUser,
        },
        orderBy: { code: 'asc' },
      }),
      this.prisma.purchaseInvoice.findMany({
        where: { ...posted, ...inBranch, invoiceDate: day },
        select: {
          id: true,
          code: true,
          exchangeRate: true,
          netTotal: true,
          createdByUser,
        },
        orderBy: { code: 'asc' },
      }),
      this.prisma.purchaseReturn.findMany({
        where: { ...posted, ...inBranch, returnDate: day },
        select: {
          id: true,
          code: true,
          netTotal: true,
          purchaseInvoice: { select: { exchangeRate: true } },
          createdByUser,
        },
        orderBy: { code: 'asc' },
      }),
      this.prisma.voucher.findMany({
        where: { ...posted, ...inBranch, voucherDate: day },
        select: {
          id: true,
          code: true,
          voucherType: true,
          amount: true,
          createdByUser,
        },
        orderBy: { code: 'asc' },
      }),
    ]);

    // ---- sales + profit + newCredit
    const cash = emptySums();
    const credit = emptySums();
    let creditPaid = ZERO;
    let invoicesCost = ZERO;
    const newCredit: object[] = [];
    const documents: Record<DocType, object[]> = {
      SI: [],
      SR: [],
      PI: [],
      PR: [],
      RV: [],
      PV: [],
    };
    for (const inv of salesInvoices) {
      const rate = inv.exchangeRate;
      const b = toBaseDoc(inv, rate);
      invoicesCost = invoicesCost.plus(inv.totalCost); // already base currency
      if (inv.paymentType === PaymentType.CREDIT) {
        add(credit, b);
        const paid = toBase(inv.paidAmount, rate);
        creditPaid = creditPaid.plus(paid);
        newCredit.push({
          id: inv.id,
          code: inv.code,
          customerName: inv.customer.name,
          netTotal: money(b.totalWithTax),
          paidAmount: money(paid),
          remainingAmount: money(toBase(inv.remainingAmount, rate)),
        });
      } else {
        add(cash, b);
      }
      documents.SI.push(
        docView('SI', inv, inv.createdByUser.username, b.totalWithTax),
      );
    }

    const returns = emptySums();
    let returnsCost = ZERO;
    for (const r of salesReturns) {
      const b = toBaseDoc(r, returnRate(r.salesInvoice));
      add(returns, b);
      returnsCost = returnsCost.plus(r.totalCost);
      documents.SR.push(
        docView('SR', r, r.createdByUser.username, b.totalWithTax),
      );
    }

    for (const p of purchaseInvoices) {
      documents.PI.push(
        docView(
          'PI',
          p,
          p.createdByUser.username,
          toBase(p.netTotal, p.exchangeRate),
        ),
      );
    }
    for (const p of purchaseReturns) {
      documents.PR.push(
        docView(
          'PR',
          p,
          p.createdByUser.username,
          toBase(p.netTotal, returnRate(p.purchaseInvoice)),
        ),
      );
    }
    for (const v of vouchers) {
      const type = v.voucherType === VoucherType.RECEIPT ? 'RV' : 'PV';
      documents[type].push(
        docView(type, v, v.createdByUser.username, v.amount),
      );
    }

    const net = {
      amount: cash.amount.plus(credit.amount).minus(returns.amount),
      taxValue: cash.taxValue.plus(credit.taxValue).minus(returns.taxValue),
      totalWithTax: cash.totalWithTax
        .plus(credit.totalWithTax)
        .minus(returns.totalWithTax),
    };
    const totalCost = invoicesCost.minus(returnsCost);
    const grossProfit = net.amount.minus(totalCost);

    return ok('Daily report returned successfully', {
      date: ymd,
      branch: branch ?? null,
      sales: {
        cash: sumsView(cash),
        credit: { ...sumsView(credit), paidAmount: money(creditPaid) },
        returns: sumsView(returns),
        net: {
          amount: money(net.amount),
          taxValue: money(net.taxValue),
          totalWithTax: money(net.totalWithTax),
        },
      },
      cash: await this.dailyCash(ymd, branchId),
      profit: {
        netSales: money(net.amount),
        totalCost: money(totalCost),
        grossProfit: money(grossProfit),
        grossMargin: margin(grossProfit, net.amount),
      },
      newCredit,
      documents: DOC_TYPES.flatMap((t) => documents[t]),
    });
  }

  /**
   * The cash part of the daily report: every isCash account (الخزنة والبنك)
   * from the counted lines (countedLine(), rule 3) of the branch (the line's
   * branchId; null = every branch). 3 queries: the accounts, ONE groupBy for
   * the opening balances (lines before the day), the day's lines.
   */
  private async dailyCash(ymd: string, branchId: string | null) {
    const accounts = await this.prisma.account.findMany({
      where: { isCash: true, isGroup: false, deletedAt: null },
      select: { id: true, code: true, name: true },
      orderBy: { code: 'asc' },
    });
    const ids = accounts.map((a) => a.id);
    const lineWhere = {
      accountId: { in: ids },
      ...(branchId && { branchId }),
    };
    const [before, dayLines] = await Promise.all([
      this.prisma.journalLine.groupBy({
        by: ['accountId'],
        where: { ...lineWhere, ...countedLine({ before: ymd }) },
        _sum: { debit: true, credit: true },
      }),
      this.prisma.journalLine.findMany({
        where: { ...lineWhere, ...countedLine({ dateFrom: ymd, dateTo: ymd }) },
        select: {
          accountId: true,
          debit: true,
          credit: true,
          description: true,
          journalEntry: {
            select: {
              code: true,
              sourceType: true,
              sourceCode: true,
              description: true,
            },
          },
        },
        orderBy: [{ journalEntry: { code: 'asc' } }, { lineNo: 'asc' }],
      }),
    ]);
    const opening = new Map(
      before.map((r) => [
        r.accountId,
        dec(r._sum.debit).minus(dec(r._sum.credit)),
      ]),
    );

    const out: object[] = [];
    for (const a of accounts) {
      const lines = dayLines.filter((l) => l.accountId === a.id);
      const openingBalance = opening.get(a.id) ?? ZERO;
      if (openingBalance.isZero() && lines.length === 0) continue;
      let cashIn = ZERO;
      let cashOut = ZERO;
      for (const l of lines) {
        cashIn = cashIn.plus(l.debit);
        cashOut = cashOut.plus(l.credit);
      }
      out.push({
        accountId: a.id,
        code: a.code,
        name: a.name,
        openingBalance: money(openingBalance),
        cashIn: money(cashIn),
        cashOut: money(cashOut),
        closingBalance: money(openingBalance.plus(cashIn).minus(cashOut)),
        lines: lines.map((l) => ({
          entryCode: l.journalEntry.code,
          sourceType: l.journalEntry.sourceType,
          sourceCode: l.journalEntry.sourceCode,
          description: l.description ?? l.journalEntry.description,
          cashIn: money(l.debit),
          cashOut: money(l.credit),
        })),
      });
    }
    return out;
  }
}

/** One document of the daily list. amount = in the base currency. */
function docView(
  type: DocType,
  doc: { id: string; code: string },
  createdBy: string,
  amount: Decimal,
) {
  return { type, id: doc.id, code: doc.code, createdBy, amount: money(amount) };
}
