import { Prisma } from '../../generated/prisma/client.js';
import { m2 } from '../journal/document-entries';

/**
 * The kilometres and the fuel use of a vehicle (Week 7 Task 4, تقارير
 * الأسطول), PURE (no database; unit tests: fleet-costs.spec.ts).
 */

type Decimal = Prisma.Decimal;
const ZERO = new Prisma.Decimal(0);
const HUNDRED = new Prisma.Decimal(100);

/** One full tank (تفويلة): a POSTED fuel expense. */
export interface Fill {
  odometer: number;
  liters: Decimal;
}

/** What the fills of a period say: the litres burnt over the km driven. */
export interface FuelUse {
  km: number;
  liters: Decimal;
}

/** Highest - lowest odometer reading; fewer than 2 readings -> null. */
export function kmOf(readings: number[]): number | null {
  if (readings.length < 2) return null;
  return Math.max(...readings) - Math.min(...readings);
}

/**
 * "Fill to fill" (تفويلة لتفويلة): the driver fills the tank up every time,
 * so the litres of a fill are what was burnt SINCE the fill before it; the
 * first fill only marks the start. Fills by odometer: km = last - first,
 * litres = all but the first. Fewer than 2 fills or no distance -> null.
 * `fills` at the same odometer keep the order they come in (by date).
 *
 * e.g. 50 L at 50,000 then 30 L at 50,240 -> 30 L over 240 km.
 */
export function fillToFill(fills: Fill[]): FuelUse | null {
  if (fills.length < 2) return null;
  const sorted = [...fills].sort((a, b) => a.odometer - b.odometer);
  const km = sorted[sorted.length - 1].odometer - sorted[0].odometer;
  if (km <= 0) return null;
  return {
    km,
    liters: sorted.slice(1).reduce((sum, f) => sum.plus(f.liters), ZERO),
  };
}

/** Litres per 100 km: m2(liters / km x 100). 30 L over 240 km -> 12.50. */
export function per100Km(use: FuelUse | null): Decimal | null {
  if (!use || use.km <= 0) return null;
  return m2(use.liters.div(use.km).times(HUNDRED));
}

/** The cost of one km: m2(expenses / km); null without km (null or 0). */
export function costPerKm(expenses: Decimal, km: number | null) {
  return km ? m2(expenses.div(km)) : null;
}
