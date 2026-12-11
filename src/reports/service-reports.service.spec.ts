import { HttpException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { Prisma } from '../../generated/prisma/client.js';
import type { AuthUser } from '../guards/auth.guard';
import type { PrismaService } from '../prisma/prisma.service';
import { stripCost } from '../utils/permissions/cost-fields.interceptor';
import { ScrapRateQueryDto } from './dto/service-report-query.dto';
import type { ReportsService } from './reports.service';
import { scrapRateOf, ServiceReportsService } from './service-reports.service';

// Unit tests of the service reports (Week 8 Task 4) on a fake db.
const D = (v: string | number) => new Prisma.Decimal(v);
const day = (ymd: string) => new Date(ymd);

const admin = { sub: 'u1', allBranches: true } as unknown as AuthUser;
const maadi = {
  sub: 'u2',
  allBranches: false,
  branchId: 'maadi',
} as unknown as AuthUser;

const PERIOD = { dateFrom: '2026-12-01', dateTo: '2026-12-07' };

/** A row of scrapNoteLine.groupBy. */
const scrap = (
  productId: string,
  reason: string,
  quantity: number,
  totalCost: string,
  supplierId: string | null = null,
) => ({
  productId,
  reason,
  supplierId,
  _sum: { baseQuantity: D(quantity), totalCost: D(totalCost) },
});

/** A delivered order as the maintenance report reads it. */
const deliveredOrder = (over: object = {}) => ({
  receivedDate: day('2026-12-01'),
  deliveredDate: day('2026-12-01'),
  underWarranty: false,
  parts: [],
  chargeInvoice: null,
  ...over,
});

const charge = (over: object = {}) => ({
  status: 'POSTED',
  deletedAt: null,
  exchangeRate: D(1),
  subTotal: D(150),
  discountValue: D(0),
  taxValue: D(21),
  netTotal: D(171),
  ...over,
});

interface Data {
  sold?: [string, number][]; // product, invoicesQuantity
  returned?: [string, number][];
  scrapped?: ReturnType<typeof scrap>[];
  orders?: [string, boolean, number][]; // product, underWarranty, count
  groups?: object[]; // the maintenance report's groupBy
  delivered?: object[];
  cancelled?: number;
  open?: object[];
}

function setup(data: Data = {}) {
  const calls: Record<string, unknown> = {};
  const answer = (name: string, value: unknown) => (args: unknown) => {
    calls[name] = args;
    return Promise.resolve(value);
  };
  const found = {
    findFirst: ({ where }: { where: { id: string } }) =>
      Promise.resolve(where.id === 'nope' ? null : { id: where.id }),
  };
  // the codes are in the opposite order of the ids p1 ... p4
  const product = (id: string) => ({
    id,
    code: `P-${9 - Number(id.slice(1))}`,
    name: `name ${id}`,
    primaryItemUnit: { name: 'قطعة' },
  });
  const prisma = {
    branch: found,
    categories: found,
    employee: found,
    product: {
      ...found,
      // 'svc' is a SERVICE product (أجرة صيانة): only STOCK ones match
      findMany: ({
        where,
      }: {
        where: { id: { in: string[] }; itemType?: string };
      }) =>
        Promise.resolve(
          where.id.in
            .filter((id) => where.itemType !== 'STOCK' || id !== 'svc')
            .map(product),
        ),
    },
    supplier: {
      ...found,
      findMany: ({ where }: { where: { id: { in: string[] } } }) =>
        Promise.resolve(where.id.in.map((id) => ({ id, name: `s ${id}` }))),
    },
    salesReturnLine: {
      groupBy: answer(
        'returned',
        (data.returned ?? []).map(([productId, q]) => ({
          productId,
          _sum: { baseQuantity: D(q) },
        })),
      ),
    },
    scrapNoteLine: { groupBy: answer('scrapped', data.scrapped ?? []) },
    maintenanceOrder: {
      groupBy: answer(
        'orders',
        data.groups ??
          (data.orders ?? []).map(([productId, underWarranty, n]) => ({
            productId,
            underWarranty,
            _count: { _all: n },
          })),
      ),
      count: answer('cancelled', data.cancelled ?? 0),
      findMany: (args: { where: { status: unknown } }) => {
        const delivered = args.where.status === 'DELIVERED';
        calls[delivered ? 'delivered' : 'open'] = args;
        return Promise.resolve((delivered ? data.delivered : data.open) ?? []);
      },
    },
  };
  const salesTrade = jest.fn().mockResolvedValue({
    rows: (data.sold ?? []).map(([key, q]) => ({
      key,
      invoicesQuantity: D(q),
    })),
  });
  const service = new ServiceReportsService(
    prisma as unknown as PrismaService,
    { salesTrade } as unknown as ReportsService,
  );
  return { service, calls, salesTrade };
}

/** The where of the read `name`. */
const whereOf = (calls: Record<string, unknown>, name: string) =>
  (calls[name] as { where: Record<string, unknown> }).where;

async function errorOf(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    const error = e as HttpException;
    return [error.getStatus(), error.getResponse()] as const;
  }
  throw new Error('expected an error');
}

