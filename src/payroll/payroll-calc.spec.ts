import { Prisma } from '../../generated/prisma/client.js';
import type { AttendanceStatus } from '../../generated/prisma/enums.js';
import {
  calcLine,
  PayrollCalcInput,
  payrollTotals,
  sameLines,
} from './payroll-calc';

// The formula of Week 11 decision 4 (doc/week11/payroll.txt). "أحمد" and "كريم"
// = the worked example of the task list, November 2026.
const day = (d: string) => new Date(d);
const row = (
  date: string,
  status: AttendanceStatus,
  lateMinutes = 0,
  overtimeMinutes = 0,
) => ({ date: day(date), status, lateMinutes, overtimeMinutes });

const ahmed: PayrollCalcInput = {
  employee: {
    basicSalary: 3000,
    allowance: 300,
    insuranceDeduction: 250,
    hireDate: day('2024-03-01'),
  },
  month: day('2026-11-01'),
  settings: { divisor: 30, hours: 8, multiplier: 1.5 },
  attendance: [
    row('2026-11-03', 'PRESENT', 60),
    row('2026-11-04', 'PRESENT', 30),
    row('2026-11-10', 'ABSENT'),
    row('2026-11-11', 'ABSENT'),
    row('2026-11-20', 'PAID_LEAVE'),
    row('2026-11-25', 'PRESENT', 0, 240),
  ],
  adjustments: [{ type: 'BONUS', amount: 200 }],
  advances: [{ id: 'ea1', remaining: 1500, installmentAmount: 500 }],
};
const penalty = { type: 'PENALTY' as const, days: 1 };
/** 3,300 a month, nothing recorded. */
const plain: PayrollCalcInput = {
  ...ahmed,
  attendance: [],
  adjustments: [],
  advances: [],
};

/** The money of a line as "2 decimals" strings. */
const money = (input: PayrollCalcInput) => {
  const l = calcLine(input);
  return Object.fromEntries(
    (
      [
        'absenceDeduction',
        'lateDeduction',
        'overtimeAmount',
        'bonuses',
        'penalties',
        'earned',
        'advanceDeduction',
        'netSalary',
      ] as const
    ).map((k) => [k, l[k].toFixed(2)]),
  );
};

