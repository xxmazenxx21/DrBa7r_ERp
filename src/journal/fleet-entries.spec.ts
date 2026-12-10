import { Prisma } from '../../generated/prisma/client.js';
import { VehicleExpenseType } from '../../generated/prisma/enums.js';
import {
  buildVehicleExpenseEntry,
  VehicleExpenseEntryData,
} from './fleet-entries';

/** The VX entry (Week 7 Task 2), no DB: the task's table. */
const expense = (
  over: Partial<VehicleExpenseEntryData> = {},
): VehicleExpenseEntryData => ({
  id: 'vx1',
  code: 'VX-2026-000001',
  date: new Date('2026-12-07'),
  branchId: 'maadi',
  vehicleId: 'van',
  plateNumber: 'ن ص ر 1234',
  type: VehicleExpenseType.FUEL,
  amount: new Prisma.Decimal(650),
  cashAccountId: 'acc-1101',
  supplierId: null,
  userId: 'admin',
  ...over,
});

describe('buildVehicleExpenseEntry', () => {
  it('paid: the expense account Dr (with the vehicle) / the cash account Cr', () => {
    const entry = buildVehicleExpenseEntry(expense());
    expect(entry).toMatchObject({
      description: 'مصروف عربية VX-2026-000001 - ن ص ر 1234 - بنزين',
      sourceType: 'VX',
      sourceId: 'vx1',
      sourceCode: 'VX-2026-000001',
      branchId: 'maadi',
      entryDate: new Date('2026-12-07'),
    });
    expect(entry.lines).toEqual([
      {
        account: 'FLEET_FUEL',
        debit: new Prisma.Decimal(650),
        vehicleId: 'van',
        description: entry.description,
      },
      {
        account: 'acc-1101',
        credit: new Prisma.Decimal(650),
        description: entry.description,
      },
    ]);
  });

  it('on credit: SUPPLIERS Cr with the supplier, and no vehicle on that line', () => {
    const [, credit] = buildVehicleExpenseEntry(
      expense({ cashAccountId: null, supplierId: 'workshop' }),
    ).lines;
    expect(credit).toMatchObject({
      account: 'SUPPLIERS',
      supplierId: 'workshop',
    });
    expect(credit.vehicleId).toBeUndefined();
  });

  it.each([
    ['FUEL', 'FLEET_FUEL'],
    ['MAINTENANCE', 'FLEET_MAINTENANCE'],
    ['LICENSE_INSURANCE', 'FLEET_LICENSES'],
    ['TOLLS', 'FLEET_OTHER'],
    ['FINES', 'FLEET_OTHER'],
    ['OTHER', 'FLEET_OTHER'],
  ] as const)('%s -> %s', (type, account) => {
    expect(buildVehicleExpenseEntry(expense({ type })).lines[0].account).toBe(
      account,
    );
  });
});
