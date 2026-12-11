import { Prisma } from '../../generated/prisma/client.js';
import { buildScrapNoteEntry, ScrapNoteEntryData } from './service-entries';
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
