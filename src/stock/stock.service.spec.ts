import { HttpException } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import type { PrismaService } from '../prisma/prisma.service';
import { StockService } from './stock.service';
import type { DecimalInput } from '../utils/document/document-totals';

// Unit tests of StockService.addCost / removeCost / movementsAfter (Week 10
// Task 1), on a fake transaction: the averages of the story of
// doc/week10/00-overview.txt (paste and electric brush in Maadi).
const D = (v: DecimalInput) => new Prisma.Decimal(v);
type Tx = Prisma.TransactionClient;

interface Row {
  id: string;
  productId: string;
  inventoryId: string;
  quantity: Prisma.Decimal;
  costPrice: Prisma.Decimal;
  deletedAt: Date | null;
}

/** A fake tx with ONE balance row (or none) that records every write. */
function fakeTx(row: Omit<Row, 'id' | 'productId' | 'inventoryId'> | null) {
  const state: { row: Row | null } = {
    row: row && { id: 'pi1', productId: 'p1', inventoryId: 'w1', ...row },
  };
  const calls = {
    locks: 0,
    createMany: jest.fn(),
    update: jest.fn(({ data }: { data: { costPrice: Prisma.Decimal } }) => {
      state.row = { ...state.row!, ...data };
      return Promise.resolve(state.row);
    }),
    movements: [] as Record<string, unknown>[],
    findMany: jest.fn().mockResolvedValue([]),
  };
  const tx = {
    $executeRaw: () => {
      calls.locks++;
      return Promise.resolve(1);
    },
    productInventory: {
      createMany: calls.createMany,
      findUnique: () => Promise.resolve(state.row),
      update: calls.update,
    },
    stockMovement: {
      create: ({ data }: { data: Record<string, unknown> }) => {
        calls.movements.push(data);
        return Promise.resolve({ id: `m${calls.movements.length}`, ...data });
      },
      findMany: calls.findMany,
    },
  };
  return { tx: tx as unknown as Tx, calls, state };
}

const service = new StockService({} as PrismaService);
const source = {
  userId: 'u1',
  sourceType: 'LC' as const,
  sourceId: 'lc1',
  sourceLineId: 'alloc1',
  sourceCode: 'LC-2026-000001',
};
const add = (tx: Tx, value: DecimalInput) =>
  service.addCost(tx, {
    productId: 'p1',
    warehouseId: 'w1',
    value,
    type: 'LANDED_COST',
    ...source,
  });
const remove = (tx: Tx, value: DecimalInput) =>
  service.removeCost(tx, {
    productId: 'p1',
    warehouseId: 'w1',
    value,
    type: 'LANDED_COST_CANCEL',
    ...source,
  });
const stock = (quantity: string, costPrice: string) => ({
  quantity: D(quantity),
  costPrice: D(costPrice),
  deletedAt: null,
});
/** The movement fields that matter, as strings. */
const short = (m: Record<string, unknown>) =>
  [
    m.type,
    String(m.quantity),
    String(m.unitCost),
    String(m.totalCost),
    String(m.balanceAfter),
    String(m.avgCostAfter),
    m.sourceType,
    m.sourceLineId,
  ].join(' ');

describe('StockService.addCost (decision 8)', () => {
  it.each([
    ['LC-1 paste: 40 @ 23.5 + 36.00', '40', '23.5', '36', '24.4'],
    ['LC-1 electric: 4 @ 390 + 114.00', '4', '390', '114', '418.5'],
    ['LC-2 paste: 30 @ 24.4 + 45.00', '30', '24.4', '45', '25.9'],
    ['LC-2 electric: 1 @ 418.5 + 47.50', '1', '418.5', '47.5', '466'],
  ])(
    '%s -> the same quantity, average %s',
    async (_name, qty, avg, value, newAvg) => {
      const { tx, calls, state } = fakeTx(stock(qty, avg));
      const res = await add(tx, value);
      expect(state.row!.quantity.toString()).toBe(qty);
      expect(state.row!.costPrice.toString()).toBe(newAvg);
      expect(calls.locks).toBe(1); // the row is locked (FOR UPDATE) like stockIn
      expect(calls.movements.map(short)).toEqual([
        `LANDED_COST 0 0 ${value} ${qty} ${newAvg} LC alloc1`,
      ]);
      expect(res.movement).not.toBeNull();
    },
  );

  it('the new average is rounded to 4 decimals: 3 @ 10 + 1.00 -> 10.3333', async () => {
    const { tx, state } = fakeTx(stock('3', '10'));
    await add(tx, '1');
    expect(state.row!.costPrice.toString()).toBe('10.3333');
  });

  it('value 0 -> nothing written, movement null (even without stock)', async () => {
    const { tx, calls } = fakeTx(stock('0', '0'));
    const res = await add(tx, 0);
    expect(res.movement).toBeNull();
    expect(calls.update).not.toHaveBeenCalled();
    expect(calls.movements).toEqual([]);
  });

  it('value > 0 without stock (0, a deleted row, no row) -> 400 BAD_REQUEST field quantity, nothing written', async () => {
    for (const row of [
      stock('0', '23.5'),
      { ...stock('5', '23.5'), deletedAt: new Date() },
      null,
    ]) {
      const { tx, calls } = fakeTx(row);
      const err = await add(tx, 10).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(HttpException);
      expect((err as HttpException).getResponse()).toMatchObject({
        statusCode: 400,
        code: 'BAD_REQUEST',
        field: 'quantity',
      });
      expect(calls.update).not.toHaveBeenCalled();
      expect(calls.movements).toEqual([]);
      expect(calls.createMany).not.toHaveBeenCalled(); // never creates a row
    }
  });

  it('a negative value or more than 2 decimals -> 400 BAD_REQUEST field value', async () => {
    for (const value of ['-1', '1.005']) {
      const { tx } = fakeTx(stock('10', '5'));
      const err = await add(tx, value).catch((e: unknown) => e);
      expect((err as HttpException).getResponse()).toMatchObject({
        code: 'BAD_REQUEST',
        field: 'value',
      });
    }
  });
});

