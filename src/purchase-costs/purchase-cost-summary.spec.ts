import { HttpException } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import type { AuthUser } from '../guards/auth.guard';
import type { PrismaService } from '../prisma/prisma.service';
import type { NumberingService } from '../numbering/numbering.service';
import type { AccountsService } from '../accounts/accounts.service';
import type { AuditService } from '../audit/audit.service';
import type { StockService } from '../stock/stock.service';
import type { JournalService } from '../journal/journal.service';
import { summarizeCosts, type SummaryCost } from './purchase-cost-summary';
import { PurchaseCostsService } from './purchase-costs.service';

const D = (v: string | number) => new Prisma.Decimal(v);

/** LC-2026-000002 of the story: customs 200 + clearance 50 on PI-2 (النيل). */
const lc2: SummaryCost = {
  totalAmount: D(250),
  lines: [
    { type: 'CLEARANCE', amount: D(50) },
    { type: 'CUSTOMS', amount: D(200) },
  ],
  allocations: [
    { stockCost: D(45), cogsCost: D(15) },
    { stockCost: D('47.5'), cogsCost: D('142.5') },
  ],
  purchaseInvoice: {
    id: 'pi2',
    code: 'PI-2026-000002',
    supplier: { name: 'النيل' },
  },
};
const other: SummaryCost = {
  totalAmount: D('30.5'),
  lines: [
    { type: 'OTHER', amount: D('0.5') },
    { type: 'SHIPPING', amount: D(30) },
  ],
  allocations: [{ stockCost: D('30.5'), cogsCost: D(0) }],
  purchaseInvoice: {
    id: 'pi1',
    code: 'PI-2026-000001',
    supplier: { name: 'المصنع' },
  },
};

describe('summarizeCosts', () => {
  it('the story: LC-2 alone', () => {
    expect(summarizeCosts([lc2])).toEqual({
      count: 1,
      totalAmount: '250.00',
      stockCost: '92.50',
      cogsCost: '157.50',
      byType: [
        { type: 'CUSTOMS', amount: '200.00' },
        { type: 'CLEARANCE', amount: '50.00' },
      ],
      byInvoice: [
        {
          purchaseInvoiceId: 'pi2',
          code: 'PI-2026-000002',
          supplierName: 'النيل',
          amount: '250.00',
        },
      ],
    });
  });

  it('several costs: the types in the enum order, one row per invoice, by code', () => {
    const d = summarizeCosts([lc2, other, lc2]);
    expect([d.count, d.totalAmount, d.stockCost, d.cogsCost]).toEqual([
      3,
      '530.50',
      '215.50',
      '315.00',
    ]);
    expect(d.byType.map((t) => [t.type, t.amount])).toEqual([
      ['SHIPPING', '30.00'],
      ['CUSTOMS', '400.00'],
      ['CLEARANCE', '100.00'],
      ['OTHER', '0.50'],
    ]);
    expect(d.byInvoice.map((i) => [i.code, i.amount])).toEqual([
      ['PI-2026-000001', '30.50'],
      ['PI-2026-000002', '500.00'],
    ]);
  });

  it('nothing in the period: zeros and empty lists', () => {
    expect(summarizeCosts([])).toEqual({
      count: 0,
      totalAmount: '0.00',
      stockCost: '0.00',
      cogsCost: '0.00',
      byType: [],
      byInvoice: [],
    });
  });
});

/** The branch scope and the filters that the big test can't reach (no scoped user there has the key). */
describe('PurchaseCostsService.summary: the scope and the filters', () => {
  const admin = { sub: 'u1', branchId: null, allBranches: true } as AuthUser;
  const nasrCity = {
    sub: 'u2',
    branchId: 'b-nasr',
    allBranches: false,
  } as AuthUser;

  function service(found: object | null = { id: 'x' }) {
    const findMany = jest
      .fn<Promise<unknown[]>, [{ where: Record<string, unknown> }]>()
      .mockResolvedValue([]);
    const prisma = {
      branch: { findFirst: jest.fn().mockResolvedValue(found) },
      supplier: { findFirst: jest.fn().mockResolvedValue(found) },
      purchaseCost: { findMany },
    };
    const svc = new PurchaseCostsService(
      prisma as unknown as PrismaService,
      {} as NumberingService,
      {} as AccountsService,
      {} as AuditService,
      {} as StockService,
      {} as JournalService,
    );
    return { svc, where: () => findMany.mock.calls[0][0].where };
  }
  const status = (promise: Promise<unknown>) =>
    promise.then(
      () => 200,
      (e: HttpException) => e.getStatus(),
    );

  it('POSTED only, by costDate; supplierId = the purchase invoice supplier, not the payee', async () => {
    const { svc, where } = service();
    await svc.summary(
      { dateFrom: '2026-12-01', dateTo: '2026-12-07', supplierId: 's1' },
      admin,
    );
    expect(where()).toEqual({
      status: 'POSTED',
      deletedAt: null,
      costDate: { gte: new Date('2026-12-01'), lte: new Date('2026-12-07') },
      purchaseInvoice: { supplierId: 's1' },
    });
  });

  it('a user of one branch: his branch only; another branch -> 403', async () => {
    const { svc, where } = service();
    await svc.summary({}, nasrCity);
    expect(where().branchId).toBe('b-nasr');
    expect(await status(svc.summary({ branchId: 'b-maadi' }, nasrCity))).toBe(
      403,
    );
  });

  it('an unknown branchId / supplierId -> 404', async () => {
    const { svc } = service(null);
    expect(await status(svc.summary({ branchId: 'no' }, admin))).toBe(404);
    expect(await status(svc.summary({ supplierId: 'no' }, admin))).toBe(404);
  });
});