describe('calcLine', () => {
  it('أحمد before the penalty: 3,341.87 -> 2,591.87 (the first draft)', () => {
    expect(money(ahmed)).toEqual({
      absenceDeduction: '220.00',
      lateDeduction: '20.63', // 20.625 half-up
      overtimeAmount: '82.50',
      bonuses: '200.00',
      penalties: '0.00',
      earned: '3341.87',
      advanceDeduction: '500.00',
      netSalary: '2591.87',
    });
  });

  it('أحمد with a penalty of one day: 3,231.87 -> 2,481.87; the rates, the days, the minutes', () => {
    const input = { ...ahmed, adjustments: [...ahmed.adjustments, penalty] };
    expect(money(input)).toMatchObject({
      penalties: '110.00',
      earned: '3231.87',
      advanceDeduction: '500.00',
      netSalary: '2481.87',
    });
    const l = calcLine(input);
    expect([l.dayRate.toString(), l.hourRate.toString()]).toEqual([
      '110',
      '13.75',
    ]);
    expect(l).toMatchObject({
      absentDays: 2,
      unpaidLeaveDays: 0,
      notEmployedDays: 0,
      paidLeaveDays: 1,
      lateMinutes: 90,
      overtimeMinutes: 240,
    });
    expect(l.advanceDeductions).toEqual([
      { advanceId: 'ea1', amount: new Prisma.Decimal(500) },
    ]);
  });

  it('كريم, hired on 11-16: 15 days x 80 off -> 1,200.00', () => {
    const input: PayrollCalcInput = {
      ...plain,
      employee: {
        basicSalary: 2400,
        allowance: 0,
        insuranceDeduction: 0,
        hireDate: day('2026-11-16'),
      },
    };
    expect(calcLine(input).notEmployedDays).toBe(15);
    expect(money(input)).toMatchObject({
      absenceDeduction: '1200.00',
      earned: '1200.00',
      netSalary: '1200.00',
    });
    // hired on the 1st, before the month, or no hire date: nothing off
    for (const hireDate of [day('2026-11-01'), day('2026-10-31'), null]) {
      const l = calcLine({
        ...input,
        employee: { ...input.employee, hireDate },
      });
      expect([l.notEmployedDays, l.earned.toNumber()]).toEqual([0, 2400]);
    }
  });

  it('a record before the hire date (moved later) is ignored: the day is not deducted twice', () => {
    const l = calcLine({
      ...ahmed,
      employee: { ...ahmed.employee, hireDate: day('2026-11-11') },
    });
    // 10 days not employed + the absence of 11-11; the late days 03 and 04 are gone
    expect([l.notEmployedDays, l.absentDays, l.lateMinutes]).toEqual([
      10, 1, 0,
    ]);
    expect(l.absenceDeduction.toNumber()).toBe(1210);
  });

  it('a paid leave is not deducted, an unpaid one is', () => {
    const paid = calcLine({
      ...plain,
      attendance: [row('2026-11-20', 'PAID_LEAVE')],
    });
    expect([paid.paidLeaveDays, paid.earned.toNumber()]).toEqual([1, 3300]);
    const unpaid = calcLine({
      ...plain,
      attendance: [row('2026-11-20', 'UNPAID_LEAVE')],
    });
    expect([unpaid.unpaidLeaveDays, unpaid.earned.toNumber()]).toEqual([
      1, 3190,
    ]);
  });

  it('31 days of absence: at most 30 deducted, earned 0 (not below)', () => {
    const l = calcLine({
      ...plain,
      month: day('2026-10-01'),
      attendance: Array.from({ length: 31 }, (_, i) =>
        row(`2026-10-${String(i + 1).padStart(2, '0')}`, 'ABSENT'),
      ),
    });
    expect([l.absentDays, l.absenceDeduction.toNumber()]).toEqual([31, 3300]);
    expect(l.earned.toNumber()).toBe(0);
  });

  it('an advance bigger than what is left: capped, net 0', () => {
    const l = calcLine({
      ...plain,
      advances: [{ id: 'big', remaining: 9000, installmentAmount: 5000 }],
    });
    expect([l.advanceDeduction.toNumber(), l.netSalary.toNumber()]).toEqual([
      3050, 0,
    ]);
  });

  it('2 advances, the oldest first; the last installment = what remains of it', () => {
    const take = (advances: PayrollCalcInput['advances']) =>
      calcLine({ ...plain, advances }).advanceDeductions.map((a) => [
        a.advanceId,
        a.amount.toNumber(),
      ]);
    expect(
      take([
        { id: 'old', remaining: 120.5, installmentAmount: 500 },
        { id: 'new', remaining: 1000, installmentAmount: 400 },
      ]),
    ).toEqual([
      ['old', 120.5],
      ['new', 400],
    ]);
    // 3,050 left: the old one takes 3,000, the new one 50, a third one nothing
    expect(
      take([
        { id: 'old', remaining: 3000, installmentAmount: 3000 },
        { id: 'new', remaining: 1000, installmentAmount: 400 },
        { id: 'third', remaining: 1000, installmentAmount: 400 },
      ]),
    ).toEqual([
      ['old', 3000],
      ['new', 50],
    ]);
  });

  it('a big penalty: net < 0, and no advance is taken from it', () => {
    const l = calcLine({
      ...ahmed,
      attendance: [],
      adjustments: [{ type: 'PENALTY', amount: 4000 }],
    });
    expect([l.earned.toNumber(), l.netSalary.toNumber()]).toEqual([-700, -950]);
    expect(l.advanceDeductions).toEqual([]);
  });

  it('the exact rate, not a rounded one: 3,000.01 / 30 x 15 = 1,500.005 -> 1,500.01', () => {
    const l = calcLine({
      ...plain,
      employee: {
        basicSalary: '3000.01',
        allowance: 0,
        insuranceDeduction: 0,
        hireDate: day('2026-11-16'),
      },
    });
    expect(l.absenceDeduction.toFixed(2)).toBe('1500.01');
    expect(l.dayRate.toFixed(6)).toBe('100.000333');
  });

  it('5,000 random lines: earned = insurance + advances + net, every amount has 2 decimals, every installment is within its limits', () => {
    // a small seeded generator: the same lines on every run
    let seed = 20261101;
    const rnd = (max: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return Math.floor((seed / 2147483648) * (max + 1));
    };
    const cents = (max: number) => new Prisma.Decimal(rnd(max * 100)).div(100);
    const statuses = [
      'PRESENT',
      'ABSENT',
      'PAID_LEAVE',
      'UNPAID_LEAVE',
    ] as const;
    for (let n = 0; n < 5000; n++) {
      const input: PayrollCalcInput = {
        employee: {
          basicSalary: cents(20000),
          allowance: cents(2000),
          insuranceDeduction: cents(500),
          hireDate: rnd(3) ? null : new Date(Date.UTC(2026, 10, 1 + rnd(29))),
        },
        month: day('2026-11-01'),
        settings: {
          divisor: 1 + rnd(30),
          hours: cents(23).plus(1),
          multiplier: cents(4).plus(1),
        },
        attendance: Array.from({ length: rnd(12) }, (_, i) => {
          const status = statuses[rnd(3)];
          const on = status === 'PRESENT';
          return row(
            `2026-11-${String(i + 1).padStart(2, '0')}`,
            status,
            on ? rnd(600) : 0,
            on ? rnd(600) : 0,
          );
        }),
        adjustments: Array.from({ length: rnd(3) }, () => ({
          type: rnd(1) ? ('BONUS' as const) : ('PENALTY' as const),
          ...(rnd(1) ? { amount: cents(3000) } : { days: cents(5) }),
        })),
        advances: Array.from({ length: rnd(3) }, (_, i) => ({
          id: `ea${i}`,
          remaining: cents(5000),
          installmentAmount: cents(2000),
        })),
      };
      const l = calcLine(input);
      const total = l.insuranceDeduction
        .plus(l.advanceDeduction)
        .plus(l.netSalary);
      const byId = new Map(input.advances.map((a) => [a.id, a]));
      const ok =
        l.earned.eq(total) &&
        [l.earned, l.netSalary, l.absenceDeduction, l.bonuses].every(
          (v) => v.decimalPlaces() <= 2,
        ) &&
        l.absenceDeduction.lte(l.basicSalary.plus(l.allowance)) &&
        l.advanceDeductions.every(
          (a) =>
            a.amount.gt(0) &&
            a.amount.lte(byId.get(a.advanceId)!.remaining) &&
            a.amount.lte(byId.get(a.advanceId)!.installmentAmount),
        ) &&
        (l.advanceDeduction.isZero() || l.netSalary.gte(0));
      if (!ok) throw new Error(`line ${n}: ${JSON.stringify({ input, l })}`);
    }
  });
});

