import { HttpException } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import type { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../guards/auth.guard';
import type { JournalService } from '../journal/journal.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { StockService } from '../stock/stock.service';
import type { CreateSalesReturnDto } from './dto/create-sales-return.dto';
import { SalesReturnsService } from './sales-returns.service';

// Week 8 Task 2: the condition of a return decides ONE thing, its warehouse:
// SOUND = the invoice's (as always), DAMAGED = the branch's damaged one.
describe('SalesReturnsService: condition -> warehouse', () => {
  const D = (v: number) => new Prisma.Decimal(v);
  const user = { sub: 'u1', allBranches: true } as unknown as AuthUser;
  const line = {
    id: 'l1',
    productId: 'p1',
    itemUnitId: 'u',
    unitFactor: D(1),
    quantity: D(2),
    lineTotal: D(1300),
    stockUnitCost: D(400),
    taxPercent: D(14), // Week 9 Task 2: a return line takes its invoice line's rate
  };
  const invoice = {
    id: 'si6',
    status: 'POSTED',
    invoiceDate: new Date('2026-12-07'),
    customerId: 'c1',
    branchId: 'b1',
    warehouseId: 'w-maadi',
    subTotal: D(1300),
    discountValue: D(0),
    discountPercent: D(0),
    taxPercent: D(14),
    lines: [line],
  };

  const setup = (current?: { condition: string; warehouseId: string }) => {
    const create = jest.fn().mockResolvedValue({ id: 'r1', code: 'SR' });
    const update = jest.fn().mockResolvedValue({ id: 'r1', code: 'SR' });
    const draft = {
      id: 'r1',
      status: 'DRAFT',
      returnDate: new Date('2026-12-07'),
      salesInvoiceId: 'si6',
      reason: null,
      notes: null,
      refundAmount: D(0),
      lines: [
        {
          salesInvoiceLineId: 'l1',
          quantity: D(1),
          notes: null,
          taxPercent: D(14), // Week 9 Task 2: the answer's taxes read it
        },
      ],
      _count: { lines: 1 },
      ...current,
    };
    const active = { findFirst: () => Promise.resolve({ id: 'x' }) };
    const prisma = {
      salesInvoice: { findFirst: () => Promise.resolve(invoice) },
      customer: active,
      branch: active,
      inventory: {
        findFirst: ({ where }: { where: { isDamaged?: boolean } }) =>
          Promise.resolve(
            where.isDamaged
              ? { id: 'w-damaged' }
              : { id: 'w-maadi', branchId: 'b1' },
          ),
      },
      salesReturnLine: { groupBy: () => Promise.resolve([]) },
      salesReturn: {
        create,
        update,
        updateMany: () => Promise.resolve({ count: 1 }),
        findFirst: () => Promise.resolve(draft),
        findUniqueOrThrow: () => Promise.resolve(draft),
        findFirstOrThrow: () => Promise.resolve(draft),
      },
      $transaction: (work: (tx: unknown) => Promise<unknown>) => work(prisma),
    };
    const service = new SalesReturnsService(
      prisma as unknown as PrismaService,
      { next: () => Promise.resolve('SR') },
      {} as StockService,
      {} as JournalService,
      { log: () => Promise.resolve() } as unknown as AuditService,
    );
    /** condition + warehouseId of the row written by the create / the update. */
    const written = (fn: jest.Mock) => {
      const { data } = (
        fn.mock.calls as [{ data: Record<string, unknown> }][]
      )[0][0];
      return [data.condition, data.warehouseId];
    };
    return { service, create, update, written };
  };

  const dto = (over: Partial<CreateSalesReturnDto> = {}) => ({
    returnDate: '2026-12-07',
    salesInvoiceId: 'si6',
    lines: [{ salesInvoiceLineId: 'l1', quantity: 1 }],
    ...over,
  });

  const refused = async (work: Promise<unknown>) => {
    const e = await work.catch((error: unknown) => error);
    expect(e).toBeInstanceOf(HttpException);
    return (e as HttpException).getResponse();
  };

  it('create: no condition = SOUND, the warehouse of the invoice (as before Week 8)', async () => {
    const t = setup();
    await t.service.create(dto(), user);
    expect(t.written(t.create)).toEqual(['SOUND', 'w-maadi']);
  });

  it("create DAMAGED: the branch's damaged warehouse; sending that very id is fine", async () => {
    for (const warehouseId of [undefined, 'w-damaged']) {
      const t = setup();
      await t.service.create(dto({ condition: 'DAMAGED', warehouseId }), user);
      expect(t.written(t.create)).toEqual(['DAMAGED', 'w-damaged']);
    }
  });

  it("another warehouseId -> 400 field warehouseId: DAMAGED with the invoice's, SOUND with the damaged one", async () => {
    const t = setup();
    expect(
      await refused(
        t.service.create(
          dto({ condition: 'DAMAGED', warehouseId: 'w-maadi' }),
          user,
        ),
      ),
    ).toMatchObject({
      statusCode: 400,
      code: 'BAD_REQUEST',
      field: 'warehouseId',
      message: "warehouseId must be the branch's damaged-goods warehouse",
    });
    expect(
      await refused(t.service.create(dto({ warehouseId: 'w-damaged' }), user)),
    ).toMatchObject({
      statusCode: 400,
      field: 'warehouseId',
      message: "warehouseId must be the invoice's warehouse",
    });
    expect(t.create).not.toHaveBeenCalled();
  });

  it('PATCH: the condition moves the draft both ways; another field leaves a DAMAGED draft where it is', async () => {
    const sound = { condition: 'SOUND', warehouseId: 'w-maadi' };
    const damaged = { condition: 'DAMAGED', warehouseId: 'w-damaged' };
    for (const [before, patch, after] of [
      [sound, { condition: 'DAMAGED' }, ['DAMAGED', 'w-damaged']],
      [damaged, { condition: 'SOUND' }, ['SOUND', 'w-maadi']],
      [damaged, { notes: 'x' }, ['DAMAGED', 'w-damaged']],
      [sound, { notes: 'x' }, ['SOUND', 'w-maadi']],
    ] as const) {
      const t = setup(before);
      await t.service.update('r1', patch, user);
      expect(t.written(t.update)).toEqual(after);
    }
  });
});
