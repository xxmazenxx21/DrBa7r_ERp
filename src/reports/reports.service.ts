import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '../../generated/prisma/client.js';
import {
  DocumentStatus,
  ItemType,
  PaymentType,
  VoucherType,
} from '../../generated/prisma/enums.js';
import type { AuthUser } from '../guards/auth.guard';
import { ok } from '../utils/response/response';
import { cairoDate, toDate } from '../utils/document/document-lines';
import { assertWarehouseInScope } from '../utils/permissions/branch-scope';
import { m2 } from '../journal/document-entries';
import { countedLine, money } from '../journal/balances';
import { returnRate, toBase } from '../journal/document-entries';
import {
  assertHistoryId,
  assertQueryId,
  margin,
  reportBranch,
  reportPeriod,
  type ReportPeriod,
} from './report-query';
import {
  groupTrade,
  netOf,
  type Named,
  type TradeDoc,
  type TradeGroupBy,
  type TradeLine,
  type TradeRow,
  type TradeSums,
} from './trade-grouping';
import { allocateExpiry, daysBetween } from './expiry-allocation';
import { DailyReportQueryDto } from './dto/daily-report-query.dto';
import {
  ExpiryReportQueryDto,
  ReorderReportQueryDto,
  StockValueQueryDto,
} from './dto/stock-report-query.dto';
import { SalesReportQueryDto } from './dto/sales-report-query.dto';
import { PurchasesReportQueryDto } from './dto/purchases-report-query.dto';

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

/**
 * One trade document in the base currency (the same m2(x x rate) as its
 * entry). Shared with the maintenance report (Week 8 Task 4: chargedNet).
 */
interface BaseDoc {
  amount: Decimal;
  taxValue: Decimal;
  totalWithTax: Decimal;
}