describe('payrollTotals', () => {
  it('the sums of the lines (المعادي 2026-11: 4,431.87 / 250 / 500 / 3,681.87)', () => {
    const lines = [
      calcLine({ ...ahmed, adjustments: [...ahmed.adjustments, penalty] }),
      calcLine({
        ...plain,
        employee: {
          basicSalary: 2400,
          allowance: 0,
          insuranceDeduction: 0,
          hireDate: day('2026-11-16'),
        },
      }),
    ];
    const t = payrollTotals(lines);
    expect([
      t.employeesCount,
      t.earnedTotal.toFixed(2),
      t.insuranceTotal.toFixed(2),
      t.advanceTotal.toFixed(2),
      t.netTotal.toFixed(2),
    ]).toEqual([2, '4431.87', '250.00', '500.00', '3681.87']);
    expect(payrollTotals([]).netTotal.toNumber()).toBe(0);
  });
});

describe('sameLines (posting computes again, decision 8)', () => {
  const computed = [
    { employeeId: 'ahmed', calc: calcLine(ahmed) },
    { employeeId: 'kareem', calc: calcLine(plain) },
  ];
  /** As the database gives them back: "220" for 220.00, in any order. */
  const saved = () =>
    computed
      .map(({ employeeId, calc }) => ({
        employeeId,
        ...calc,
        advanceDeductions: calc.advanceDeductions.map((a) => ({ ...a })),
      }))
      .reverse();

  it('nothing changed -> true, whatever the order', () => {
    expect(sameLines(saved(), computed)).toBe(true);
  });

  it('one employee more, less, or another one -> false', () => {
    expect(sameLines(saved().slice(1), computed)).toBe(false);
    expect(sameLines(saved(), computed.slice(1))).toBe(false);
    const other = saved();
    other[0].employeeId = 'mona';
    expect(sameLines(other, computed)).toBe(false);
  });

  it('ANY number of a line -> false, also one that moves no money (a paid leave)', () => {
    const keys = Object.keys(computed[0].calc).filter(
      (k) => k !== 'advanceDeductions',
    );
    expect(keys).toHaveLength(19); // every computed column of PayrollLine
    for (const key of keys) {
      const lines = saved();
      Object.assign(lines[1], { [key]: 0.01 });
      expect([key, sameLines(lines, computed)]).toEqual([key, false]);
    }
  });

  it('the same sum taken from another advance, or split -> false', () => {
    const lines = saved();
    lines[1].advanceDeductions[0].advanceId = 'ea2';
    expect(sameLines(lines, computed)).toBe(false);
    const split = saved();
    split[1].advanceDeductions.push({
      advanceId: 'ea2',
      amount: new Prisma.Decimal(0),
    });
    expect(sameLines(split, computed)).toBe(false);
  });
});
