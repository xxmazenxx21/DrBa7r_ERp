import { BadRequestException } from '@nestjs/common';
import type { AuthUser } from '../guards/auth.guard';
import { assertNotDamaged, damagedWarehouseId } from './damaged-warehouse';

const user = { sub: 'u1', username: 'admin' } as unknown as AuthUser;
const where = { branchId: 'b1', isDamaged: true, deletedAt: null };

/** A fake tx: the warehouses each read finds, and the row the insert returns. */
function fakeTx(found: ({ id: string } | null)[], inserted: object[]) {
  const findFirst = jest.fn();
  for (const row of found) findFirst.mockResolvedValueOnce(row);
  const findFirstOrThrow = jest.fn().mockResolvedValue({ id: 'w-other' });
  const createManyAndReturn = jest.fn().mockResolvedValue(inserted);
  const tx = {
    inventory: { findFirst, findFirstOrThrow, createManyAndReturn },
    branch: {
      findUniqueOrThrow: jest.fn().mockResolvedValue({ name: 'فرع المعادي' }),
    },
  };
  return { tx: tx as never, findFirst, findFirstOrThrow, createManyAndReturn };
}

describe('damagedWarehouseId', () => {
  it("the branch already has one: its id, nothing is written (the branch's active damaged warehouse only)", async () => {
    const f = fakeTx([{ id: 'w1' }], []);
    const log = jest.fn();
    expect(await damagedWarehouseId(f.tx, 'b1', user, { log })).toBe('w1');
    expect(f.findFirst).toHaveBeenCalledWith({ where, select: { id: true } });
    expect(f.createManyAndReturn).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
  });

  it('none yet: makes "تالف - <branch name>" and ONE audit CREATE line, in the same tx', async () => {
    const name = 'تالف - فرع المعادي';
    const f = fakeTx([null], [{ id: 'w2', name, branchId: 'b1' }]);
    const log = jest.fn();
    expect(await damagedWarehouseId(f.tx, 'b1', user, { log })).toBe('w2');
    expect(f.createManyAndReturn).toHaveBeenCalledWith({
      data: [{ branchId: 'b1', isDamaged: true, name, address: 'مخزن التالف' }],
      skipDuplicates: true,
    });
    expect(log.mock.calls).toEqual([
      [
        f.tx,
        {
          user,
          action: 'CREATE',
          entityType: 'Inventory',
          entityId: 'w2',
          entityCode: name,
          branchId: 'b1',
        },
      ],
    ]);
  });

  it('another request made it at the same moment (nothing inserted): reads its row again, no audit line', async () => {
    const f = fakeTx([null], []);
    const log = jest.fn();
    expect(await damagedWarehouseId(f.tx, 'b1', user, { log })).toBe('w-other');
    expect(f.findFirstOrThrow).toHaveBeenCalledWith({
      where,
      select: { id: true },
    });
    expect(log).not.toHaveBeenCalled();
  });
});

describe('assertNotDamaged', () => {
  const db = (count: number) => ({
    inventory: { count: jest.fn().mockResolvedValue(count) },
  });
  const refused = async (work: Promise<void>) => {
    const e = await work.catch((error: unknown) => error);
    expect(e).toBeInstanceOf(BadRequestException);
    return (e as BadRequestException).getResponse();
  };

  it('a normal (or a missing) warehouse passes', async () => {
    await expect(assertNotDamaged(db(0), 'w1')).resolves.toBeUndefined();
  });

  it('a damaged one -> 400 BAD_REQUEST, field warehouseId by default, or the field given', async () => {
    const body = {
      statusCode: 400,
      code: 'BAD_REQUEST',
      field: 'warehouseId',
      message: "This is the damaged-goods warehouse: it can't be used here",
    };
    expect(await refused(assertNotDamaged(db(1), 'w1'))).toMatchObject(body);
    expect(
      await refused(assertNotDamaged(db(1), 'w1', 'lines.0.warehouseId')),
    ).toMatchObject({ ...body, field: 'lines.0.warehouseId' });
  });
});
