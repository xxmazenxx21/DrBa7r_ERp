import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '../../generated/prisma/client.js';
import {
  DocumentStatus,
  ItemType,
  MaintenanceResult,
  MaintenanceStatus,
  ReturnCondition,
} from '../../generated/prisma/enums.js';
import { cairoDayStart } from '../audit/audit.service';
import type { AuthUser } from '../guards/auth.guard';
import { money } from '../journal/balances';
import { m2 } from '../journal/document-entries';
import { OPEN_STATUSES } from '../maintenance-orders/maintenance-status';
import { ok } from '../utils/response/response';
import { cairoDate, dateFilter } from '../utils/document/document-lines';
import { daysBetween } from './expiry-allocation';
import { assertHistoryId, reportBranch, reportPeriod } from './report-query';
import { ReportsService, toBaseDoc } from './reports.service';
import {
  MaintenanceReportQueryDto,
  ScrapRateQueryDto,
} from './dto/service-report-query.dto';

type Decimal = Prisma.Decimal;
const ZERO = new Prisma.Decimal(0);

/** "2026-11-30" of a @db.Date value. */
const ymdOf = (d: Date) => d.toISOString().slice(0, 10);
/** The larger first. */
const largest = (a: Decimal, b: Decimal) => b.comparedTo(a);

const namedSelect = { select: { id: true, code: true, name: true } } as const;

/** scrapped / sold x 100 with 2 decimals; null when nothing was sold. */
export function scrapRateOf(scrapped: Decimal, sold: Decimal): string | null {
  return sold.isZero() ? null : money(m2(scrapped.times(100).div(sold)));
}

/** The numbers of one product of the scrap rate (or of the totals). */
interface ScrapSums {
  soldQty: Decimal;
  damagedReturnQty: Decimal;
  scrapQty: Decimal;
  maintenanceCount: number;
  warrantyCount: number;
  totalCost: Decimal;
}

const noSums = (): ScrapSums => ({
  soldQty: ZERO,
  damagedReturnQty: ZERO,
  scrapQty: ZERO,
  maintenanceCount: 0,
  warrantyCount: 0,
  totalCost: ZERO,
});

const scrapView = (s: ScrapSums) => ({
  soldQty: s.soldQty.toString(),
  damagedReturnQty: s.damagedReturnQty.toString(),
  scrapQty: s.scrapQty.toString(),
  scrapRate: scrapRateOf(s.scrapQty, s.soldQty),
  maintenanceCount: s.maintenanceCount,
  warrantyCount: s.warrantyCount,
  totalCost: money(s.totalCost), // a cost key (COST_FIELDS)
});

/** Scrapped quantity and cost per key (a reason, a supplier). */
type ScrapGroups = Map<string, { quantity: Decimal; totalCost: Decimal }>;

function addTo(
  groups: ScrapGroups,
  key: string,
  quantity: Decimal,
  totalCost: Decimal,
): void {
  const g = groups.get(key) ?? { quantity: ZERO, totalCost: ZERO };
  groups.set(key, {
    quantity: g.quantity.plus(quantity),
    totalCost: g.totalCost.plus(totalCost),
  });
}

/** Every key of an enum at 0. */
const zeros = <K extends string>(keys: Record<K, K>) =>
  Object.fromEntries(Object.keys(keys).map((k) => [k, 0])) as Record<K, number>;

/**
 * The service reports (تقارير الهالك والصيانة, Week 8 Task 4;
 * reports.service): the scrap rate and the maintenance. Reads only (Week 6
 * rule 1). Branch scope through reportBranch(), by the DOCUMENT's branch. The
 * quantities are the stored baseQuantity (the primary unit), the costs the
 * stored totalCost of the lines: nothing is worked out a second way.
 */
