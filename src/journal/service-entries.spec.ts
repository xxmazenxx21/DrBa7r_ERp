import { Prisma } from '../../generated/prisma/client.js';
import {
  buildMaintenanceEntry,
  buildScrapNoteEntry,
  MaintenanceEntryData,
  ScrapNoteEntryData,
} from './service-entries';
import { hasAmounts, RecordEntryInput } from './journal.service';

const D = (v: number | string) => new Prisma.Decimal(v);

/** [account, debit, credit, warehouseId] of every line, as plain strings. */
const short = (e: RecordEntryInput) =>
  e.lines.map((l) => [
    l.account,
    l.debit ? D(l.debit as string).toFixed(2) : null,
    l.credit ? D(l.credit as string).toFixed(2) : null,
    l.warehouseId ?? null,
  ]);

describe('buildScrapNoteEntry (SW)', () => {
  const note = (
    over: Partial<ScrapNoteEntryData> = {},
  ): ScrapNoteEntryData => ({
    id: 'sw1',
    code: 'SW-2026-000002',
    date: new Date('2026-12-07'),
    branchId: 'maadi',
    warehouse: { id: 'w1', name: 'مخزن المعادي', branchId: 'maadi' },
    movements: [{ totalCost: D('-21.36') }],
    userId: 'u1',
    ...over,
  });

  it('SCRAP_EXPENSE (5103) debit / INVENTORY (1104, its warehouse) credit = the value of the SCRAP movements', () => {
    expect(short(buildScrapNoteEntry(note()))).toEqual([
      ['SCRAP_EXPENSE', '21.36', null, null],
      ['INVENTORY', null, '21.36', 'w1'],
    ]);
  });

  it('several movements: their sum, to the cent (0.10 + 0.20 + 400 = 400.30)', () => {
    const movements = ['-0.10', '-0.20', '-400'].map((v) => ({
      totalCost: D(v),
    }));
    expect(short(buildScrapNoteEntry(note({ movements })))).toEqual([
      ['SCRAP_EXPENSE', '400.30', null, null],
      ['INVENTORY', null, '400.30', 'w1'],
    ]);
  });

  it('goods of cost 0 -> no amount at all -> recordDocument() writes no entry', () => {
    const e = buildScrapNoteEntry(note({ movements: [{ totalCost: D(0) }] }));
    expect(hasAmounts(e)).toBe(false);
  });

  it("the header: SW source, the scrap date, the note's branch, the Arabic description on every line", () => {
    const e = buildScrapNoteEntry(note());
    const text = 'إذن هالك SW-2026-000002 - مخزن المعادي';
    expect(e).toMatchObject({
      entryDate: new Date('2026-12-07'),
      description: text,
      sourceType: 'SW',
      sourceId: 'sw1',
      sourceCode: 'SW-2026-000002',
      branchId: 'maadi',
      userId: 'u1',
    });
    expect(e.lines.map((l) => l.description)).toEqual([text, text]);
  });

  it('a very long warehouse name: the line text is cut at 250 (its column)', () => {
    const name = 'م'.repeat(600);
    const e = buildScrapNoteEntry(
      note({ warehouse: { id: 'w1', name, branchId: 'maadi' } }),
    );
    expect(e.description).toHaveLength(500);
    for (const l of e.lines) expect(l.description).toHaveLength(250);
  });
});

describe('buildMaintenanceEntry (MO)', () => {
  const order = (
    over: Partial<MaintenanceEntryData> = {},
  ): MaintenanceEntryData => ({
    id: 'mo1',
    code: 'MO-2026-000001',
    date: new Date('2026-12-07'),
    branchId: 'maadi',
    customerName: 'سوبر ماركت النور',
    productName: 'فرشة كهربائية',
    movements: [{ warehouseId: 'w1', totalCost: D('-400') }],
    userId: 'u1',
    ...over,
  });

  it('W8-11: WARRANTY_EXPENSE (5104) debit 400 / INVENTORY (1104, its warehouse) credit 400', () => {
    expect(short(buildMaintenanceEntry(order()))).toEqual([
      ['WARRANTY_EXPENSE', '400.00', null, null],
      ['INVENTORY', null, '400.00', 'w1'],
    ]);
  });

  it('no customerId on any line (1103 only, Week 4): the customer is in the description', () => {
    const e = buildMaintenanceEntry(order());
    expect(e.lines.some((l) => l.customerId)).toBe(false);
    const text =
      'صيانة في الضمان MO-2026-000001 - سوبر ماركت النور - فرشة كهربائية';
    expect(e).toMatchObject({
      entryDate: new Date('2026-12-07'),
      description: text,
      sourceType: 'MO',
      sourceId: 'mo1',
      sourceCode: 'MO-2026-000001',
      branchId: 'maadi',
      userId: 'u1',
    });
    expect(e.lines.map((l) => l.description)).toEqual([text, text]);
  });

  it('parts from two warehouses: ONE debit, one credit per warehouse', () => {
    const movements = [
      { warehouseId: 'w1', totalCost: D('-400') },
      { warehouseId: 'w2', totalCost: D('-10.68') },
      { warehouseId: 'w1', totalCost: D('-0.02') },
    ];
    expect(short(buildMaintenanceEntry(order({ movements })))).toEqual([
      ['WARRANTY_EXPENSE', '410.70', null, null],
      ['INVENTORY', null, '400.02', 'w1'],
      ['INVENTORY', null, '10.68', 'w2'],
    ]);
  });

  it('no parts (or parts of cost 0) -> no amount at all -> no entry', () => {
    expect(hasAmounts(buildMaintenanceEntry(order({ movements: [] })))).toBe(
      false,
    );
    const free = [{ warehouseId: 'w1', totalCost: D(0) }];
    expect(hasAmounts(buildMaintenanceEntry(order({ movements: free })))).toBe(
      false,
    );
  });
});
