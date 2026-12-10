import { Prisma } from '../../generated/prisma/client.js';
import { VehicleExpenseType } from '../../generated/prisma/enums.js';
import {
  buildVehicleDayEntry,
  buildVehicleExpenseEntry,
  VehicleDayEntryData,
  VehicleExpenseEntryData,
} from './fleet-entries';
import { hasAmounts } from './journal.service';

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

/** The VD settlement (Week 7 Task 3), no DB: the 8 rows of the task's table. */
const day = (
  expected: number,
  handed: number,
  goodsShortage = 0,
): VehicleDayEntryData => ({
  id: 'vd1',
  code: 'VD-2026-000001',
  date: new Date('2026-12-07'),
  branchId: 'maadi',
  plateNumber: 'ن ص ر 1234',
  custodyAccountId: 'custody',
  cashAccountId: 'cash',
  driverId: 'saeed',
  driverName: 'سعيد محمود',
  expectedAmount: new Prisma.Decimal(expected),
  handedAmount: new Prisma.Decimal(handed),
  // as VehicleDaysService.post() stores it
  cashShortage: new Prisma.Decimal(expected < 0 ? 0 : expected - handed),
  goodsShortageAmount: new Prisma.Decimal(goodsShortage),
  userId: 'admin',
});

/** "account Dr|Cr amount [employee]" of every line. */
const shortLines = (data: VehicleDayEntryData) =>
  buildVehicleDayEntry(data).lines.map((l) =>
    [
      l.account,
      l.debit ? `Dr ${String(l.debit)}` : `Cr ${String(l.credit)}`,
      ...(l.employeeId ? [l.employeeId] : []),
    ].join(' '),
  );

const total = (data: VehicleDayEntryData, side: 'debit' | 'credit') =>
  buildVehicleDayEntry(data)
    .lines.reduce((s, l) => s.plus(l[side] ?? 0), new Prisma.Decimal(0))
    .toFixed(2);

describe('buildVehicleDayEntry', () => {
  it('a shortage + a goods shortage (the story: 910, handed 900, goods 10.68)', () => {
    const data = day(910, 900, 10.68);
    expect(buildVehicleDayEntry(data)).toMatchObject({
      description: 'يومية عربية VD-2026-000001 - ن ص ر 1234 - سعيد محمود',
      sourceType: 'VD',
      sourceId: 'vd1',
      branchId: 'maadi',
      entryDate: new Date('2026-12-07'),
    });
    expect(shortLines(data)).toEqual([
      'cash Dr 900',
      'custody Cr 910',
      'EMPLOYEE_RECEIVABLES Dr 10 saeed',
      'EMPLOYEE_RECEIVABLES Dr 10.68 saeed',
      'INVENTORY_VARIANCE Cr 10.68',
    ]);
  });

  it('he handed in everything: cash / custody only', () => {
    expect(shortLines(day(910, 910))).toEqual([
      'cash Dr 910',
      'custody Cr 910',
    ]);
  });

  it('he handed in nothing: the whole custody is on him', () => {
    expect(shortLines(day(910, 0))).toEqual([
      'custody Cr 910',
      'EMPLOYEE_RECEIVABLES Dr 910 saeed',
    ]);
  });

  it('an excess -> CUSTODY_VARIANCE Cr, nothing on the driver', () => {
    expect(shortLines(day(910, 925))).toEqual([
      'cash Dr 925',
      'custody Cr 910',
      'CUSTODY_VARIANCE Cr 15',
    ]);
    expect(shortLines(day(0, 15))).toEqual([
      'cash Dr 15',
      'CUSTODY_VARIANCE Cr 15',
    ]);
  });

  it('a negative custody: the cash box pays the driver back', () => {
    expect(shortLines(day(-50, 0))).toEqual(['custody Dr 50', 'cash Cr 50']);
  });

  it('every amount 0 -> nothing to record', () => {
    expect(hasAmounts(buildVehicleDayEntry(day(0, 0)))).toBe(false);
  });

  it.each([
    [910, 900, 10.68],
    [910, 910, 0],
    [910, 925, 5],
    [0, 0, 7.25],
    [-50, 0, 3],
  ])('balanced: expected %p, handed %p, goods %p', (e, h, g) => {
    expect(total(day(e, h, g), 'debit')).toBe(total(day(e, h, g), 'credit'));
  });
});