@Injectable()
export class ServiceReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reports: ReportsService,
  ) {}

  // ------------------------------------------------------------ scrap rate

  /**
   * GET /reports/scrap-rate?dateFrom&dateTo&branchId&categoryId&productId
   * &supplierId (نسبة الهالك). One row per product with a number in any
   * column, the largest scrapQty first, then by code:
   *   soldQty            POSTED sales invoices (invoiceDate), the returns NOT
   *                      taken off: the sales report's own salesTrade()
   *   damagedReturnQty   POSTED sales returns of condition DAMAGED (returnDate)
   *   scrapQty, totalCost  the lines of the POSTED scrap notes (scrapDate)
   *   scrapRate          scrapQty / soldQty x 100, null when soldQty = 0
   *   maintenanceCount / warrantyCount  orders received (receivedDate), not
   *                      CANCELLED / those of them under warranty
   * ?supplierId (owner decision): only the products with scrap lines of that
   * supplier; scrapQty, totalCost, byReason and bySupplier count his lines
   * only, the other columns (which have no supplier) stay the product's.
   * STOCK products only (owner decision after Task 4): a SERVICE product
   * (e.g. «أجرة صيانة») can't be scrapped, so it never gets a row and its
   * sold quantity never enters totals.soldQty / totals.scrapRate.
   */
  async scrapRate(query: ScrapRateQueryDto, user: AuthUser) {
    const period = reportPeriod(query);
    const branchId = await reportBranch(this.prisma, user, query.branchId);
    const { categoryId, productId, supplierId } = query;
    await assertHistoryId(this.prisma.categories, 'Category', categoryId);
    await assertHistoryId(this.prisma.product, 'Product', productId);
    await assertHistoryId(this.prisma.supplier, 'Supplier', supplierId);

    const range = dateFilter(query.dateFrom, query.dateTo);
    const inBranch = branchId ? { branchId } : {};
    const posted = {
      status: DocumentStatus.POSTED,
      deletedAt: null,
      ...inBranch,
    };
    const ofProduct = {
      ...(productId && { productId }),
      ...(categoryId && { product: { categoryId } }),
    };
    const [sales, returned, scrapped, orders] = await Promise.all([
      this.reports.salesTrade(
        { period, branchId, productId, categoryId },
        'product',
      ),
      this.prisma.salesReturnLine.groupBy({
        by: ['productId'],
        where: {
          ...ofProduct,
          salesReturn: {
            ...posted,
            condition: ReturnCondition.DAMAGED,
            returnDate: range,
          },
        },
        _sum: { baseQuantity: true },
      }),
      this.prisma.scrapNoteLine.groupBy({
        by: ['productId', 'reason', 'supplierId'],
        where: {
          ...ofProduct,
          ...(supplierId && { supplierId }),
          scrapNote: { ...posted, scrapDate: range },
        },
        _sum: { baseQuantity: true, totalCost: true },
      }),
      this.prisma.maintenanceOrder.groupBy({
        by: ['productId', 'underWarranty'],
        where: {
          ...ofProduct,
          ...inBranch,
          deletedAt: null,
          status: { not: MaintenanceStatus.CANCELLED },
          receivedDate: range,
        },
        _count: { _all: true },
      }),
    ]);

    const byProduct = new Map<string, ScrapSums>();
    const of = (id: string) => {
      const s = byProduct.get(id) ?? noSums();
      byProduct.set(id, s);
      return s;
    };
    for (const row of sales.rows) {
      // only a sound return in the period: no number of this report
      if (row.invoicesQuantity.isZero()) continue;
      of(row.key).soldQty = row.invoicesQuantity;
    }
    for (const row of returned)
      of(row.productId).damagedReturnQty = row._sum.baseQuantity ?? ZERO;
    for (const row of orders) {
      const s = of(row.productId);
      s.maintenanceCount += row._count._all;
      if (row.underWarranty) s.warrantyCount += row._count._all;
    }
    const reasons: ScrapGroups = new Map();
    const suppliers: ScrapGroups = new Map();
    const scrappedIds = new Set<string>();
    for (const row of scrapped) {
      const quantity = row._sum.baseQuantity ?? ZERO;
      const cost = row._sum.totalCost ?? ZERO;
      const s = of(row.productId);
      s.scrapQty = s.scrapQty.plus(quantity);
      s.totalCost = s.totalCost.plus(cost);
      scrappedIds.add(row.productId);
      addTo(reasons, row.reason, quantity, cost);
      if (row.supplierId) addTo(suppliers, row.supplierId, quantity, cost);
    }
    const ids = [...byProduct.keys()].filter(
      (id) => !supplierId || scrappedIds.has(id),
    );

    // deleted ones too: a report looks at the past
    const [products, supplierRows] = await Promise.all([
      this.prisma.product.findMany({
        where: { id: { in: ids }, itemType: ItemType.STOCK },
        select: {
          id: true,
          code: true,
          name: true,
          primaryItemUnit: { select: { name: true } },
        },
      }),
      this.prisma.supplier.findMany({
        where: { id: { in: [...suppliers.keys()] } },
        select: { id: true, name: true },
      }),
    ]);

    const totals = noSums();
    const rows = products
      .map((p) => ({ product: p, sums: byProduct.get(p.id)! }))
      .sort(
        (a, b) =>
          largest(a.sums.scrapQty, b.sums.scrapQty) ||
          a.product.code.localeCompare(b.product.code),
      )
      .map(({ product: p, sums: s }) => {
        totals.soldQty = totals.soldQty.plus(s.soldQty);
        totals.damagedReturnQty = totals.damagedReturnQty.plus(
          s.damagedReturnQty,
        );
        totals.scrapQty = totals.scrapQty.plus(s.scrapQty);
        totals.maintenanceCount += s.maintenanceCount;
        totals.warrantyCount += s.warrantyCount;
        totals.totalCost = totals.totalCost.plus(s.totalCost);
        return {
          productId: p.id,
          code: p.code,
          name: p.name,
          unitName: p.primaryItemUnit.name,
          ...scrapView(s),
        };
      });
    const groupView = (g: { quantity: Decimal; totalCost: Decimal }) => ({
      quantity: g.quantity.toString(),
      totalCost: money(g.totalCost),
    });

    return ok('Scrap rate report returned successfully', {
      rows,
      totals: scrapView(totals),
      byReason: [...reasons]
        .sort(
          ([ra, a], [rb, b]) =>
            largest(a.quantity, b.quantity) || ra.localeCompare(rb),
        )
        .map(([reason, g]) => ({ reason, ...groupView(g) })),
      bySupplier: supplierRows
        .map((s) => ({ ...s, sums: suppliers.get(s.id)! }))
        .sort(
          (a, b) =>
            largest(a.sums.quantity, b.sums.quantity) ||
            a.name.localeCompare(b.name),
        )
        .map(({ id, name, sums }) => ({
          supplierId: id,
          name,
          ...groupView(sums),
        })),
    });
  }

  // ------------------------------------------------------------ maintenance

  /**
   * GET /reports/maintenance?dateFrom&dateTo&branchId&technicianId (تقرير
   * الصيانة), both dates optional:
   *   received, byStatus, byResult  the orders received in the period
   *                      (receivedDate), the CANCELLED ones too
   *   underWarranty      those of them under warranty, not CANCELLED
   *   delivered, avgDaysToDeliver, warranty, chargedNet  the orders delivered
   *                      in the period (deliveredDate) that are still
   *                      DELIVERED: cancelling one took its money back
   *   cancelled          cancelled in the period (the Cairo day of cancelledDate)
   *   open               the ones with us NOW, whatever their dates
   * warranty.totalCost = the stored cost of their parts (a cost key);
   * chargedNet = their POSTED charge invoices before tax in the base currency
   * (revenue, not a cost).
   */
  async maintenance(query: MaintenanceReportQueryDto, user: AuthUser) {
    reportPeriod(query); // dateFrom after dateTo -> 400
    const branchId = await reportBranch(this.prisma, user, query.branchId);
    const { technicianId } = query;
    await assertHistoryId(this.prisma.employee, 'Employee', technicianId);

    const scope = {
      deletedAt: null,
      ...(branchId && { branchId }),
      ...(technicianId && { technicianId }),
    };
    const range = dateFilter(query.dateFrom, query.dateTo);
    const [groups, delivered, cancelled, open] = await Promise.all([
      this.prisma.maintenanceOrder.groupBy({
        by: ['status', 'result', 'underWarranty'],
        where: { ...scope, receivedDate: range },
        _count: { _all: true },
      }),
      this.prisma.maintenanceOrder.findMany({
        where: {
          ...scope,
          status: MaintenanceStatus.DELIVERED,
          deliveredDate: range,
        },
        select: {
          receivedDate: true,
          deliveredDate: true,
          underWarranty: true,
          parts: { select: { totalCost: true } },
          chargeInvoice: {
            select: {
              status: true,
              deletedAt: true,
              exchangeRate: true,
              subTotal: true,
              discountValue: true,
              taxValue: true,
              netTotal: true,
            },
          },
        },
      }),
      this.prisma.maintenanceOrder.count({
        where: {
          ...scope,
          status: MaintenanceStatus.CANCELLED,
          cancelledDate: cairoDays(query.dateFrom, query.dateTo),
        },
      }),
      this.prisma.maintenanceOrder.findMany({
        where: { ...scope, status: { in: OPEN_STATUSES } },
        select: {
          id: true,
          code: true,
          customer: namedSelect,
          product: namedSelect,
          status: true,
          receivedDate: true,
          expectedDate: true,
        },
        orderBy: [{ receivedDate: 'asc' }, { code: 'asc' }],
      }),
    ]);

    const byStatus = zeros(MaintenanceStatus);
    const byResult = zeros(MaintenanceResult);
    let received = 0;
    let underWarranty = 0;
    for (const g of groups) {
      const count = g._count._all;
      received += count;
      byStatus[g.status] += count;
      if (g.result) byResult[g.result] += count;
      if (g.underWarranty && g.status !== MaintenanceStatus.CANCELLED)
        underWarranty += count;
    }

    let days = 0;
    let warrantyOrders = 0;
    let warrantyCost = ZERO;
    let chargedNet = ZERO;
    for (const order of delivered) {
      days += daysBetween(order.receivedDate, order.deliveredDate!);
      if (order.underWarranty) {
        warrantyOrders++;
        for (const part of order.parts)
          warrantyCost = warrantyCost.plus(part.totalCost ?? ZERO);
      }
      const charge = order.chargeInvoice;
      if (charge?.status === DocumentStatus.POSTED && !charge.deletedAt)
        chargedNet = chargedNet.plus(
          toBaseDoc(charge, charge.exchangeRate).amount,
        );
    }

    const today = cairoDate();
    return ok('Maintenance report returned successfully', {
      received,
      delivered: delivered.length,
      cancelled,
      underWarranty,
      byStatus,
      byResult,
      open: open.map((o) => ({
        ...o,
        receivedDate: ymdOf(o.receivedDate),
        expectedDate: o.expectedDate && ymdOf(o.expectedDate),
        daysOpen: Math.max(daysBetween(o.receivedDate, today), 0),
        late: o.expectedDate !== null && o.expectedDate < today,
      })),
      avgDaysToDeliver:
        delivered.length === 0
          ? null
          : money(m2(new Prisma.Decimal(days).div(delivered.length))),
      warranty: { orders: warrantyOrders, totalCost: money(warrantyCost) },
      chargedNet: money(chargedNet),
    });
  }
}

/** The Cairo days dateFrom .. dateTo (inclusive) for a timestamp column. */
function cairoDays(
  dateFrom?: string,
  dateTo?: string,
): Prisma.DateTimeNullableFilter | undefined {
  if (!dateFrom && !dateTo) return undefined;
  const range: Prisma.DateTimeNullableFilter = {};
  if (dateFrom) range.gte = cairoDayStart(dateFrom);
  if (dateTo) {
    const next = new Date(dateTo);
    next.setUTCDate(next.getUTCDate() + 1);
    range.lt = cairoDayStart(next.toISOString());
  }
  return range;
}
