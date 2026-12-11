import { HttpException } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import type { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../guards/auth.guard';
import type { JournalService } from '../journal/journal.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { ProductUnitsService } from '../product-units/product-units.service';
import type { StockService } from '../stock/stock.service';
import type { CreateScrapNoteDto } from './dto/create-scrap-note.dto';
import { ScrapNotesService } from './scrap-notes.service';

const D = (v: number | string) => new Prisma.Decimal(v);
const user = { sub: 'u1', allBranches: true } as unknown as AuthUser;

/** The service on a fake db with ONE note in `status` (2 lines: p2 then p1). */
function setup(status: string) {
  const note = {
    id: 'sw1',
    code: 'SW-2026-000001',
    status,
    branchId: 'b1',
    warehouseId: 'w1',
    lines: [
      { id: 'l1', productId: 'p2', baseQuantity: D(3) },
      { id: 'l2', productId: 'p1', baseQuantity: D(2) },
    ],
  };
  const row = () => Promise.resolve({ id: 'x', branchId: 'b1' });
  const updateMany = jest.fn(({ where }: { where: { status: string } }) =>
    Promise.resolve({ count: where.status === status ? 1 : 0 }),
  );
  const lineUpdate = jest.fn();
  const prisma = {
    inventory: { findFirst: row, findUnique: row },
    product: { findFirst: row },
    supplier: { findFirst: row },
    scrapNote: {
      updateMany,
      update: jest.fn(),
      create: jest.fn().mockResolvedValue({ id: 'sw1' }),
      findFirst: () => Promise.resolve(note),
      findUniqueOrThrow: () => Promise.resolve(note),
    },
    scrapNoteLine: { update: lineUpdate },
    stockMovement: {
      findMany: () =>
        Promise.resolve([
          {
            productId: 'p1',
            warehouseId: 'w1',
            quantity: D(-2),
            unitCost: D('10.6818'),
            sourceLineId: 'l2',
          },
        ]),
    },
    $transaction: (work: (tx: unknown) => Promise<unknown>) => work(prisma),
  };
  const stockOut = jest.fn().mockResolvedValue({
    movement: { unitCost: D('10.6818'), totalCost: D('-21.36') },
  });
  const stockIn = jest.fn();
  const recordDocument = jest.fn().mockResolvedValue({ id: 'je1' });
  const reverseDocument = jest.fn();
  const service = new ScrapNotesService(
    prisma as unknown as PrismaService,
    { next: () => Promise.resolve('SW') },
    {
      getUnitFactor: () => Promise.resolve(D(12)),
    } as unknown as ProductUnitsService,
    {
      stockOut,
      stockIn,
      assertNotService: () => Promise.resolve(),
    } as unknown as StockService,
    { recordDocument, reverseDocument } as unknown as JournalService,
    { log: () => Promise.resolve() } as unknown as AuditService,
  );
  return {
    service,
    prisma,
    stockOut,
    stockIn,
    lineUpdate,
    recordDocument,
    reverseDocument,
  };
}

const refused = async (work: Promise<unknown>) => {
  const e = await work.catch((error: unknown) => error);
  expect(e).toBeInstanceOf(HttpException);
  return (e as HttpException).getResponse();
};

describe('ScrapNotesService', () => {
  const dto = (lines: object[]) =>
    ({
      scrapDate: '2026-12-07',
      warehouseId: 'w1',
      lines,
    }) as unknown as CreateScrapNoteDto;
  const line = { itemUnitId: 'carton', quantity: 2, reason: 'BROKEN' };

  it("create: the branch is the warehouse's, baseQuantity = quantity x the unit's factor (2 cartons = 24)", async () => {
    const t = setup('DRAFT');
    await t.service.create(dto([{ ...line, productId: 'p1' }]), user);
    const { data } = (
      t.prisma.scrapNote.create.mock.calls as [
        {
          data: {
            branchId: string;
            lines: { create: { baseQuantity: Prisma.Decimal }[] };
          };
        },
      ][]
    )[0][0];
    expect(data.branchId).toBe('b1');
    expect(data.lines.create[0].baseQuantity.toString()).toBe('24');
  });

  it('the same product on two lines -> 400 BAD_REQUEST field lines.1.productId, nothing saved', async () => {
    const t = setup('DRAFT');
    const twice = dto([
      { ...line, productId: 'p1' },
      { ...line, productId: 'p1', reason: 'LOST' },
    ]);
    expect(await refused(t.service.create(twice, user))).toMatchObject({
      statusCode: 400,
      code: 'BAD_REQUEST',
      field: 'lines.1.productId',
      message: 'This product is already on another line of the scrap note',
    });
    expect(t.prisma.scrapNote.create).not.toHaveBeenCalled();
  });

  it('post a DRAFT: SCRAP out in product order, the cost saved on each line (positive), then the entry', async () => {
    const t = setup('DRAFT');
    await t.service.post('sw1', user);
    const out = t.stockOut.mock.calls as [unknown, Record<string, unknown>][];
    expect(out.map(([, a]) => [a.productId, a.type, a.sourceType])).toEqual([
      ['p1', 'SCRAP', 'SW'],
      ['p2', 'SCRAP', 'SW'],
    ]);
    expect(t.lineUpdate).toHaveBeenCalledWith({
      where: { id: 'l2' },
      data: { unitCost: D('10.6818'), totalCost: D('21.36') },
    });
    expect(t.recordDocument).toHaveBeenCalledWith(t.prisma, 'SW', 'sw1', 'u1');
    expect(t.prisma.scrapNote.update).toHaveBeenCalledWith({
      where: { id: 'sw1' },
      data: { journalEntryId: 'je1' },
    });
  });

  it('cancel a POSTED: back in with SCRAP_CANCEL at the cost it left with, then the entry reversed', async () => {
    const t = setup('POSTED');
    await t.service.cancel('sw1', user);
    const [, back] = (
      t.stockIn.mock.calls as [unknown, Record<string, unknown>][]
    )[0];
    expect(back).toMatchObject({ type: 'SCRAP_CANCEL', warehouseId: 'w1' });
    expect([String(back.quantity), String(back.unitCost)]).toEqual([
      '2',
      '10.6818',
    ]);
    expect(t.reverseDocument).toHaveBeenCalledWith(t.prisma, 'SW', 'sw1', 'u1');
  });

  it('any other status -> 409 INVALID_STATUS, no stock and no entry', async () => {
    for (const [status, action, message] of [
      ['POSTED', 'post', 'only a DRAFT scrap note can be posted'],
      ['CANCELLED', 'post', 'only a DRAFT scrap note can be posted'],
      ['DRAFT', 'cancel', 'only a POSTED scrap note can be cancelled'],
      ['CANCELLED', 'cancel', 'only a POSTED scrap note can be cancelled'],
      ['POSTED', 'remove', 'only a DRAFT scrap note can be deleted'],
    ] as const) {
      const t = setup(status);
      expect(await refused(t.service[action]('sw1', user))).toMatchObject({
        statusCode: 409,
        code: 'INVALID_STATUS',
        message: `This scrap note is ${status}: ${message}`,
      });
      expect(t.stockOut).not.toHaveBeenCalled();
      expect(t.stockIn).not.toHaveBeenCalled();
      expect(t.recordDocument).not.toHaveBeenCalled();
      expect(t.reverseDocument).not.toHaveBeenCalled();
    }
    const t = setup('POSTED');
    expect(await refused(t.service.update('sw1', {}, user))).toMatchObject({
      statusCode: 409,
      message:
        'This scrap note is POSTED: only a DRAFT scrap note can be edited',
    });
  });
});