describe('GET /reports/scrap-rate', () => {
  it('scrapRate = scrapped / sold x 100, 2 decimals half up; null when nothing was sold', () => {
    expect(scrapRateOf(D(1), D(2))).toBe('50.00');
    expect(scrapRateOf(D(2), D(3))).toBe('66.67');
    expect(scrapRateOf(D(1), D(800))).toBe('0.13');
    expect(scrapRateOf(D(0), D(5))).toBe('0.00');
    expect(scrapRateOf(D(3), D(0))).toBeNull();
  });

  it('one row per product with a number: the largest scrapQty first; scrapRate null when not sold; the totals add up', async () => {
    const { service } = setup({
      sold: [
        ['p1', 4],
        ['p2', 10],
        ['p4', 0], // a sound return only: not a number of this report
      ],
      returned: [['p1', 1]],
      scrapped: [scrap('p1', 'DEFECT', 1, '400'), scrap('p3', 'LOST', 5, '50')],
      orders: [
        ['p1', true, 1],
        ['p1', false, 2],
      ],
    });
    const { data } = await service.scrapRate(PERIOD, admin);
    expect(
      data.rows.map((r) => [r.productId, r.soldQty, r.scrapQty, r.scrapRate]),
    ).toEqual([
      ['p3', '0', '5', null],
      ['p1', '4', '1', '25.00'],
      ['p2', '10', '0', '0.00'],
    ]);
    expect(data.rows[1]).toEqual({
      productId: 'p1',
      code: 'P-8',
      name: 'name p1',
      unitName: 'قطعة',
      soldQty: '4',
      damagedReturnQty: '1',
      scrapQty: '1',
      scrapRate: '25.00',
      maintenanceCount: 3,
      warrantyCount: 1,
      totalCost: '400.00',
    });
    expect(data.totals).toEqual({
      soldQty: '14',
      damagedReturnQty: '1',
      scrapQty: '6',
      scrapRate: '42.86',
      maintenanceCount: 3,
      warrantyCount: 1,
      totalCost: '450.00',
    });
  });

  it('a SERVICE product (أجرة صيانة) never gets a row and its sold quantity is not in the totals', async () => {
    const { service } = setup({
      sold: [
        ['p1', 2],
        ['svc', 1], // the charge invoice's «أجرة صيانة» line
      ],
      scrapped: [scrap('p1', 'DEFECT', 1, '400')],
    });
    const { data } = await service.scrapRate(PERIOD, admin);
    expect(data.rows.map((r) => r.productId)).toEqual(['p1']);
    expect(data.totals).toMatchObject({
      soldQty: '2',
      scrapQty: '1',
      scrapRate: '50.00',
    });
  });

  it('the same scrapQty -> by code; an empty period -> no rows, scrapRate null', async () => {
    const { service } = setup({
      sold: [
        ['p1', 1],
        ['p2', 1],
      ],
    });
    const { data } = await service.scrapRate(PERIOD, admin);
    expect(data.rows.map((r) => r.code)).toEqual(['P-7', 'P-8']);

    const empty = (await setup().service.scrapRate(PERIOD, admin)).data;
    expect([empty.rows, empty.byReason, empty.bySupplier]).toEqual([
      [],
      [],
      [],
    ]);
    expect(empty.totals.scrapRate).toBeNull();
  });

  it('byReason adds up the products; bySupplier has only the lines with a supplier', async () => {
    const { service } = setup({
      scrapped: [
        scrap('p1', 'DEFECT', 1, '400', 'nile'),
        scrap('p2', 'DEFECT', 2, '20.50', 'nile'),
        scrap('p2', 'BROKEN', 7, '70'),
      ],
    });
    const { data } = await service.scrapRate(PERIOD, admin);
    expect(data.byReason).toEqual([
      { reason: 'BROKEN', quantity: '7', totalCost: '70.00' },
      { reason: 'DEFECT', quantity: '3', totalCost: '420.50' },
    ]);
    expect(data.bySupplier).toEqual([
      {
        supplierId: 'nile',
        name: 's nile',
        quantity: '3',
        totalCost: '420.50',
      },
    ]);
  });

  it('?supplierId: only his scrap lines are read, and only the products he has scrap of are rows (with their full sold quantity)', async () => {
    const { service, calls } = setup({
      sold: [
        ['p1', 4],
        ['p2', 10],
      ],
      scrapped: [scrap('p1', 'DEFECT', 1, '400', 'nile')],
    });
    const { data } = await service.scrapRate(
      { ...PERIOD, supplierId: 'nile' },
      admin,
    );
    expect(whereOf(calls, 'scrapped')).toMatchObject({ supplierId: 'nile' });
    expect(data.rows.map((r) => [r.productId, r.soldQty])).toEqual([
      ['p1', '4'],
    ]);
    expect(data.totals.soldQty).toBe('4');
  });

  it('branch scope: a scoped user reads his own branch everywhere; another branch -> 403 field branchId', async () => {
    const { service, calls, salesTrade } = setup();
    await service.scrapRate(PERIOD, maadi);
    expect(salesTrade).toHaveBeenCalledWith(
      expect.objectContaining({ branchId: 'maadi' }),
      'product',
    );
    expect(whereOf(calls, 'returned').salesReturn).toMatchObject({
      branchId: 'maadi',
      status: 'POSTED',
      condition: 'DAMAGED',
    });
    expect(whereOf(calls, 'scrapped').scrapNote).toMatchObject({
      branchId: 'maadi',
      status: 'POSTED',
    });
    expect(whereOf(calls, 'orders')).toMatchObject({
      branchId: 'maadi',
      status: { not: 'CANCELLED' },
    });

    const other = await errorOf(
      service.scrapRate({ ...PERIOD, branchId: 'nasr' }, maadi),
    );
    expect(other).toMatchObject([
      403,
      { code: 'FORBIDDEN', field: 'branchId' },
    ]);
  });

  it('an id that never existed -> 404; dateFrom after dateTo -> 400; a missing date -> a validation error', async () => {
    const { service } = setup();
    for (const key of ['categoryId', 'productId', 'supplierId', 'branchId']) {
      const [status] = await errorOf(
        service.scrapRate({ ...PERIOD, [key]: 'nope' }, admin),
      );
      expect([key, status]).toEqual([key, 404]);
    }
    const [status] = await errorOf(
      service.scrapRate(
        { dateFrom: '2026-12-07', dateTo: '2026-12-01' },
        admin,
      ),
    );
    expect(status).toBe(400);
    const bad = (query: object) =>
      validateSync(plainToInstance(ScrapRateQueryDto, query)).map(
        (e) => e.property,
      );
    expect(bad({ dateTo: '2026-12-07' })).toEqual(['dateFrom']);
    expect(bad({ dateFrom: '2026-12-01' })).toEqual(['dateTo']);
    expect(bad(PERIOD)).toEqual([]);
  });

  it('without cost.view totalCost disappears (rows, totals, byReason, bySupplier) and the quantities stay', async () => {
    const { service } = setup({
      sold: [['p1', 2]],
      scrapped: [scrap('p1', 'DEFECT', 1, '400', 'nile')],
    });
    const answer = await service.scrapRate(PERIOD, admin);
    expect(JSON.stringify(answer).match(/totalCost/g)).toHaveLength(4);
    const seen = stripCost(answer);
    expect(JSON.stringify(seen)).not.toContain('totalCost');
    expect(seen.data.rows[0]).toMatchObject({
      scrapQty: '1',
      scrapRate: '50.00',
    });
  });
});

