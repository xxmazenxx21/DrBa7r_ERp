import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '../../generated/prisma/client.js';
import type { AuthUser } from '../guards/auth.guard';
import { ok } from '../utils/response/response';
import { cairoDate, toDate } from '../utils/document/document-lines';
import { P, type PermissionKey } from '../utils/permissions/permissions';
import { SystemAccount } from '../utils/accounting/system-accounts';
import { accountTotals, money } from '../journal/balances';
import { reportBranch } from '../reports/report-query';
import { ReportsService, salesSums } from '../reports/reports.service';
import { emptySums } from '../reports/trade-grouping';
import { DashboardQueryDto } from './dto/dashboard-query.dto';

const ZERO = new Prisma.Decimal(0);
const DAY_MS = 86_400_000;
/** "2026-11-30" of a @db.Date value. */
const ymdOf = (d: Date) => d.toISOString().slice(0, 10);

/** May the user see the block guarded by `key`? (the super admin: always) */
const may = (user: AuthUser, key: PermissionKey) =>
  user.isSuperAdmin || user.permissions.includes(key);

/**
 * The Dashboard (لوحة المتابعة, Week 6 Task 7, decision 14): ONE endpoint,
 * every block with its own permission (taken from the AuthUser, read on
 * every request). Only reads. The sales numbers come from the SAME code as
 * the sales report (ReportsService.salesTrade + salesSums: POSTED, own date,
 * base currency, before tax, returns subtracted) and lowStock from the
 * reorder report (ReportsService.reorderRows): no rule written twice.
 * Branch through reportBranch() (rule 2). The cost keys inside (grossProfit)
 * still pass the CostFieldsInterceptor.
 */
@Injectable()
export class DashboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reports: ReportsService,
  ) {}

  /**
   * GET /dashboard?date&branchId:
   *   today        the date's sales (dashboard.view: always)
   *   month        from the 1st of the date's month to the date
   *   topProducts  the month's 5 products with the most netSales
   *   salesChart   exactly 30 points: date - 29 ... date (0.00 when nothing)
   *   profit       only with cost.view (canViewCost)
   *   money        only with reports.daily: the cash accounts, receivables
   *                (1103 debit - credit) and payables (2101 credit - debit)
   *                up to the end of the date, the line's branch (or all)
   *   lowStock     only with stock.view: the reorder report (the CURRENT
   *                stock, not the date), count + the first 10
   * A block the user may not see is not in the answer at all.
   */
  async dashboard(query: DashboardQueryDto, user: AuthUser) {
    const date = query.date ?? ymdOf(cairoDate());
    const branchId = await reportBranch(this.prisma, user, query.branchId);
    const day = toDate(date);
    const chartFrom = new Date(day.getTime() - 29 * DAY_MS);
    const monthFrom = new Date(
      Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), 1),
    );
    const showMoney = may(user, P.REPORTS_DAILY);
    const showStock = may(user, P.STOCK_VIEW);

    // reads on the pool (not a tx): in parallel
    const [branch, chart, month, moneyBlock, lowStock] = await Promise.all([
      branchId
        ? this.prisma.branch.findFirst({
            where: { id: branchId },
            select: { id: true, code: true, name: true },
          })
        : null,
      this.reports.salesTrade(
        { period: { dateFrom: chartFrom, dateTo: day }, branchId },
        'day',
      ),
      this.reports.salesTrade(
        { period: { dateFrom: monthFrom, dateTo: day }, branchId },
        'product',
      ),
      showMoney ? this.money(date, branchId) : null,
      showStock
        ? this.reports.reorderRows({
            deletedAt: null,
            ...(branchId && { inventory: { branchId } }),
          })
        : null,
    ]);

    const byDay = new Map(chart.rows.map((r) => [r.key, r]));
    const today = salesSums(byDay.get(date) ?? emptySums(), false);
    const monthSums = salesSums(month.totals, false);
    const salesChart = Array.from({ length: 30 }, (_, i) => {
      const d = ymdOf(new Date(chartFrom.getTime() + i * DAY_MS));
      const row = byDay.get(d);
      return {
        date: d,
        netSales: row ? salesSums(row, false).netSales : money(ZERO),
      };
    });

    return ok('Dashboard returned successfully', {
      date,
      branch: branch ?? null,
      today: {
        invoicesCount: today.invoicesCount,
        netSales: today.netSales,
        totalWithTax: today.totalWithTax,
        returnsAmount: today.returnsAmount,
      },
      month: {
        from: ymdOf(monthFrom),
        to: date,
        netSales: monthSums.netSales,
      },
      topProducts: month.rows.slice(0, 5).map((r) => ({
        productId: r.key,
        name: r.name,
        quantity: r.quantity.toString(),
        netSales: salesSums(r, true).netSales,
      })),
      salesChart,
      ...(user.canViewCost && {
        profit: {
          today: { grossProfit: today.grossProfit },
          month: { grossProfit: monthSums.grossProfit },
        },
      }),
      ...(moneyBlock && { money: moneyBlock }),
      ...(lowStock && {
        lowStock: {
          count: lowStock.length,
          items: lowStock.slice(0, 10).map((r) => ({
            productName: r.productName,
            warehouseName: r.warehouseName,
            quantity: r.quantity,
            reorderLimit: r.reorderLimit,
            shortage: r.shortage,
          })),
        },
      }),
    });
  }

  /**
   * The money block: ONE accountTotals() groupBy (the counted lines up to
   * the date, the line's branch) + the accounts it needs. cash = the active
   * leaf isCash accounts that have a line (by code), balance = debit -
   * credit; receivables = CUSTOMERS debit - credit; payables = SUPPLIERS
   * credit - debit.
   */
  private async money(date: string, branchId: string | null) {
    const [accounts, totals] = await Promise.all([
      this.prisma.account.findMany({
        where: {
          deletedAt: null,
          OR: [
            { isCash: true, isGroup: false },
            {
              systemKey: {
                in: [SystemAccount.CUSTOMERS, SystemAccount.SUPPLIERS],
              },
            },
          ],
        },
        select: {
          id: true,
          code: true,
          name: true,
          isCash: true,
          isGroup: true,
          systemKey: true,
        },
        orderBy: { code: 'asc' },
      }),
      accountTotals(this.prisma, {
        dateTo: date,
        ...(branchId && { branchId }),
      }),
    ]);
    const debitMinusCredit = (id: string | undefined) => {
      const t = id ? totals.get(id) : undefined;
      return t ? t.debit.minus(t.credit) : ZERO;
    };
    const idOf = (key: SystemAccount) =>
      accounts.find((a) => a.systemKey === key)?.id;
    const cash = accounts
      .filter((a) => a.isCash && !a.isGroup && totals.has(a.id))
      .map((a) => ({
        accountId: a.id,
        code: a.code,
        name: a.name,
        balance: debitMinusCredit(a.id),
      }));
    return {
      cash: cash.map((c) => ({ ...c, balance: money(c.balance) })),
      cashTotal: money(cash.reduce((s, c) => s.plus(c.balance), ZERO)),
      receivables: money(debitMinusCredit(idOf(SystemAccount.CUSTOMERS))),
      payables: money(debitMinusCredit(idOf(SystemAccount.SUPPLIERS)).neg()),
    };
  }
}