export function toBaseDoc(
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

/** The @db.Date range of a period (undefined = no date filter). */
function dateRange(period: ReportPeriod): Prisma.DateTimeFilter | undefined {
  if (!period.dateFrom && !period.dateTo) return undefined;
  return {
    ...(period.dateFrom && { gte: period.dateFrom }),
    ...(period.dateTo && { lte: period.dateTo }),
  };
}

const namedSelect = { select: { id: true, code: true, name: true } } as const;
const productSelect = {
  select: {
    id: true,
    code: true,
    name: true,
    category: namedSelect,
  },
} as const;
/** The columns of a document line the grouping reads. */
interface SoldLine {
  lineTotal: Decimal;
  taxPercent: Decimal;
  baseQuantity: Decimal;
  lineCost: Decimal;
  product: Named & { category: Named };
}

const userNamed = (u: { id: string; username: string }): Named => ({
  id: u.id,
  code: null,
  name: u.username,
});

/** The documents of a report from its line rows (one row per line, with its header). */
function docsOf<R>(
  rows: R[],
  docOf: (row: R) => Omit<TradeDoc, 'lines'>,
  lineOf: (row: NoInfer<R>) => TradeLine,
): TradeDoc[] {
  const docs = new Map<string, TradeDoc>();
  for (const row of rows) {
    const head = docOf(row);
    let doc = docs.get(head.id);
    if (!doc) {
      doc = { ...head, lines: [] };
      docs.set(head.id, doc);
    }
    doc.lines.push(lineOf(row));
  }
  return [...docs.values()];
}

/** The product / category filter of a report: on the lines. */
function lineFilter(productId?: string, categoryId?: string) {
  const some = {
    ...(productId && { productId }),
    ...(categoryId && { product: { categoryId } }),
  };
  const keep = (l: TradeLine) =>
    (!productId || l.product.id === productId) &&
    (!categoryId || l.category.id === categoryId);
  return {
    // documents that have at least one such line (all their lines are loaded,
    // for the spread)
    docWhere: Object.keys(some).length > 0 ? { lines: { some } } : {},
    keep,
  };
}

/** The order of the daily report's document list (then by code). */
/** The checked filters of the sales computation (salesTrade). */
export interface SalesFilter {
  period: ReportPeriod;
  branchId: string | null; // from reportBranch(): null = every branch
  warehouseId?: string; // the document's warehouse (a van's sales, Week 7 Task 4)
  customerId?: string;
  productId?: string;
  categoryId?: string;
  userId?: string;
}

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

  // ------------------------------------------------------------ sales / purchases (Task 4)

  /**
   * GET /reports/sales?groupBy&dateFrom&dateTo&branchId&customerId&productId
   * &categoryId&userId (تقرير المبيعات والأرباح): POSTED sales invoices and
   * returns by their own date (invoiceDate / returnDate), net and tax per
   * document in the base currency (the same toBase / returnRate as the
   * entries), spread over its lines by lineTotal (spreadByWeight; the tax of
   * a document with different line rates goes to each rate's lines only,
   * Week 9 Task 4: spreadTax), then grouped (trade-grouping.ts). ONE query
   * for the invoice lines + ONE for the return lines (with their header
   * fields); nothing per document.
   * The totals agree with the journal: netSales = 4101 - 4102, totalCost =
   * 5101, taxValue = 2102 (for the same documents).
   */
  async sales(query: SalesReportQueryDto, user: AuthUser) {
    const period = reportPeriod(query);
    const branchId = await reportBranch(this.prisma, user, query.branchId);
    await assertHistoryId(this.prisma.customer, 'Customer', query.customerId);
    await assertHistoryId(this.prisma.product, 'Product', query.productId);
    await assertHistoryId(this.prisma.categories, 'Category', query.categoryId);
    await assertHistoryId(this.prisma.user, 'User', query.userId);

    const { rows, totals } = await this.salesTrade(
      { ...query, period, branchId },
      query.groupBy,
    );
    const withQuantity = hasQuantity(query.groupBy);
    return ok('Sales report returned successfully', {
      filters: {
        groupBy: query.groupBy,
        dateFrom: query.dateFrom ?? null,
        dateTo: query.dateTo ?? null,
        branchId,
        customerId: query.customerId ?? null,
        productId: query.productId ?? null,
        categoryId: query.categoryId ?? null,
        userId: query.userId ?? null,
      },
      rows: rows.map((r) => ({
        key: r.key,
        code: r.code,
        name: r.name,
        ...salesSums(r, withQuantity),
      })),
      totals: salesSums(totals, false),
    });
  }

  /**
   * The computation of the sales report, ALREADY CHECKED (period, branch
   * from reportBranch(), ids): the rows and totals of groupTrade(). Shared
   * with the Dashboard (Task 7), the fleet costs (Week 7 Task 4, the
   * warehouse filter) and the scrap rate (Week 8 Task 4, soldQty), so the sales rules live in one place.
   */
  async salesTrade(
    filter: SalesFilter,
    groupBy: TradeGroupBy,
  ): Promise<{ rows: TradeRow[]; totals: TradeSums }> {
    const { period, branchId } = filter;
    const query = filter;
    const lines = lineFilter(query.productId, query.categoryId);
    const head = {
      status: DocumentStatus.POSTED,
      deletedAt: null,
      ...(branchId && { branchId }),
      ...(query.warehouseId && { warehouseId: query.warehouseId }),
      ...(query.customerId && { customerId: query.customerId }),
      ...(query.userId && { createdBy: query.userId }),
      ...lines.docWhere,
    };
    const range = dateRange(period);
    const party = namedSelect;
    const createdByUser = { select: { id: true, username: true } };
    const lineCols = {
      id: true,
      lineTotal: true,
      taxPercent: true, // Week 9 Task 4: the tax goes to the taxed lines only
      baseQuantity: true,
      lineCost: true,
      product: productSelect,
    } as const;

    const [invoiceLines, returnLines] = await Promise.all([
      this.prisma.salesInvoiceLine.findMany({
        where: { salesInvoice: { ...head, invoiceDate: range } },
        select: {
          ...lineCols,
          salesInvoice: {
            select: {
              id: true,
              invoiceDate: true,
              exchangeRate: true,
              subTotal: true,
              discountValue: true,
              taxValue: true,
              customer: party,
              branch: namedSelect,
              createdByUser,
            },
          },
        },
        orderBy: [{ salesInvoiceId: 'asc' }, { id: 'asc' }],
      }),
      this.prisma.salesReturnLine.findMany({
        where: { salesReturn: { ...head, returnDate: range } },
        select: {
          ...lineCols,
          salesReturn: {
            select: {
              id: true,
              returnDate: true,
              subTotal: true,
              discountValue: true,
              taxValue: true,
              salesInvoice: { select: { exchangeRate: true } },
              customer: party,
              branch: namedSelect,
              createdByUser,
            },
          },
        },
        orderBy: [{ salesReturnId: 'asc' }, { id: 'asc' }],
      }),
    ]);

    const lineOf = (l: SoldLine): TradeLine => ({
      lineTotal: l.lineTotal,
      taxPercent: l.taxPercent,
      baseQuantity: l.baseQuantity,
      lineCost: l.lineCost,
      product: l.product,
      category: l.product.category,
    });
    const docs = [
      ...docsOf(
        invoiceLines,
        ({ salesInvoice: d }) => ({
          id: d.id,
          isReturn: false,
          date: d.invoiceDate,
          rate: d.exchangeRate,
          subTotal: d.subTotal,
          discountValue: d.discountValue,
          taxValue: d.taxValue,
          party: d.customer,
          branch: d.branch,
          user: userNamed(d.createdByUser),
        }),
        lineOf,
      ),
      ...docsOf(
        returnLines,
        ({ salesReturn: d }) => ({
          id: d.id,
          isReturn: true,
          date: d.returnDate,
          rate: returnRate(d.salesInvoice),
          subTotal: d.subTotal,
          discountValue: d.discountValue,
          taxValue: d.taxValue,
          party: d.customer,
          branch: d.branch,
          user: userNamed(d.createdByUser),
        }),
        lineOf,
      ),
    ];

    return groupTrade(docs, groupBy, lines.keep);
  }

  /**
   * GET /reports/purchases?groupBy&dateFrom&dateTo&branchId&supplierId
   * &productId&categoryId (تقرير المشتريات): the same computation as sales on
   * the POSTED purchase invoices and returns (a return at returnRate(its
   * invoice): an unlinked return = 1, like its entry). No cost keys: a
   * purchase IS the cost. taxValue agrees with 1105 for the same documents.
   */
  async purchases(query: PurchasesReportQueryDto, user: AuthUser) {
    const period = reportPeriod(query);
    const branchId = await reportBranch(this.prisma, user, query.branchId);
    await assertHistoryId(this.prisma.supplier, 'Supplier', query.supplierId);
    await assertHistoryId(this.prisma.product, 'Product', query.productId);
    await assertHistoryId(this.prisma.categories, 'Category', query.categoryId);

    const lines = lineFilter(query.productId, query.categoryId);
    const head = {
      status: DocumentStatus.POSTED,
      deletedAt: null,
      ...(branchId && { branchId }),
      ...(query.supplierId && { supplierId: query.supplierId }),
      ...lines.docWhere,
    };
    const range = dateRange(period);
    const createdByUser = { select: { id: true, username: true } };
    const lineCols = {
      id: true,
      lineTotal: true,
      taxPercent: true, // Week 9 Task 4: the tax goes to the taxed lines only
      baseQuantity: true,
      product: productSelect,
    } as const;

    const [invoiceLines, returnLines] = await Promise.all([
      this.prisma.purchaseInvoiceLine.findMany({
        where: { purchaseInvoice: { ...head, invoiceDate: range } },
        select: {
          ...lineCols,
          purchaseInvoice: {
            select: {
              id: true,
              invoiceDate: true,
              exchangeRate: true,
              subTotal: true,
              discountValue: true,
              taxValue: true,
              supplier: namedSelect,
              branch: namedSelect,
              createdByUser,
            },
          },
        },
        orderBy: [{ purchaseInvoiceId: 'asc' }, { id: 'asc' }],
      }),
      this.prisma.purchaseReturnLine.findMany({
        where: { purchaseReturn: { ...head, returnDate: range } },
        select: {
          ...lineCols,
          purchaseReturn: {
            select: {
              id: true,
              returnDate: true,
              subTotal: true,
              discountValue: true,
              taxValue: true,
              purchaseInvoice: { select: { exchangeRate: true } },
              supplier: namedSelect,
              branch: namedSelect,
              createdByUser,
            },
          },
        },
        orderBy: [{ purchaseReturnId: 'asc' }, { id: 'asc' }],
      }),
    ]);

    const lineOf = (l: Omit<SoldLine, 'lineCost'>): TradeLine => ({
      lineTotal: l.lineTotal,
      taxPercent: l.taxPercent,
      baseQuantity: l.baseQuantity,
      lineCost: ZERO, // not used: purchases have no cost keys
      product: l.product,
      category: l.product.category,
    });
    const docs = [
      ...docsOf(
        invoiceLines,
        ({ purchaseInvoice: d }) => ({
          id: d.id,
          isReturn: false,
          date: d.invoiceDate,
          rate: d.exchangeRate,
          subTotal: d.subTotal,
          discountValue: d.discountValue,
          taxValue: d.taxValue,
          party: d.supplier,
          branch: d.branch,
          user: userNamed(d.createdByUser),
        }),
        lineOf,
      ),
      ...docsOf(
        returnLines,
        ({ purchaseReturn: d }) => ({
          id: d.id,
          isReturn: true,
          date: d.returnDate,
          rate: returnRate(d.purchaseInvoice), // decision 15: unlinked = 1
          subTotal: d.subTotal,
          discountValue: d.discountValue,
          taxValue: d.taxValue,
          party: d.supplier,
          branch: d.branch,
          user: userNamed(d.createdByUser),
        }),
        lineOf,
      ),
    ];

    const { rows, totals } = groupTrade(docs, query.groupBy, lines.keep);
    const withQuantity = hasQuantity(query.groupBy);
    return ok('Purchases report returned successfully', {
      filters: {
        groupBy: query.groupBy,
        dateFrom: query.dateFrom ?? null,
        dateTo: query.dateTo ?? null,
        branchId,
        supplierId: query.supplierId ?? null,
        productId: query.productId ?? null,
        categoryId: query.categoryId ?? null,
      },
      rows: rows.map((r) => ({
        key: r.key,
        code: r.code,
        name: r.name,
        ...purchasesSums(r, withQuantity),
      })),
      totals: purchasesSums(totals, false),
    });
  }

  // ------------------------------------------------------------ stock (Task 5)

  /**
   * The ProductInventory filter of a stock report: the branch through
   * reportBranch() (null = every branch), ?warehouseId through
   * assertWarehouseInScope (another branch -> 403 field warehouseId) then
   * assertQueryId (missing / deleted -> 404 "Warehouse with id X not found").
   */
  private async stockScope(
    user: AuthUser,
    query: { branchId?: string; warehouseId?: string },
  ): Promise<Prisma.ProductInventoryWhereInput> {
    const branchId = await reportBranch(this.prisma, user, query.branchId);
    if (query.warehouseId) {
      await assertWarehouseInScope(
        this.prisma,
        user,
        query.warehouseId,
        'warehouseId',
      );
      await assertQueryId(
        this.prisma.inventory,
        'Warehouse',
        query.warehouseId,
      );
    }
    return {
      deletedAt: null,
      ...(branchId && { inventory: { branchId } }),
      ...(query.warehouseId && { inventoryId: query.warehouseId }),
    };
  }

  /**
   * GET /reports/stock-value?branchId&warehouseId&categoryId (قيمة المخزون):
   * the CURRENT balance of the active ProductInventory rows with quantity
   * != 0 of STOCK items; avgCost = costPrice, stockValue = m2(quantity x
   * costPrice) per row; per warehouse and grand totals = the sums of the
   * rows. Ordered by warehouse (name) then product code. ONE query.
   * (1104 in the journal can differ by a rounding cent: the integrity check
   * shows it, the report doesn't try to fix it.)
   */
  async stockValue(query: StockValueQueryDto, user: AuthUser) {
    const where = await this.stockScope(user, query);
    await assertHistoryId(this.prisma.categories, 'Category', query.categoryId);
    const stock = await this.prisma.productInventory.findMany({
      where: {
        ...where,
        quantity: { not: 0 },
        product: {
          itemType: ItemType.STOCK,
          ...(query.categoryId && { categoryId: query.categoryId }),
        },
      },
      select: {
        quantity: true,
        costPrice: true,
        inventory: { select: { id: true, name: true, branchId: true } },
        product: {
          select: {
            id: true,
            code: true,
            name: true,
            category: { select: { name: true } },
          },
        },
      },
      orderBy: [
        { inventory: { name: 'asc' } },
        { inventoryId: 'asc' },
        { product: { code: 'asc' } },
      ],
    });

    const warehouses = new Map<
      string,
      { warehouseId: string; warehouseName: string; stockValue: Decimal }
    >();
    let total = ZERO;
    const rows = stock.map((r) => {
      const value = m2(r.quantity.times(r.costPrice));
      total = total.plus(value);
      const w = warehouses.get(r.inventory.id) ?? {
        warehouseId: r.inventory.id,
        warehouseName: r.inventory.name,
        stockValue: ZERO,
      };
      w.stockValue = w.stockValue.plus(value);
      warehouses.set(r.inventory.id, w);
      return {
        warehouseId: r.inventory.id,
        warehouseName: r.inventory.name,
        branchId: r.inventory.branchId,
        productId: r.product.id,
        productCode: r.product.code,
        productName: r.product.name,
        categoryName: r.product.category.name,
        quantity: r.quantity.toString(),
        avgCost: r.costPrice.toString(),
        stockValue: money(value),
      };
    });
    return ok('Stock value report returned successfully', {
      rows,
      warehouses: [...warehouses.values()].map((w) => ({
        ...w,
        stockValue: money(w.stockValue),
      })),
      totals: { stockValue: money(total) },
    });
  }

  /**
   * GET /reports/reorder?branchId&warehouseId (حد الطلب): per warehouse, the
   * active STOCK items with reorderLimit > 0 that have an active
   * ProductInventory row there with quantity <= reorderLimit; shortage =
   * reorderLimit - quantity; largest shortage first. The damaged-goods
   * warehouses are skipped (Week 8 Task 2). ONE query (a column
   * can't be compared with another in a Prisma where: the "<=" is checked
   * here on the loaded rows).
   */
  async reorder(query: ReorderReportQueryDto, user: AuthUser) {
    const rows = await this.reorderRows(await this.stockScope(user, query));
    return ok('Reorder report returned successfully', {
      rows,
      count: rows.length,
    });
  }

  /**
   * The rows of the reorder report for a scope ALREADY CHECKED (stockScope()
   * or { deletedAt: null, inventory: { branchId } }). Shared with the
   * Dashboard's lowStock (Task 7).
   */
  async reorderRows(where: Prisma.ProductInventoryWhereInput) {
    const stock = await this.prisma.productInventory.findMany({
      where: {
        ...where,
        // Week 8 Task 2: nobody reorders into the damaged-goods warehouse
        AND: [{ inventory: { isDamaged: false } }],
        product: {
          deletedAt: null,
          itemType: ItemType.STOCK,
          reorderLimit: { gt: 0 },
        },
      },
      select: {
        quantity: true,
        inventory: { select: { id: true, name: true } },
        product: {
          select: { id: true, code: true, name: true, reorderLimit: true },
        },
      },
      orderBy: [
        { inventory: { name: 'asc' } },
        { inventoryId: 'asc' },
        { product: { code: 'asc' } },
      ],
    });
    const rows = stock
      .filter((r) => r.quantity.lte(r.product.reorderLimit))
      .map((r) => ({
        warehouseId: r.inventory.id,
        warehouseName: r.inventory.name,
        productId: r.product.id,
        productCode: r.product.code,
        productName: r.product.name,
        quantity: r.quantity,
        reorderLimit: r.product.reorderLimit,
        shortage: r.product.reorderLimit.minus(r.quantity),
      }))
      // largest shortage first; the same shortage keeps the warehouse / code order
      .sort((a, b) => b.shortage.comparedTo(a.shortage));
    return rows.map((r) => ({
      ...r,
      quantity: r.quantity.toString(),
      reorderLimit: r.reorderLimit.toString(),
      shortage: r.shortage.toString(),
    }));
  }

  /**
   * GET /reports/expiry?days&branchId (الصلاحية التقديرية): for the active
   * STOCK items with hasExpiryDate, Q = the current quantity in the scope
   * (every warehouse of the branch together), given to the POSTED purchase
   * lines that have an expiryDate, newest first (allocateExpiry, pure); the
   * rest -> unknownExpiry. rows = the lots that expire on or before today +
   * days (the expired ones too, daysLeft < 0), by expiry date. today =
   * cairoDate() (the clock). 3 queries: the quantities (ONE groupBy), the
   * items, their purchase lines.
   */
  async expiry(query: ExpiryReportQueryDto, user: AuthUser) {
    const days = query.days ?? 30;
    const branchId = await reportBranch(this.prisma, user, query.branchId);
    const today = cairoDate();
    const item = {
      deletedAt: null,
      itemType: ItemType.STOCK,
      hasExpiryDate: true,
    };
    const quantities = await this.prisma.productInventory.groupBy({
      by: ['productId'],
      where: {
        deletedAt: null,
        product: item,
        ...(branchId && { inventory: { branchId } }),
      },
      _sum: { quantity: true },
    });
    const qOf = new Map(
      quantities.map((q) => [q.productId, dec(q._sum.quantity)]),
    );
    const ids = [...qOf.keys()];
    const [products, lines] = await Promise.all([
      this.prisma.product.findMany({
        where: { id: { in: ids } },
        select: { id: true, code: true, name: true },
        orderBy: { code: 'asc' },
      }),
      this.prisma.purchaseInvoiceLine.findMany({
        where: {
          productId: { in: ids },
          expiryDate: { not: null },
          purchaseInvoice: {
            status: DocumentStatus.POSTED,
            deletedAt: null,
            ...(branchId && { branchId }),
          },
        },
        select: { productId: true, expiryDate: true, baseQuantity: true },
        orderBy: [
          { purchaseInvoice: { invoiceDate: 'desc' } },
          { purchaseInvoice: { code: 'desc' } },
          { id: 'asc' },
        ],
      }),
    ]);

    const rows: {
      productId: string;
      productCode: string;
      productName: string;
      expiryDate: Date;
      daysLeft: number;
      estimatedQuantity: string;
    }[] = [];
    const unknownExpiry: object[] = [];
    for (const p of products) {
      const lots = lines
        .filter((l) => l.productId === p.id)
        .map((l) => ({
          expiryDate: l.expiryDate!,
          baseQuantity: l.baseQuantity,
        }));
      const allocation = allocateExpiry(qOf.get(p.id) ?? ZERO, lots);
      for (const lot of allocation.lots) {
        const daysLeft = daysBetween(today, lot.expiryDate);
        if (daysLeft > days) continue; // only what expires within ?days (expired too)
        rows.push({
          productId: p.id,
          productCode: p.code,
          productName: p.name,
          expiryDate: lot.expiryDate,
          daysLeft,
          estimatedQuantity: lot.quantity.toString(),
        });
      }
      if (allocation.unknown.gt(0)) {
        unknownExpiry.push({
          productId: p.id,
          productName: p.name,
          quantity: allocation.unknown.toString(),
        });
      }
    }
    rows.sort(
      (a, b) =>
        a.expiryDate.getTime() - b.expiryDate.getTime() ||
        a.productCode.localeCompare(b.productCode),
    );
    return ok('Expiry report returned successfully', {
      estimated: true,
      days,
      asOf: ymdOf(today),
      rows: rows.map((r) => ({ ...r, expiryDate: ymdOf(r.expiryDate) })),
      unknownExpiry,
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

/** quantity only for groupBy product / category (one unit: the primary). */
const hasQuantity = (groupBy: TradeGroupBy) =>
  groupBy === 'product' || groupBy === 'category';

/** The sales keys of a row / the totals (the last 3 are cost keys). Shared
 * with the Dashboard. */
export function salesSums(s: TradeSums, withQuantity: boolean) {
  const netSales = netOf(s);
  const tax = s.invoicesTax.minus(s.returnsTax);
  const totalCost = s.invoicesCost.minus(s.returnsCost);
  const grossProfit = netSales.minus(totalCost);
  return {
    invoicesCount: s.invoices.size,
    returnsCount: s.returns.size,
    ...(withQuantity && { quantity: s.quantity.toString() }),
    salesAmount: money(s.invoicesAmount),
    returnsAmount: money(s.returnsAmount),
    netSales: money(netSales),
    taxValue: money(tax),
    totalWithTax: money(netSales.plus(tax)),
    totalCost: money(totalCost),
    grossProfit: money(grossProfit),
    grossMargin: margin(grossProfit, netSales),
  };
}

/** The purchases keys of a row / the totals (no cost keys). */
function purchasesSums(s: TradeSums, withQuantity: boolean) {
  const netPurchases = netOf(s);
  const tax = s.invoicesTax.minus(s.returnsTax);
  return {
    invoicesCount: s.invoices.size,
    returnsCount: s.returns.size,
    ...(withQuantity && { quantity: s.quantity.toString() }),
    purchasesAmount: money(s.invoicesAmount),
    returnsAmount: money(s.returnsAmount),
    netPurchases: money(netPurchases),
    taxValue: money(tax),
    totalWithTax: money(netPurchases.plus(tax)),
  };
}