describe('GET /reports/maintenance', () => {
  const group = (
    status: string,
    result: string | null,
    underWarranty: boolean,
    n: number,
  ) => ({ status, result, underWarranty, _count: { _all: n } });

  it('received counts the cancelled ones, underWarranty does not; byStatus / byResult have every key', async () => {
    const { service } = setup({
      groups: [
        group('DELIVERED', 'REPLACED', true, 2),
        group('DELIVERED', 'REPAIRED', false, 1),
        group('CANCELLED', null, true, 4),
        group('RECEIVED', null, true, 1),
      ],
      cancelled: 3,
    });
    const { data } = await service.maintenance(PERIOD, admin);
    expect([data.received, data.underWarranty, data.cancelled]).toEqual([
      8, 3, 3,
    ]);
    expect(data.byStatus).toEqual({
      RECEIVED: 1,
      IN_REPAIR: 0,
      READY: 0,
      DELIVERED: 3,
      CANCELLED: 4,
    });
    expect(data.byResult).toEqual({
      REPAIRED: 1,
      REPLACED: 2,
      SCRAPPED: 0,
      RETURNED_TO_SUPPLIER: 0,
      NO_FAULT: 0,
    });
  });

  it('the delivered ones: the average of the days, the cost of the warranty parts, chargedNet = the POSTED charge invoices before tax in the base currency', async () => {
    const { service } = setup({
      delivered: [
        deliveredOrder({
          underWarranty: true,
          deliveredDate: day('2026-12-03'), // 2 days
          parts: [{ totalCost: D('400') }, { totalCost: D('10.50') }],
        }),
        deliveredOrder({ chargeInvoice: charge() }),
        deliveredOrder({
          chargeInvoice: charge({
            subTotal: D(10),
            discountValue: D(1),
            exchangeRate: D(50),
          }),
        }),
        deliveredOrder({ chargeInvoice: charge({ status: 'CANCELLED' }) }),
        deliveredOrder({ chargeInvoice: charge({ status: 'DRAFT' }) }),
        deliveredOrder({ chargeInvoice: charge({ deletedAt: new Date() }) }),
      ],
    });
    const { data } = await service.maintenance(PERIOD, admin);
    expect([data.delivered, data.avgDaysToDeliver]).toEqual([6, '0.33']);
    expect(data.warranty).toEqual({ orders: 1, totalCost: '410.50' });
    expect(data.chargedNet).toBe('600.00'); // 150 + (10 - 1) x 50
  });

  it('nothing delivered -> avgDaysToDeliver null, 0.00', async () => {
    const { data } = await setup().service.maintenance({}, admin);
    expect([data.avgDaysToDeliver, data.warranty, data.chargedNet]).toEqual([
      null,
      { orders: 0, totalCost: '0.00' },
      '0.00',
    ]);
  });

  describe('open', () => {
    const before = { ...process.env };
    afterEach(() => {
      process.env = { ...before };
    });

    it('daysOpen and late from the clock: expected yesterday is late, today is not; the period is not in the read', async () => {
      process.env.NODE_ENV = 'test';
      process.env.APP_FIXED_NOW = '2026-12-07T10:00:00+02:00';
      const order = (id: string, expected: string | null) => ({
        id,
        receivedDate: day('2026-12-05'),
        expectedDate: expected && day(expected),
      });
      const { service, calls } = setup({
        open: [
          order('a', '2026-12-06'),
          order('b', '2026-12-07'),
          order('c', null),
        ],
      });
      const { data } = await service.maintenance(PERIOD, admin);
      expect(data.open).toMatchObject([
        { id: 'a', expectedDate: '2026-12-06', daysOpen: 2, late: true },
        { id: 'b', receivedDate: '2026-12-05', daysOpen: 2, late: false },
        { id: 'c', expectedDate: null, daysOpen: 2, late: false },
      ]);
      expect(whereOf(calls, 'open')).toEqual({
        deletedAt: null,
        status: { in: ['RECEIVED', 'IN_REPAIR', 'READY'] },
      });
    });
  });

  it('cancelled = the Cairo days of the period (a timestamp column)', async () => {
    const { service, calls } = setup();
    await service.maintenance(PERIOD, admin);
    expect(whereOf(calls, 'cancelled').cancelledDate).toEqual({
      gte: new Date('2026-11-30T22:00:00Z'),
      lt: new Date('2026-12-07T22:00:00Z'),
    });
  });

  it('branch scope and ?technicianId on every read; another branch -> 403; a technician that never existed -> 404', async () => {
    const { service, calls } = setup();
    await service.maintenance({ ...PERIOD, technicianId: 'tech' }, maadi);
    for (const read of ['orders', 'delivered', 'cancelled', 'open'])
      expect(whereOf(calls, read)).toMatchObject({
        branchId: 'maadi',
        technicianId: 'tech',
        deletedAt: null,
      });

    const other = await errorOf(
      service.maintenance({ branchId: 'nasr' }, maadi),
    );
    expect(other).toMatchObject([
      403,
      { code: 'FORBIDDEN', field: 'branchId' },
    ]);
    const [status] = await errorOf(
      service.maintenance({ technicianId: 'nope' }, admin),
    );
    expect(status).toBe(404);
  });

  it('without cost.view warranty.totalCost disappears; chargedNet (revenue) stays', async () => {
    const { service } = setup({
      delivered: [
        deliveredOrder({
          underWarranty: true,
          parts: [{ totalCost: D(400) }],
          chargeInvoice: charge(),
        }),
      ],
    });
    const seen = stripCost(await service.maintenance(PERIOD, admin));
    expect(seen.data.warranty).toEqual({ orders: 1 });
    expect(seen.data.chargedNet).toBe('150.00');
  });
});
