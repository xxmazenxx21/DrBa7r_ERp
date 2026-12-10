import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '../../generated/prisma/client.js';
import {
  AccountType,
  DocumentStatus,
  VehicleExpenseType,
  VehicleStatus,
} from '../../generated/prisma/enums.js';
import type { AuthUser } from '../guards/auth.guard';
import { ok } from '../utils/response/response';
import { cairoDate, todayDate, toDate } from '../utils/document/document-lines';
import { SystemAccount } from '../utils/accounting/system-accounts';
import { countedLine, employeeBalances, money } from '../journal/balances';
import { daysBetween } from './expiry-allocation';
import {
  costPerKm,
  fillToFill,
  kmOf,
  per100Km,
  type Fill,
} from './fleet-costs';
import { assertHistoryId, reportBranch, reportPeriod } from './report-query';
import { ReportsService } from './reports.service';
import { netOf } from './trade-grouping';
import {
  FleetAlertsQueryDto,
  FleetCostsQueryDto,
  FleetDriversQueryDto,
} from './dto/fleet-report-query.dto';

type Decimal = Prisma.Decimal;
const ZERO = new Prisma.Decimal(0);

/** "2026-11-30" of a @db.Date value. */
const ymdOf = (d: Date) => d.toISOString().slice(0, 10);
const moneyOrNull = (v: Decimal | null) => (v ? money(v) : null);
const DAY_MS = 24 * 60 * 60 * 1000;

const vehicleSelect = {
  id: true,
  code: true,
  plateNumber: true,
  name: true,
} as const;
const branchSelect = { select: { id: true, code: true, name: true } } as const;
const driverSelect = {
  select: { id: true, code: true, fullName: true },
} as const;

/** The expense columns of the fleet costs. */
interface Expenses {
  fuel: Decimal;
  maintenance: Decimal;
  licenses: Decimal;
  other: Decimal;
}
const noExpenses = (): Expenses => ({
  fuel: ZERO,
  maintenance: ZERO,
  licenses: ZERO,
  other: ZERO,
});

/** systemKey of an expense account -> its column; every other one = other. */
const COLUMN_OF: Readonly<Record<string, keyof Expenses>> = {
  [SystemAccount.FLEET_FUEL]: 'fuel',
  [SystemAccount.FLEET_MAINTENANCE]: 'maintenance',
  [SystemAccount.FLEET_LICENSES]: 'licenses',
};

const totalOf = (e: Expenses) =>
  e.fuel.plus(e.maintenance).plus(e.licenses).plus(e.other);

/** The money columns of a row / the totals. totalExpenses, NEVER totalCost (a hidden cost key). */
const expensesView = (e: Expenses) => ({
  fuel: money(e.fuel),
  maintenance: money(e.maintenance),
  licenses: money(e.licenses),
  other: money(e.other),
  totalExpenses: money(totalOf(e)),
});

/** What the documents of one vehicle say in the period. */
interface Activity {
  readings: number[]; // every odometer reading
  liters: Decimal;
  fills: Fill[];
}

type AlertKind =
  | 'VEHICLE_DOCUMENT'
  | 'DRIVING_LICENSE'
  | 'MAINTENANCE_KM'
  | 'MAINTENANCE_DATE';

/**
 * The fleet reports (تقارير الأسطول, Week 7 Task 4; reports.fleet). Reads
 * only (Week 6 rule 1). Money from the counted journal lines, km and litres
 * from the posted documents (Week 7 rule 6), the sales through the sales
 * report's own salesTrade(). Branch scope through reportBranch(): by the
 * vehicle's branch (costs, alerts) / the employee's (drivers).
 */
