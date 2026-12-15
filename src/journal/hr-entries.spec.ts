import { Prisma } from '../../generated/prisma/client.js';
import {
  buildEmployeeAdvanceEntry,
  EmployeeAdvanceEntryData,
} from './hr-entries';

const advance = (
  over: Partial<EmployeeAdvanceEntryData> = {},
): EmployeeAdvanceEntryData => ({
  id: 'ea1',
  code: 'EA-2026-000001',
  date: new Date('2026-11-05'),
  branchId: 'maadi',
  employeeId: 'ahmed',
  employeeName: 'أحمد سمير',
  cashAccountId: 'acc-1101',
  amount: new Prisma.Decimal('1500.50'),
  userId: 'u1',
  ...over,
});

describe('buildEmployeeAdvanceEntry (EA)', () => {
  it('1107 debit with the employee / the cash account credit with no party', () => {
    const { lines } = buildEmployeeAdvanceEntry(advance());
    expect(
      lines.map((l) => [
        l.account,
        l.debit?.toString() ?? null,
        l.credit?.toString() ?? null,
        l.employeeId ?? null,
      ]),
    ).toEqual([
      ['EMPLOYEE_RECEIVABLES', '1500.5', null, 'ahmed'],
      ['acc-1101', null, '1500.5', null],
    ]);
  });

  it('the header: EA source, the advance date and branch, the description on every line', () => {
    const e = buildEmployeeAdvanceEntry(advance());
    const text = 'سلفة EA-2026-000001 - أحمد سمير';
    expect(e).toMatchObject({
      entryDate: new Date('2026-11-05'),
      description: text,
      sourceType: 'EA',
      sourceId: 'ea1',
      sourceCode: 'EA-2026-000001',
      branchId: 'maadi',
      userId: 'u1',
    });
    expect(e.lines.map((l) => l.description)).toEqual([text, text]);
  });

  it('a very long name: the texts fit their columns (500 / 250)', () => {
    const e = buildEmployeeAdvanceEntry(
      advance({ employeeName: 'ا'.repeat(600) }),
    );
    expect(e.description).toHaveLength(500);
    for (const l of e.lines) expect(l.description).toHaveLength(250);
  });
});
