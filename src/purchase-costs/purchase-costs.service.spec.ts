import { HttpException } from '@nestjs/common';
import { PurchaseCostsService } from './purchase-costs.service';
import type { AuthUser } from '../guards/auth.guard';
import type { PrismaService } from '../prisma/prisma.service';
import type { AccountsService } from '../accounts/accounts.service';
import type { AuditService } from '../audit/audit.service';
import type { StockService } from '../stock/stock.service';
import type { JournalService } from '../journal/journal.service';

/**
 * The checks of the purchase invoice that the big test doesn't reach (Week 10
 * Task 2): not POSTED, no stock line, another branch. A fake prisma: nothing
 * is written, NumberingService is never called (a refused request uses no
 * number).
 */
const admin = {
  sub: 'u1',
  id: 'u1',
  branchId: 'b-maadi',
  allBranches: true,
  isSuperAdmin: true,
} as AuthUser;
const nasrCity = {
  ...admin,
  branchId: 'b-nasr',
  allBranches: false,
  isSuperAdmin: false,
} as AuthUser;

function service(invoice: object | null) {
  const next = jest.fn();
  const prisma = {
    purchaseInvoice: {
      findFirst: jest.fn().mockResolvedValue(invoice),
      findUniqueOrThrow: jest.fn().mockResolvedValue(invoice),
    },
    $transaction: jest.fn(),
  };
  const svc = new PurchaseCostsService(
    prisma as unknown as PrismaService,
    { next },
    {} as AccountsService,
    {} as AuditService,
    {} as StockService,
    {} as JournalService,
  );
  return { svc, next, prisma };
}

const invoice = (rest: object = {}) => ({
  id: 'pi-1',
  status: 'POSTED',
  invoiceDate: new Date('2026-12-07'),
  branchId: 'b-maadi',
  warehouseId: 'w-maadi',
  lines: [
    { id: 'l1', productId: 'p1', baseQuantity: '12', stockUnitCost: '20' },
  ],
  ...rest,
});

const body = {
  costDate: '2026-12-07',
  purchaseInvoiceId: 'pi-1',
  supplierId: 's1',
  lines: [{ type: 'SHIPPING' as const, amount: 150 }],
};

async function refusal(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    const e = error as HttpException;
    const res = e.getResponse() as Record<string, unknown>;
    return [e.getStatus(), res.code, res.field, res.message];
  }
  throw new Error('not refused');
}

describe('PurchaseCostsService: the purchase invoice checks', () => {
  it('a DRAFT invoice -> 400 BAD_REQUEST "The purchase invoice must be POSTED"', async () => {
    const { svc, next } = service(invoice({ status: 'DRAFT' }));
    expect(await refusal(svc.create(body, admin))).toEqual([
      400,
      'BAD_REQUEST',
      'purchaseInvoiceId',
      'The purchase invoice must be POSTED',
    ]);
    expect(next).not.toHaveBeenCalled();
  });

  it('a CANCELLED invoice -> the same 400', async () => {
    const { svc } = service(invoice({ status: 'CANCELLED' }));
    expect((await refusal(svc.create(body, admin)))[3]).toBe(
      'The purchase invoice must be POSTED',
    );
  });

  it('only SERVICE lines (the query keeps the stock lines: none) -> 400 "The purchase invoice has no stock lines"', async () => {
    const { svc, prisma, next } = service(invoice({ lines: [] }));
    expect(await refusal(svc.create(body, admin))).toEqual([
      400,
      'BAD_REQUEST',
      'purchaseInvoiceId',
      'The purchase invoice has no stock lines',
    ]);
    const [[args]] = prisma.purchaseInvoice.findUniqueOrThrow.mock.calls as [
      [{ select: { lines: { where: object; orderBy: object } } }],
    ];
    expect(args.select.lines.where).toEqual({
      product: { itemType: { not: 'SERVICE' } },
    });
    expect(args.select.lines.orderBy).toEqual({ id: 'asc' });
    expect(next).not.toHaveBeenCalled();
  });

  it("another branch's invoice (a scoped user) -> 403 FORBIDDEN field purchaseInvoiceId", async () => {
    const { svc, next } = service(invoice());
    const [status, code, field] = await refusal(svc.create(body, nasrCity));
    expect([status, code, field]).toEqual([
      403,
      'FORBIDDEN',
      'purchaseInvoiceId',
    ]);
    expect(next).not.toHaveBeenCalled();
  });

  it('an unknown invoice -> 400 DOES_NOT_EXIST (before anything else)', async () => {
    const { svc } = service(null);
    expect(await refusal(svc.create(body, admin))).toEqual([
      400,
      'DOES_NOT_EXIST',
      'purchaseInvoiceId',
      'purchaseInvoiceId does not exist',
    ]);
  });
});
