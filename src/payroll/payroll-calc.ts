import { Prisma } from '../../generated/prisma/client.js';
import {
  AdjustmentType,
  AttendanceStatus,
} from '../../generated/prisma/enums.js';
import type { DecimalInput } from '../utils/document/document-totals';
import { nextMonth } from '../utils/document/month';
import { m2 } from '../journal/document-entries';

/**
 * حساب سطر المرتب (Week 11 decision 4): THE ONE place that computes a payroll
 * line. PURE, no database: PayrollService reads the data of the month and calls
 * it when a payroll is created, recalculated and (again) before it is posted.
 * doc/week11/payroll.txt has the formula with the worked example.
 */

type Decimal = Prisma.Decimal;
const D = (v: DecimalInput) => new Prisma.Decimal(v);
const ZERO = D(0);
const DAY_MS = 24 * 60 * 60 * 1000;

export interface PayrollCalcInput {
  employee: {
    basicSalary: DecimalInput;
    allowance: DecimalInput;
    insuranceDeduction: DecimalInput;
    hireDate: Date | null; // the calendar day (UTC midnight), null = always here
  };
  month: Date; // the 1st
  settings: {
    divisor: number; // payrollDayDivisor
    hours: DecimalInput; // workHoursPerDay
    multiplier: DecimalInput; // overtimeMultiplier
  };
  attendance: {
    date: Date;
    status: AttendanceStatus;
    lateMinutes: number;
    overtimeMinutes: number;
  }[];
  adjustments: {
    type: AdjustmentType;
    amount?: DecimalInput | null; // exactly one of
    days?: DecimalInput | null; // these two
  }[];
  // the open advances, the OLDEST FIRST
  advances: {
    id: string;
    remaining: DecimalInput;
    installmentAmount: DecimalInput;
  }[];
}

/** The computed columns of PayrollLine + the installment of each advance. */
export interface PayrollCalcLine {
  basicSalary: Decimal;
  allowance: Decimal;
  insuranceDeduction: Decimal;
  dayRate: Decimal; // 6 decimals (shown only: the amounts use the exact rate)
  hourRate: Decimal; // 6 decimals
  absentDays: number;
  unpaidLeaveDays: number;
  notEmployedDays: number;
  paidLeaveDays: number;
  lateMinutes: number;
  overtimeMinutes: number;
  bonuses: Decimal;
  penalties: Decimal;
  absenceDeduction: Decimal;
  lateDeduction: Decimal;
  overtimeAmount: Decimal;
  earned: Decimal;
  advanceDeduction: Decimal;
  netSalary: Decimal; // may be < 0 (posting refuses it)
  advanceDeductions: { advanceId: string; amount: Decimal }[]; // > 0 only
}

/** The days of the month before the hire date (0 when hired earlier or unknown). */
function daysBeforeHire(month: Date, hireDate: Date | null): number {
  if (!hireDate || hireDate <= month) return 0;
  const end = Math.min(hireDate.getTime(), nextMonth(month).getTime());
  return Math.round((end - month.getTime()) / DAY_MS);
}

const sum = (values: Decimal[]) => values.reduce((a, v) => a.plus(v), ZERO);
const min = (...values: Decimal[]) =>
  values.reduce((a, v) => (v.lt(a) ? v : a));

/**
 * One employee's month:
 *   dayRate   = (basic + allowance) / divisor, hourRate = dayRate / hours
 *   absence   = m2(days x dayRate), days = absent + unpaid leave + the days
 *               before his hire, at most `divisor`
 *   late      = m2(late minutes / 60 x hourRate)
 *   overtime  = m2(overtime minutes / 60 x hourRate x multiplier)
 *   bonuses / penalties = the sum of m2(amount) or m2(days x dayRate) each
 *   earned    = basic + allowance + overtime + bonuses - absence - late - penalties
 *   advances  = per advance, the oldest first: the smallest of its installment,
 *               its remaining and what is left of (earned - insurance)
 *   net       = earned - insurance - advances
 * The rates are never rounded inside an amount: each amount multiplies first
 * and divides ONCE at the end (3000.01 / 30 x 15 = 1500.005 exactly -> 1500.01).
 * A record of a day before his hire (the hire date was moved later) is ignored:
 * that day is already deducted as a not-employed day.
 */
