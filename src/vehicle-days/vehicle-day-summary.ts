import { Prisma } from '../../generated/prisma/client.js';
import { DocumentStatus, JournalSource } from '../../generated/prisma/enums.js';
import { buildStatement, money, type Statement } from '../journal/balances';
import { returnRate, toBase } from '../journal/document-entries';

type Db = Prisma.TransactionClient;
type Decimal = Prisma.Decimal;
const ZERO = new Prisma.Decimal(0);
const sum = (values: Decimal[]) => values.reduce((s, v) => s.plus(v), ZERO);
const ymd = (d: Date) => d.toISOString().slice(0, 10);

/** The stored columns of a day the summary needs. */
export interface SummaryDay {
  id: string;
  dayDate: Date;
  vehicleId: string;
  odometerStart: number | null;
  odometerEnd: number | null;
  goodsShortageAmount: Decimal;
  expectedAmount: Decimal | null; // set by the close
  cashShortage: Decimal | null; // set by the close
}

const named = { select: { id: true, code: true, name: true } };

/** What the custody part needs to know about an entry of the statement. */
export interface CustodyEntryLink {
  id: string;
  status: DocumentStatus;
  reversalOfId: string | null;
}

/**
 * The custody part of a day's summary from the custody statement of that day
 * (Week 7 fix after the frontend test): a CANCELLED entry and its reversal
 * (linked by reversalOfId) are hidden ONLY when BOTH are among the day's lines
 * and their custody lines cancel out (net 0); a reversal of an earlier day's
 * entry, or an entry whose reversal is on a later date, stays: it is a real
 * movement of that day. in / out = the sums of the shown lines, so
 * opening + in - out = the statement's closing balance always holds.
 * Only the summary does this: buildStatement() / countedLine() and every
 * statement (customer, supplier, account, employee) keep both entries.
 */
export function custodyView(statement: Statement, entries: CustodyEntryLink[]) {
  const net = new Map<string, Decimal>();
  for (const l of statement.lines) {
    const before = net.get(l.entryId) ?? ZERO;
    net.set(l.entryId, before.plus(l.debit).minus(l.credit));
  }
  const byId = new Map(entries.map((e) => [e.id, e]));
  const hidden = new Set<string>();
  for (const e of entries) {
    if (!e.reversalOfId || !net.has(e.id) || !net.has(e.reversalOfId)) {
      continue;
    }
    const original = byId.get(e.reversalOfId);
    if (original?.status !== DocumentStatus.CANCELLED) continue;
    if (!net.get(e.id)!.plus(net.get(e.reversalOfId)!).isZero()) continue;
    hidden.add(e.id);
    hidden.add(e.reversalOfId);
  }
  const shown = statement.lines.filter((l) => !hidden.has(l.entryId));
  const totalIn = sum(shown.map((l) => new Prisma.Decimal(l.debit)));
  const totalOut = sum(shown.map((l) => new Prisma.Decimal(l.credit)));
  return {
    opening: statement.openingBalance,
    lines: shown.map((l) => ({
      sourceType: l.sourceType,
      sourceCode: l.sourceCode,
      description: l.description,
      in: l.debit,
      out: l.credit,
    })),
    in: money(totalIn),
    out: money(totalOut),
  };
}

/**
 * The summary of a vehicle day (الملخص, Week 7 Task 3): everything that
 * happened to the vehicle on that date, read live from the documents and the
 * journal (nothing is stored but expectedAmount / cashShortage at closing):
 *   loads / unloads  POSTED stock transfers into / out of its warehouse
 *   sales / returns  POSTED sales invoices / returns of its warehouse
 *   counts           POSTED stock counts of its warehouse (lines with a difference)
 *   deliveries       the day's delivery list
 *   custody          the counted lines of its custody account (without the
 *                    day's own settlement entry): opening + lines + in / out /
 *                    expected. balances.ts buildStatement(), not a second sum;
 *                    a cancelled entry + its reversal both on the day are
 *                    hidden (custodyView); expected = the full closing.
 *   vanStock         what is on it NOW (not at the day's end)
 *   km               odometerEnd - odometerStart (null when one is missing)
 *   driverCharge     what this day puts on the driver
 * Quantities are in the primary unit, money in the base currency. NO cost
 * number under any name: a storekeeper may open the day.
 */