describe('StockService.removeCost (decision 7)', () => {
  it.each([
    [
      'the cancel of LC-1, paste: 30 @ 25.9 - 27.00',
      '30',
      '25.9',
      '27',
      '27',
      '25',
    ],
    [
      'the cancel of LC-1, electric: 1 @ 466 - 28.50',
      '1',
      '466',
      '28.5',
      '28.5',
      '437.5',
    ],
    [
      'capped at m2(qty x avg): 2 @ 10 - 50.00 -> only 20.00',
      '2',
      '10',
      '50',
      '20',
      '0',
    ],
  ])('%s -> average %s', async (_name, qty, avg, asked, removed, newAvg) => {
    const { tx, calls, state } = fakeTx(stock(qty, avg));
    const res = await remove(tx, asked);
    expect(state.row!.quantity.toString()).toBe(qty);
    expect(state.row!.costPrice.toString()).toBe(newAvg);
    expect(calls.locks).toBe(1);
    expect(calls.movements.map(short)).toEqual([
      `LANDED_COST_CANCEL 0 0 -${removed} ${qty} ${newAvg} LC alloc1`,
    ]);
    // the caller reads the REAL value from the movement
    expect(String(res.movement!.totalCost)).toBe(`-${removed}`);
  });

  it('the average never goes below 0 (the half cent of m2): 3 @ 0.0017 - 0.01 -> 0', async () => {
    // 3 x 0.0017 = 0.0051 -> m2 0.01 > 0.0051: capped at 0.01, the average 0, not -0.0016
    const { tx, state } = fakeTx(stock('3', '0.0017'));
    const res = await remove(tx, '5');
    expect(String(res.movement!.totalCost)).toBe('-0.01');
    expect(state.row!.costPrice.toString()).toBe('0');
  });

  it('quantity 0, no row or value 0 -> nothing written, movement null', async () => {
    for (const [row, value] of [
      [stock('0', '25'), 10],
      [null, 10],
      [stock('5', '25'), 0],
    ] as const) {
      const { tx, calls } = fakeTx(row);
      const res = await remove(tx, value);
      expect(res.movement).toBeNull();
      expect(calls.update).not.toHaveBeenCalled();
      expect(calls.movements).toEqual([]);
    }
  });
});

describe('StockService.movementsAfter', () => {
  it('asks for the same product + warehouse AFTER the movement, in the item card order (movementDate, createdDate, id)', async () => {
    const { tx, calls } = fakeTx(null);
    const at = new Date('2026-12-07T08:00:00Z');
    const created = new Date('2026-12-07T08:00:01Z');
    await service.movementsAfter(tx, {
      id: 'm5',
      productId: 'p1',
      warehouseId: 'w1',
      movementDate: at,
      createdDate: created,
    });
    expect(calls.findMany).toHaveBeenCalledWith({
      where: {
        productId: 'p1',
        warehouseId: 'w1',
        OR: [
          { movementDate: { gt: at } },
          { movementDate: at, createdDate: { gt: created } },
          { movementDate: at, createdDate: created, id: { gt: 'm5' } },
        ],
      },
      select: { quantity: true, balanceAfter: true },
      orderBy: [{ movementDate: 'asc' }, { createdDate: 'asc' }, { id: 'asc' }],
    });
    // the balance row is locked first (Week 10 Task 3), nothing is written
    expect(calls.locks).toBe(1);
    expect(calls.createMany).not.toHaveBeenCalled();
    expect(calls.movements).toEqual([]);
  });
});