export function calcLine(input: PayrollCalcInput): PayrollCalcLine {
  const { employee, month, settings } = input;
  const basicSalary = D(employee.basicSalary);
  const allowance = D(employee.allowance);
  const insuranceDeduction = D(employee.insuranceDeduction);
  const monthly = basicSalary.plus(allowance);
  const hoursInMonth = D(settings.hours).times(settings.divisor);
  const ofDays = (days: DecimalInput) =>
    m2(monthly.times(days).div(settings.divisor));
  const ofMinutes = (minutes: number, times: DecimalInput) =>
    m2(monthly.times(minutes).times(times).div(hoursInMonth.times(60)));

  const { hireDate } = employee;
  const rows = input.attendance.filter((a) => !hireDate || a.date >= hireDate);
  const count = (status: AttendanceStatus) =>
    rows.filter((a) => a.status === status).length;
  const absentDays = count(AttendanceStatus.ABSENT);
  const unpaidLeaveDays = count(AttendanceStatus.UNPAID_LEAVE);
  const notEmployedDays = daysBeforeHire(month, hireDate);
  const lateMinutes = rows.reduce((n, a) => n + a.lateMinutes, 0);
  const overtimeMinutes = rows.reduce((n, a) => n + a.overtimeMinutes, 0);

  const absenceDeduction = ofDays(
    Math.min(absentDays + unpaidLeaveDays + notEmployedDays, settings.divisor),
  );
  const lateDeduction = ofMinutes(lateMinutes, 1);
  const overtimeAmount = ofMinutes(overtimeMinutes, settings.multiplier);
  const adjusted = (type: AdjustmentType) =>
    sum(
      input.adjustments
        .filter((a) => a.type === type)
        .map((a) => (a.days != null ? ofDays(a.days) : m2(D(a.amount ?? 0)))),
    );
  const bonuses = adjusted(AdjustmentType.BONUS);
  const penalties = adjusted(AdjustmentType.PENALTY);

  const earned = monthly
    .plus(overtimeAmount)
    .plus(bonuses)
    .minus(absenceDeduction)
    .minus(lateDeduction)
    .minus(penalties);

  let left = earned.minus(insuranceDeduction);
  const advanceDeductions: PayrollCalcLine['advanceDeductions'] = [];
  for (const a of input.advances) {
    const amount = min(D(a.installmentAmount), D(a.remaining), left);
    if (amount.lte(0)) continue;
    left = left.minus(amount);
    advanceDeductions.push({ advanceId: a.id, amount });
  }

  return {
    basicSalary,
    allowance,
    insuranceDeduction,
    dayRate: monthly.div(settings.divisor).toDecimalPlaces(6),
    hourRate: monthly.div(hoursInMonth).toDecimalPlaces(6),
    absentDays,
    unpaidLeaveDays,
    notEmployedDays,
    paidLeaveDays: count(AttendanceStatus.PAID_LEAVE),
    lateMinutes,
    overtimeMinutes,
    bonuses,
    penalties,
    absenceDeduction,
    lateDeduction,
    overtimeAmount,
    earned,
    advanceDeduction: sum(advanceDeductions.map((a) => a.amount)),
    netSalary: left,
    advanceDeductions,
  };
}

/** The header's totals = the sums of the lines. */
export function payrollTotals(
  lines: Pick<
    PayrollCalcLine,
    'earned' | 'insuranceDeduction' | 'advanceDeduction' | 'netSalary'
  >[],
) {
  return {
    employeesCount: lines.length,
    earnedTotal: sum(lines.map((l) => l.earned)),
    insuranceTotal: sum(lines.map((l) => l.insuranceDeduction)),
    advanceTotal: sum(lines.map((l) => l.advanceDeduction)),
    netTotal: sum(lines.map((l) => l.netSalary)),
  };
}

/** A saved PayrollLine, as sameLines() reads it. */
export type SavedLine = { employeeId: string } & {
  [K in keyof Omit<PayrollCalcLine, 'advanceDeductions'>]: DecimalInput;
} & { advanceDeductions: { advanceId: string; amount: DecimalInput }[] };

/**
 * Are the saved lines still what the calculation gives now (decision 8)? The
 * same employees, EVERY number of each line, and the same installment of the
 * same advances. The order of the lines doesn't matter.
 */
export function sameLines(
  saved: SavedLine[],
  computed: { employeeId: string; calc: PayrollCalcLine }[],
): boolean {
  if (saved.length !== computed.length) return false;
  const savedOf = new Map(saved.map((l) => [l.employeeId, l]));
  return computed.every(({ employeeId, calc }) => {
    const line = savedOf.get(employeeId);
    if (!line) return false;
    const { advanceDeductions, ...numbers } = calc;
    const taken = new Map(
      line.advanceDeductions.map((a) => [a.advanceId, a.amount]),
    );
    return (
      (Object.keys(numbers) as (keyof typeof numbers)[]).every((key) =>
        D(line[key]).eq(numbers[key]),
      ) &&
      taken.size === advanceDeductions.length &&
      advanceDeductions.every((a) => a.amount.eq(taken.get(a.advanceId) ?? -1))
    );
  });
}