export async function vehicleDaySummary(db: Db, day: SummaryDay) {
  const { warehouseId, custodyAccountId } = await db.vehicle.findUniqueOrThrow({
    where: { id: day.vehicleId },
    select: { warehouseId: true, custodyAccountId: true },
  });
  const posted = { status: DocumentStatus.POSTED, deletedAt: null };
  const onWarehouse = { warehouseId, ...posted };

  const transfers = await db.stockTransfer.findMany({
    where: {
      ...posted,
      transferDate: day.dayDate,
      OR: [{ toWarehouseId: warehouseId }, { fromWarehouseId: warehouseId }],
    },
    select: {
      id: true,
      code: true,
      toWarehouseId: true,
      lines: {
        select: { baseQuantity: true, product: named },
        orderBy: { id: 'asc' },
      },
    },
    orderBy: { code: 'asc' },
  });
  const transferView = (t: (typeof transfers)[number]) => ({
    id: t.id,
    code: t.code,
    lines: t.lines.map((l) => ({
      product: l.product,
      quantity: l.baseQuantity,
    })),
  });

  const invoices = (
    await db.salesInvoice.findMany({
      where: { ...onWarehouse, invoiceDate: day.dayDate },
      select: {
        id: true,
        code: true,
        exchangeRate: true,
        netTotal: true,
        paidAmount: true,
        customer: named,
      },
      orderBy: { code: 'asc' },
    })
  ).map((i) => ({
    id: i.id,
    code: i.code,
    customer: i.customer,
    netTotal: toBase(i.netTotal, i.exchangeRate),
    paid: toBase(i.paidAmount, i.exchangeRate),
  }));
  const salesNet = sum(invoices.map((i) => i.netTotal));
  const salesPaid = sum(invoices.map((i) => i.paid));

  const returns = (
    await db.salesReturn.findMany({
      where: { ...onWarehouse, returnDate: day.dayDate },
      select: {
        id: true,
        code: true,
        netTotal: true,
        refundAmount: true,
        customer: named,
        salesInvoice: { select: { exchangeRate: true } },
      },
      orderBy: { code: 'asc' },
    })
  ).map((r) => ({
    id: r.id,
    code: r.code,
    customer: r.customer,
    netTotal: toBase(r.netTotal, returnRate(r.salesInvoice)),
    refund: toBase(r.refundAmount, returnRate(r.salesInvoice)),
  }));

  const counts = await db.stockCount.findMany({
    where: { ...onWarehouse, countDate: day.dayDate },
    select: {
      id: true,
      code: true,
      lines: {
        where: { difference: { not: 0 } }, // null (not counted) is out too
        select: { difference: true, product: named },
        orderBy: { product: { code: 'asc' } },
      },
    },
    orderBy: { code: 'asc' },
  });

  const deliveries = await db.vehicleDayDelivery.findMany({
    where: { vehicleDayId: day.id },
    select: {
      delivered: true,
      salesInvoice: {
        select: {
          id: true,
          code: true,
          exchangeRate: true,
          netTotal: true,
          customer: named,
        },
      },
    },
    orderBy: { salesInvoice: { code: 'asc' } },
  });

  const custody = await buildStatement(
    db,
    {
      accountId: custodyAccountId,
      // not the day's own settlement (nor its reversal)
      NOT: {
        journalEntry: { sourceType: JournalSource.VD, sourceId: day.id },
      },
    },
    'DEBIT',
    { dateFrom: ymd(day.dayDate), dateTo: ymd(day.dayDate) },
  );
  const custodyEntries = await db.journalEntry.findMany({
    where: { id: { in: [...new Set(custody.lines.map((l) => l.entryId))] } },
    select: { id: true, status: true, reversalOfId: true },
  });

  const stock = await db.productInventory.findMany({
    where: {
      inventoryId: warehouseId,
      deletedAt: null,
      quantity: { gt: 0 },
    },
    select: { quantity: true, product: named },
    orderBy: { product: { code: 'asc' } },
  });

  const { odometerStart, odometerEnd } = day;
  const cashShortage = day.cashShortage ?? ZERO;
  return {
    loads: transfers
      .filter((t) => t.toWarehouseId === warehouseId)
      .map(transferView),
    unloads: transfers
      .filter((t) => t.toWarehouseId !== warehouseId)
      .map(transferView),
    sales: {
      count: invoices.length,
      netTotal: money(salesNet),
      paid: money(salesPaid),
      remaining: money(salesNet.minus(salesPaid)),
      invoices: invoices.map((i) => ({
        ...i,
        netTotal: money(i.netTotal),
        paid: money(i.paid),
      })),
    },
    returns: {
      count: returns.length,
      netTotal: money(sum(returns.map((r) => r.netTotal))),
      refund: money(sum(returns.map((r) => r.refund))),
      returns: returns.map((r) => ({
        ...r,
        netTotal: money(r.netTotal),
        refund: money(r.refund),
      })),
    },
    counts,
    deliveries: deliveries.map(({ delivered, salesInvoice: i }) => ({
      salesInvoiceId: i.id,
      code: i.code,
      customer: i.customer,
      netTotal: money(toBase(i.netTotal, i.exchangeRate)),
      delivered,
    })),
    custody: {
      ...custodyView(custody, custodyEntries),
      // a closed day keeps the number it was settled with
      expected: day.expectedAmount
        ? money(day.expectedAmount)
        : custody.closingBalance,
    },
    vanStock: stock,
    km:
      odometerStart === null || odometerEnd === null
        ? null
        : odometerEnd - odometerStart,
    driverCharge: money(
      Prisma.Decimal.max(cashShortage, ZERO).plus(day.goodsShortageAmount),
    ),
  };
}
