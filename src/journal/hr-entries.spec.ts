import { Prisma } from '../../generated/prisma/client.js';
import {
  buildEmployeeAdvanceEntry,
  buildPayrollEntry,
  EmployeeAdvanceEntryData,
  PayrollEntryData,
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

describe('buildPayrollEntry (PY)', () => {
  const line = (employeeId: string, ...v: number[]) => ({
    employeeId,
    earned: new Prisma.Decimal(v[0]),
    insuranceDeduction: new Prisma.Decimal(v[1]),
    advanceDeduction: new Prisma.Decimal(v[2]),
    netSalary: new Prisma.Decimal(v[3]),
  });
  const payroll = (
    lines = [
      line('ahmed', 3231.87, 250, 500, 2481.87),
      line('kareem', 1200, 0, 0, 1200),
    ],
  ): PayrollEntryData => ({
    id: 'py1',
    code: 'PY-2026-000001',
    date: new Date('2026-12-07'),
    month: '2026-11',
    branchId: 'maadi',
    branchName: 'فرع المعادي',
    cashAccountId: 'bank',
    lines,
    userId: 'u1',
  });
  const rows = (p: PayrollEntryData) =>
    buildPayrollEntry(p).lines.map((l) => [
      l.account,
      l.debit?.toString() ?? null,
      l.credit?.toString() ?? null,
      l.employeeId ?? null,
    ]);

  it('PY-1 of the story: 5208 / 2103 / 1107 per employee with an installment / the bank', () => {
    expect(rows(payroll())).toEqual([
      ['SALARIES', '4431.87', null, null],
      ['SOCIAL_INSURANCE_PAYABLE', null, '250', null],
      ['EMPLOYEE_RECEIVABLES', null, '500', 'ahmed'],
      ['bank', null, '3681.87', null],
    ]);
  });

  it('two employees with installments: one 1107 line each; debit = credit', () => {
    const p = payroll([
      line('a', 1000.1, 10.05, 100.02, 890.03),
      line('b', 500, 0, 500, 0),
    ]);
    const got = rows(p);
    expect(got.filter((r) => r[0] === 'EMPLOYEE_RECEIVABLES')).toEqual([
      ['EMPLOYEE_RECEIVABLES', null, '100.02', 'a'],
      ['EMPLOYEE_RECEIVABLES', null, '500', 'b'],
    ]);
    const total = (i: 1 | 2) =>
      got.reduce((s, r) => s.plus(r[i] ?? 0), new Prisma.Decimal(0)).toString();
    expect([total(1), total(2)]).toEqual(['1500.1', '1500.1']);
  });

  it('the header: PY source, the pay date, the branch, the description on every line', () => {
    const e = buildPayrollEntry(payroll());
    const text = 'مسير رواتب PY-2026-000001 - فرع المعادي - 2026-11';
    expect(e).toMatchObject({
      entryDate: new Date('2026-12-07'),
      description: text,
      sourceType: 'PY',
      sourceId: 'py1',
      sourceCode: 'PY-2026-000001',
      branchId: 'maadi',
      userId: 'u1',
    });
    expect(new Set(e.lines.map((l) => l.description))).toEqual(new Set([text]));
  });
});
