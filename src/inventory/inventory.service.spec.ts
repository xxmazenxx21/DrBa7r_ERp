import { HttpException } from '@nestjs/common';
import type { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../guards/auth.guard';
import type { PrismaService } from '../prisma/prisma.service';
import { InventoryService } from './inventory.service';

// DELETE /inventory/:id (Week 8 fix): refused while the warehouse has stock.
const user = { sub: 'u1', username: 'admin' } as unknown as AuthUser;

function setup(opts: { vehicle?: object; stocked?: object } = {}) {
  const update = jest.fn().mockResolvedValue({});
  const stockFind = jest.fn().mockResolvedValue(opts.stocked ?? null);
  const tx = {
    vehicle: { findFirst: jest.fn().mockResolvedValue(opts.vehicle ?? null) },
    productInventory: { findFirst: stockFind },
    inventory: { update },
  };
  const prisma = {
    inventory: {
      findFirst: jest.fn().mockResolvedValue({
        id: 'w1',
        name: 'تالف - المعادي',
        branchId: 'b1',
      }),
    },
    $transaction: (fn: (t: typeof tx) => Promise<unknown>) => fn(tx),
  };
  const log = jest.fn();
  const service = new InventoryService(
    prisma as unknown as PrismaService,
    { log } as unknown as AuditService,
  );
  return { service, update, stockFind, log };
}

async function errorOf(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    const error = e as HttpException;
    return [error.getStatus(), error.getResponse()] as const;
  }
  throw new Error('expected an error');
}

describe('InventoryService.remove', () => {
  it('a warehouse with stock (an active row with quantity != 0) -> 400 BAD_REQUEST field id, nothing written', async () => {
    const f = setup({ stocked: { id: 'pi1' } });
    expect(await errorOf(f.service.remove('w1', user))).toEqual([
      400,
      {
        statusCode: 400,
        message:
          'The warehouse still has stock: transfer it or count it to 0 first',
        error: 'Bad Request',
        code: 'BAD_REQUEST',
        field: 'id',
      },
    ]);
    expect(f.stockFind).toHaveBeenCalledWith({
      where: { inventoryId: 'w1', deletedAt: null, quantity: { not: 0 } },
      select: { id: true },
    });
    expect(f.update).not.toHaveBeenCalled();
    expect(f.log).not.toHaveBeenCalled();
  });

  it("a vehicle's warehouse: the vehicle message first (the old check)", async () => {
    const f = setup({
      vehicle: { code: 'VEH-0001', plateNumber: 'ن ص ر 1234' },
      stocked: { id: 'pi1' },
    });
    const [status, body] = await errorOf(f.service.remove('w1', user));
    expect([status, (body as { message: string }).message]).toEqual([
      400,
      'This warehouse belongs to vehicle VEH-0001 (ن ص ر 1234)',
    ]);
    expect(f.stockFind).not.toHaveBeenCalled();
  });

  it('no stock: soft-deleted with ONE audit line', async () => {
    const f = setup();
    expect(await f.service.remove('w1', user)).toEqual({
      message: 'Inventory deleted successfully',
      data: null,
    });
    expect(f.update).toHaveBeenCalledTimes(1);
    expect(f.log).toHaveBeenCalledTimes(1);
  });
});