@Injectable()
export class FleetReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reports: ReportsService,
  ) {}

  // ------------------------------------------------------------ costs

  /**
   * GET /reports/fleet-costs?dateFrom&dateTo&branchId&vehicleId (تكلفة
   * الأسطول). Default period: dateTo = today, dateFrom = the first day of
   * dateTo's month. One row per vehicle (not deleted, or with data in the
   * period), by plate, + totals.
   */
  async costs(query: FleetCostsQueryDto, user: AuthUser) {
    const dateTo = query.dateTo ?? ymdOf(cairoDate());
    const dateFrom = query.dateFrom ?? `${dateTo.slice(0, 8)}01`;
    const period = reportPeriod({ dateFrom, dateTo });
    const branchId = await reportBranch(this.prisma, user, query.branchId);
    await assertHistoryId(this.prisma.vehicle, 'Vehicle', query.vehicleId);

    const vehicles = await this.prisma.vehicle.findMany({
      where: {
        ...(branchId && { branchId }),
        ...(query.vehicleId && { id: query.vehicleId }),
      },
      select: {
        ...vehicleSelect,
        branch: branchSelect,
        driver: driverSelect,
        warehouseId: true,
        deletedAt: true,
      },
      orderBy: { plateNumber: 'asc' },
    });
    const ids = vehicles.map((v) => v.id);
    const [expenses, activity] = await Promise.all([
      this.expensesOf(ids, { dateFrom, dateTo }),
      this.activityOf(ids, toDate(dateFrom), toDate(dateTo)),
    ]);

    const rows: Record<string, unknown>[] = [];
    const sum = noExpenses();
    let liters = ZERO;
    let km: number | null = null;
    let fuelKm = 0;
    let fuelLiters = ZERO;
    let netSales = ZERO;
    let invoicesCount = 0;

    for (const v of vehicles) {
      const spent = expenses.get(v.id);
      const act = activity.get(v.id);
      // the sales of its warehouse, by the sales report's own code
      const { totals: sold } = await this.reports.salesTrade(
        { period, branchId: null, warehouseId: v.warehouseId },
        'branch',
      );
      const hasSales = sold.invoices.size > 0 || sold.returns.size > 0;
      if (v.deletedAt && !spent && !act && !hasSales) continue;

      const e = spent ?? noExpenses();
      const driven = kmOf(act?.readings ?? []);
      const use = fillToFill(act?.fills ?? []);
      rows.push({
        vehicle: {
          id: v.id,
          code: v.code,
          plateNumber: v.plateNumber,
          name: v.name,
        },
        branch: v.branch,
        driver: v.driver,
        ...expensesView(e),
        km: driven,
        liters: money(act?.liters ?? ZERO),
        fuelPer100Km: moneyOrNull(per100Km(use)),
        costPerKm: moneyOrNull(costPerKm(totalOf(e), driven)),
        netSales: money(netOf(sold)),
        invoicesCount: sold.invoices.size,
      });

      for (const key of Object.keys(sum) as (keyof Expenses)[])
        sum[key] = sum[key].plus(e[key]);
      liters = liters.plus(act?.liters ?? ZERO);
      if (driven !== null) km = (km ?? 0) + driven;
      if (use) {
        fuelKm += use.km;
        fuelLiters = fuelLiters.plus(use.liters);
      }
      netSales = netSales.plus(netOf(sold));
      invoicesCount += sold.invoices.size;
    }

    return ok('Fleet costs report returned successfully', {
      filters: {
        dateFrom,
        dateTo,
        branchId,
        vehicleId: query.vehicleId ?? null,
      },
      rows,
      totals: {
        ...expensesView(sum),
        km,
        liters: money(liters),
        fuelPer100Km: moneyOrNull(per100Km({ km: fuelKm, liters: fuelLiters })),
        costPerKm: moneyOrNull(costPerKm(totalOf(sum), km)),
        netSales: money(netSales),
        invoicesCount,
      },
    });
  }

  /**
   * The expenses of the vehicles: their counted lines (countedLine()) on
   * EXPENSE accounts, debit - credit, in the column of the account's
   * systemKey. ONE groupBy. A vehicle with no line is not in the map.
   */
  private async expensesOf(
    vehicleIds: string[],
    range: { dateFrom: string; dateTo: string },
  ): Promise<Map<string, Expenses>> {
    const groups = await this.prisma.journalLine.groupBy({
      by: ['vehicleId', 'accountId'],
      where: {
        ...countedLine(range),
        vehicleId: { in: vehicleIds },
        account: { type: AccountType.EXPENSE },
      },
      _sum: { debit: true, credit: true },
    });
    const accounts = await this.prisma.account.findMany({
      where: { id: { in: groups.map((g) => g.accountId) } },
      select: { id: true, systemKey: true },
    });
    const keyOf = new Map(accounts.map((a) => [a.id, a.systemKey]));
    const out = new Map<string, Expenses>();
    for (const g of groups) {
      if (!g.vehicleId) continue;
      const row = out.get(g.vehicleId) ?? noExpenses();
      const column = COLUMN_OF[keyOf.get(g.accountId) ?? ''] ?? 'other';
      row[column] = row[column]
        .plus(g._sum.debit ?? ZERO)
        .minus(g._sum.credit ?? ZERO);
      out.set(g.vehicleId, row);
    }
    return out;
  }

  /**
   * The odometer readings and the fuel of the vehicles in the period: POSTED
   * expenses (their odometer; FUEL = litres and a fill) and POSTED days
   * (start and end). A vehicle with neither is not in the map.
   */
  private async activityOf(
    vehicleIds: string[],
    from: Date,
    to: Date,
  ): Promise<Map<string, Activity>> {
    const posted = {
      vehicleId: { in: vehicleIds },
      status: DocumentStatus.POSTED,
      deletedAt: null,
    };
    const range = { gte: from, lte: to };
    const [expenses, days] = await Promise.all([
      this.prisma.vehicleExpense.findMany({
        where: { ...posted, expenseDate: range },
        select: { vehicleId: true, type: true, odometer: true, liters: true },
        orderBy: [{ expenseDate: 'asc' }, { createdDate: 'asc' }],
      }),
      this.prisma.vehicleDay.findMany({
        where: { ...posted, dayDate: range },
        select: { vehicleId: true, odometerStart: true, odometerEnd: true },
      }),
    ]);
    const out = new Map<string, Activity>();
    const of = (id: string) => {
      const a = out.get(id) ?? { readings: [], liters: ZERO, fills: [] };
      out.set(id, a);
      return a;
    };
    for (const x of expenses) {
      const a = of(x.vehicleId);
      if (x.odometer !== null) a.readings.push(x.odometer);
      if (x.type !== VehicleExpenseType.FUEL || !x.liters) continue;
      a.liters = a.liters.plus(x.liters);
      if (x.odometer !== null)
        a.fills.push({ odometer: x.odometer, liters: x.liters });
    }
    for (const day of days) {
      const a = of(day.vehicleId);
      for (const reading of [day.odometerStart, day.odometerEnd])
        if (reading !== null) a.readings.push(reading);
    }
    return out;
  }

  // ------------------------------------------------------------ alerts

  /**
   * GET /reports/fleet-alerts?days=30&km=500&branchId (التنبيهات): what
   * expired or is due within `days` days from todayDate() (the clock) /
   * `km` km, for the vehicles that are not deleted and not INACTIVE:
   *   VEHICLE_DOCUMENT  an active document's expiryDate
   *   DRIVING_LICENSE   the driver's drivingLicenseExpiry (one row per driver)
   *   MAINTENANCE_DATE  the last posted maintenance with a nextServiceDate
   *   MAINTENANCE_KM    the last posted maintenance with a nextServiceKm
   * Rows by date first (daysLeft, the least first), then by km (kmLeft).
   */
  async alerts(query: FleetAlertsQueryDto, user: AuthUser) {
    const days = query.days ?? 30;
    const km = query.km ?? 500;
    const branchId = await reportBranch(this.prisma, user, query.branchId);
    const today = todayDate();
    const limit = new Date(today.getTime() + days * DAY_MS);

    const vehicles = await this.prisma.vehicle.findMany({
      where: {
        deletedAt: null,
        status: { not: VehicleStatus.INACTIVE },
        ...(branchId && { branchId }),
      },
      select: {
        ...vehicleSelect,
        currentOdometer: true,
        driver: {
          select: {
            ...driverSelect.select,
            drivingLicenseNumber: true,
            drivingLicenseExpiry: true,
          },
        },
        documents: {
          where: { deletedAt: null, expiryDate: { lte: limit } },
          select: { type: true, number: true, expiryDate: true },
          orderBy: { createdAt: 'asc' },
        },
      },
      orderBy: { plateNumber: 'asc' },
    });
    // the maintenance visits that say when the next one is, the last first
    const services = await this.prisma.vehicleExpense.findMany({
      where: {
        vehicleId: { in: vehicles.map((v) => v.id) },
        type: VehicleExpenseType.MAINTENANCE,
        status: DocumentStatus.POSTED,
        deletedAt: null,
        OR: [
          { nextServiceKm: { not: null } },
          { nextServiceDate: { not: null } },
        ],
      },
      select: { vehicleId: true, nextServiceKm: true, nextServiceDate: true },
      orderBy: [{ expenseDate: 'desc' }, { createdDate: 'desc' }],
    });

    type Vehicle = (typeof vehicles)[number];
    const row = (
      kind: AlertKind,
      v: Vehicle,
      values: {
        documentType?: string;
        documentNumber?: string | null;
        dueDate?: Date;
        nextServiceKm?: number;
      },
    ) => {
      const daysLeft = values.dueDate
        ? daysBetween(today, values.dueDate)
        : null;
      const kmLeft =
        values.nextServiceKm !== undefined
          ? values.nextServiceKm - v.currentOdometer
          : null;
      return {
        kind,
        vehicle: {
          id: v.id,
          code: v.code,
          plateNumber: v.plateNumber,
          name: v.name,
        },
        driver: v.driver && {
          id: v.driver.id,
          code: v.driver.code,
          fullName: v.driver.fullName,
        },
        documentType: values.documentType ?? null,
        documentNumber: values.documentNumber ?? null,
        dueDate: values.dueDate ? ymdOf(values.dueDate) : null,
        daysLeft,
        nextServiceKm: values.nextServiceKm ?? null,
        currentOdometer: kmLeft === null ? null : v.currentOdometer,
        kmLeft,
        expired: (daysLeft ?? kmLeft ?? 0) < 0,
      };
    };

    const byDate: ReturnType<typeof row>[] = [];
    const byKm: ReturnType<typeof row>[] = [];
    const drivers = new Set<string>();
    for (const v of vehicles) {
      for (const doc of v.documents)
        byDate.push(
          row('VEHICLE_DOCUMENT', v, {
            documentType: doc.type,
            documentNumber: doc.number,
            dueDate: doc.expiryDate,
          }),
        );
      const expiry = v.driver?.drivingLicenseExpiry;
      if (v.driver && expiry && expiry <= limit && !drivers.has(v.driver.id)) {
        drivers.add(v.driver.id);
        byDate.push(
          row('DRIVING_LICENSE', v, {
            documentNumber: v.driver.drivingLicenseNumber,
            dueDate: expiry,
          }),
        );
      }
      const own = services.filter((s) => s.vehicleId === v.id);
      const nextDate = own.find((s) => s.nextServiceDate)?.nextServiceDate;
      if (nextDate && nextDate <= limit)
        byDate.push(row('MAINTENANCE_DATE', v, { dueDate: nextDate }));
      const nextKm = own.find((s) => s.nextServiceKm !== null)?.nextServiceKm;
      if (typeof nextKm === 'number' && nextKm - v.currentOdometer <= km)
        byKm.push(row('MAINTENANCE_KM', v, { nextServiceKm: nextKm }));
    }
    byDate.sort((a, b) => a.daysLeft! - b.daysLeft!);
    byKm.sort((a, b) => a.kmLeft! - b.kmLeft!);
    const rows = [...byDate, ...byKm];

    return ok('Fleet alerts returned successfully', {
      filters: { today: ymdOf(today), days, km, branchId },
      count: rows.length,
      rows,
    });
  }

  // ------------------------------------------------------------ drivers

  /**
   * GET /reports/fleet-drivers?asOf&branchId (مديونية السواقين): every
   * employee whose balance on 1107 (employeeBalances()) at asOf is not 0, by
   * name. Scoped by the EMPLOYEE's branch. + he owes us, - we owe him.
   */
  async drivers(query: FleetDriversQueryDto, user: AuthUser) {
    const asOf = query.asOf ?? ymdOf(cairoDate());
    const branchId = await reportBranch(this.prisma, user, query.branchId);
    const balances = await employeeBalances(this.prisma, undefined, {
      dateTo: asOf,
    });
    const owing = [...balances].filter(([, b]) => !b.isZero());
    // a deleted employee may still have had a balance at a past asOf
    const employees = await this.prisma.employee.findMany({
      where: {
        id: { in: owing.map(([id]) => id) },
        ...(branchId && { branchId }),
      },
      select: { ...driverSelect.select, branch: branchSelect },
      orderBy: [{ fullName: 'asc' }, { code: 'asc' }],
    });
    let total = ZERO;
    const rows = employees.map(({ branch, ...employee }) => {
      const balance = balances.get(employee.id)!;
      total = total.plus(balance);
      return { employee, branch, balance: money(balance) };
    });
    return ok('Fleet drivers report returned successfully', {
      filters: { asOf, branchId },
      rows,
      total: money(total),
    });
  }
}
