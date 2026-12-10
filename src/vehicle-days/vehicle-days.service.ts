import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '../../generated/prisma/client.js';
import {
  AuditAction,
  DocumentStatus,
  VehicleStatus,
} from '../../generated/prisma/enums.js';
import { NumberingService } from '../numbering/numbering.service';
import { JournalService } from '../journal/journal.service';
import { custodyBalance, money } from '../journal/balances';
import { AccountsService } from '../accounts/accounts.service';
import { AuditService } from '../audit/audit.service';
import { auditChanges } from '../audit/audit-changes';
import type { AuthUser } from '../guards/auth.guard';
import {
  assertBranchInScope,
  branchWhere,
} from '../utils/permissions/branch-scope';
import { ok } from '../utils/response/response';
import { ErrorCode, errorBody } from '../utils/errors/error-codes';
import { assertExists, doesNotExist } from '../utils/exists/assert-exists';
import { pageArgs, paginated } from '../utils/pagination/pagination';
import {
  dateFilter,
  invalidStatus,
  toDate,
} from '../utils/document/document-lines';
import { CreateVehicleDayDto } from './dto/create-vehicle-day.dto';
import { UpdateVehicleDayDto } from './dto/update-vehicle-day.dto';
import { VehicleDayDeliveriesDto } from './dto/vehicle-day-deliveries.dto';
import { VehicleDayQueryDto } from './dto/vehicle-day-query.dto';
import { vehicleDaySummary } from './vehicle-day-summary';

type Tx = Prisma.TransactionClient;

const ZERO = new Prisma.Decimal(0);

const badRequest = (message: string, field: string) =>
  new BadRequestException(
    errorBody(400, message, ErrorCode.BAD_REQUEST, field),
  );

const ymd = (d: Date) => d.toISOString().slice(0, 10);

const code3 = { select: { id: true, code: true, name: true } };
const listInclude = {
  vehicle: {
    select: { id: true, code: true, plateNumber: true, name: true },
  },
  driver: { select: { id: true, code: true, fullName: true } },
  branch: code3,
  cashAccount: code3,
  journalEntry: { select: { id: true, code: true } },
} satisfies Prisma.VehicleDayInclude;

const user = { select: { id: true, username: true } };
const detailInclude = {
  ...listInclude,
  deliveries: {
    select: {
      id: true,
      salesInvoiceId: true,
      delivered: true,
      notes: true,
      salesInvoice: {
        select: {
          id: true,
          code: true,
          invoiceDate: true,
          status: true,
          netTotal: true,
          customer: code3,
        },
      },
    },
    orderBy: { salesInvoice: { code: 'asc' } },
  },
  createdByUser: user,
  modifiedByUser: user,
  postedByUser: user,
  cancelledByUser: user,
} satisfies Prisma.VehicleDayInclude;

/**
 * يومية العربية VD (Week 7 Task 3): ONE document per vehicle per day. DRAFT
 * (مفتوحة) -> POSTED (اتقفلت واتسوّت) -> CANCELLED. While it is open the
 * server only COLLECTS what happened to the vehicle that day
 * (vehicle-day-summary.ts); closing it (post) settles the custody: the
 * driver hands in the money, the entry brings the custody back to 0 and puts
 * any shortage on him (buildVehicleDayEntry, fleet-entries.ts).
 * Every status change is ONE conditional updateMany (twice -> 409
 * INVALID_STATUS). Everything that depends on the vehicle's OTHER days (open,
 * close, cancel) runs with the vehicle's row locked, so two requests on the
 * same vehicle happen one after the other. Branch scope by the day's branchId.
 */
@Injectable()
export class VehicleDaysService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly numbering: NumberingService,
    private readonly journal: JournalService,
    private readonly accounts: AccountsService,
    private readonly audit: AuditService,
  ) {}

  // ------------------------------------------------------------ helpers

  /** The active day in the user's branch scope, or 404. */
  private async getActive(id: string, authUser: AuthUser) {
    const day = await this.prisma.vehicleDay.findFirst({
      where: { id, deletedAt: null, ...branchWhere(authUser) },
    });
    if (!day) {
      throw new NotFoundException(`Vehicle day with id ${id} not found`);
    }
    return day;
  }

  /** The day + its deliveries + the live summary. */
  private async getDetail(id: string) {
    const day = await this.prisma.vehicleDay.findUniqueOrThrow({
      where: { id },
      include: detailInclude,
    });
    return { ...day, summary: await vehicleDaySummary(this.prisma, day) };
  }

  /** Locks the vehicle's row until the transaction ends. */
  private async lockVehicle(tx: Tx, vehicleId: string) {
    await tx.$queryRaw`SELECT id FROM "Vehicle" WHERE id = ${vehicleId} FOR UPDATE`;
  }

  /** An active employee (400 DOES_NOT_EXIST) of the vehicle's branch (400 BAD_REQUEST). */
  private async assertDriver(db: Tx, driverId: string, branchId: string) {
    const driver = await assertExists(db.employee, 'driverId', driverId);
    if (driver.branchId !== branchId) {
      throw badRequest(
        "The driver must work in the vehicle's branch",
        'driverId',
      );
    }
  }

  /**
   * The cash box that receives the money: an active leaf with isCash, and not
   * the custody being settled (it would never come back to 0).
   */
  private async assertCash(db: Tx, cashAccountId: string, vehicleId: string) {
    await this.accounts.assertCashAccount(db, cashAccountId);
    const own = await db.vehicle.count({
      where: { id: vehicleId, custodyAccountId: cashAccountId },
    });
    if (own > 0) {
      throw badRequest(
        "cashAccountId can't be the custody of the same vehicle",
        'cashAccountId',
      );
    }
  }

  /**
   * The rules of opening a day (the vehicle's row is locked), in order:
   *  - one day per vehicle per date, CANCELLED ones don't count
   *    (400 field dayDate)
   *  - one OPEN day per vehicle (400 field vehicleId)
   *  - after the vehicle's last closed day (400 field dayDate)
   */
  private async assertCanOpen(tx: Tx, vehicleId: string, dayDate: Date) {
    const sameDate = await tx.vehicleDay.findFirst({
      where: {
        vehicleId,
        dayDate,
        deletedAt: null,
        status: { not: DocumentStatus.CANCELLED },
      },
      select: { code: true },
    });
    if (sameDate) {
      throw badRequest(
        `The vehicle already has a day on ${ymd(dayDate)} (${sameDate.code})`,
        'dayDate',
      );
    }
    const open = await tx.vehicleDay.findFirst({
      where: { vehicleId, deletedAt: null, status: DocumentStatus.DRAFT },
      select: { code: true },
    });
    if (open) throw badRequest(`${open.code} is still open`, 'vehicleId');
    const later = await this.laterPostedDay(tx, vehicleId, dayDate);
    if (later) {
      throw badRequest(
        `dayDate must be after the vehicle's last closed day (${later.code}, ${ymd(later.dayDate)})`,
        'dayDate',
      );
    }
  }

  /** The vehicle's last POSTED day after `dayDate` (null = none). */
  private laterPostedDay(tx: Tx, vehicleId: string, dayDate: Date) {
    return tx.vehicleDay.findFirst({
      where: {
        vehicleId,
        deletedAt: null,
        status: DocumentStatus.POSTED,
        dayDate: { gt: dayDate },
      },
      select: { code: true, dayDate: true },
      orderBy: { dayDate: 'desc' },
    });
  }

  /** "only a DRAFT day can be ..." / 404 when it doesn't exist (any more). */
  private async refuse(
    id: string,
    authUser: AuthUser,
    needed: string,
    action: string,
  ) {
    const current = await this.getActive(id, authUser); // 404 if missing / not in scope
    return invalidStatus(
      `This vehicle day is ${current.status}: only a ${needed} vehicle day can be ${action}`,
    );
  }

  /** ONE conditional write on the user's active day in `status` (else refuse()). */
  private async claim(
    tx: Tx,
    id: string,
    authUser: AuthUser,
    status: DocumentStatus,
    action: string,
    data: Prisma.VehicleDayUncheckedUpdateManyInput,
  ) {
    const claimed = await tx.vehicleDay.updateMany({
      where: { id, deletedAt: null, status, ...branchWhere(authUser) },
      data,
    });
    if (claimed.count === 0) {
      throw await this.refuse(id, authUser, status, action);
    }
  }

  // ------------------------------------------------------------ CRUD

  /** POST: opens a day (DRAFT), number VD-<year of dayDate>-NNNNNN. */
  async create(dto: CreateVehicleDayDto, authUser: AuthUser) {
    const dayDate = toDate(dto.dayDate);
    const { id } = await this.prisma.$transaction(async (tx) => {
      await this.lockVehicle(tx, dto.vehicleId);
      const vehicle = await assertExists(
        tx.vehicle,
        'vehicleId',
        dto.vehicleId,
      );
      assertBranchInScope(authUser, vehicle.branchId, 'vehicleId');
      if (vehicle.status !== VehicleStatus.ACTIVE) {
        throw badRequest(
          `The vehicle is ${vehicle.status}: only an ACTIVE vehicle can open a day`,
          'vehicleId',
        );
      }
      const driverId = dto.driverId ?? vehicle.driverId;
      if (!driverId) {
        throw badRequest(
          'The vehicle has no driver: send driverId',
          'driverId',
        );
      }
      await this.assertDriver(tx, driverId, vehicle.branchId);
      await this.assertCanOpen(tx, vehicle.id, dayDate);

      const created = await tx.vehicleDay.create({
        data: {
          code: await this.numbering.next(tx, 'VD', dayDate),
          dayDate,
          vehicleId: vehicle.id,
          branchId: vehicle.branchId,
          driverId,
          odometerStart: dto.odometerStart ?? null,
          notes: dto.notes ?? null,
          createdBy: authUser.sub,
        },
        select: { id: true, code: true, branchId: true },
      });
      await this.audit.log(tx, {
        user: authUser,
        action: AuditAction.CREATE,
        entityType: 'VehicleDay',
        entityId: created.id,
        entityCode: created.code,
        branchId: created.branchId,
      });
      return created;
    });
    return ok('Vehicle day opened successfully', await this.getDetail(id));
  }

  /** GET: filters, newest first, paginated (no deliveries, no summary). */
  async findAll(query: VehicleDayQueryDto, authUser: AuthUser) {
    const where: Prisma.VehicleDayWhereInput = {
      deletedAt: null,
      vehicleId: query.vehicleId,
      driverId: query.driverId,
      status: query.status,
      branchId: query.branchId,
      dayDate: dateFilter(query.dateFrom, query.dateTo),
      AND: [branchWhere(authUser)],
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.vehicleDay.findMany({
        where,
        include: listInclude,
        orderBy: [{ dayDate: 'desc' }, { createdDate: 'desc' }],
        ...pageArgs(query),
      }),
      this.prisma.vehicleDay.count({ where }),
    ]);
    return ok(
      'Vehicle days returned successfully',
      paginated(items, total, query),
    );
  }

  /** GET /:id: the day + deliveries + summary + journalEntry. */
  async findOne(id: string, authUser: AuthUser) {
    await this.getActive(id, authUser);
    return ok('Vehicle day returned successfully', await this.getDetail(id));
  }

  /**
   * PATCH /:id: DRAFT only. The row is claimed first, so the two odometer
   * readings are compared on what is really saved.
   */
  async update(id: string, dto: UpdateVehicleDayDto, authUser: AuthUser) {
    const current = await this.getActive(id, authUser);
    if (current.status !== DocumentStatus.DRAFT) {
      throw await this.refuse(id, authUser, 'DRAFT', 'edited');
    }
    await this.prisma.$transaction(async (tx) => {
      const before = await tx.vehicleDay.findUniqueOrThrow({ where: { id } });
      await this.claim(tx, id, authUser, DocumentStatus.DRAFT, 'edited', {
        driverId: dto.driverId,
        odometerStart: dto.odometerStart,
        odometerEnd: dto.odometerEnd,
        handedAmount: dto.handedAmount,
        cashAccountId: dto.cashAccountId,
        goodsShortageAmount: dto.goodsShortageAmount,
        notes: dto.notes,
        modifiedBy: authUser.sub,
      });
      const after = await tx.vehicleDay.findUniqueOrThrow({ where: { id } });
      if (dto.driverId) {
        await this.assertDriver(tx, dto.driverId, after.branchId);
      }
      if (dto.cashAccountId) {
        await this.assertCash(tx, dto.cashAccountId, after.vehicleId);
      }
      if (
        after.odometerStart !== null &&
        after.odometerEnd !== null &&
        after.odometerEnd < after.odometerStart
      ) {
        throw badRequest(
          'odometerEnd must be greater than or equal to odometerStart',
          'odometerEnd',
        );
      }
      await this.audit.log(tx, {
        user: authUser,
        action: AuditAction.UPDATE,
        entityType: 'VehicleDay',
        entityId: id,
        entityCode: after.code,
        branchId: after.branchId,
        changes: auditChanges(before, after),
      });
    });
    return ok('Vehicle day updated successfully', await this.getDetail(id));
  }

  /**
   * DELETE /:id: soft delete, DRAFT only (a POSTED day is cancelled). Its
   * deliveries go with it: every check on them skips a deleted day.
   */
  async remove(id: string, authUser: AuthUser) {
    const current = await this.getActive(id, authUser);
    await this.prisma.$transaction(async (tx) => {
      await this.claim(tx, id, authUser, DocumentStatus.DRAFT, 'deleted', {
        deletedAt: new Date(),
        modifiedBy: authUser.sub,
      });
      await this.audit.log(tx, {
        user: authUser,
        action: AuditAction.DELETE,
        entityType: 'VehicleDay',
        entityId: id,
        entityCode: current.code,
        branchId: current.branchId,
      });
    });
    return ok('Vehicle day deleted successfully', null);
  }

  // ------------------------------------------------------------ deliveries

  /**
   * PUT /:id/deliveries: DRAFT only, REPLACES the whole list. Every invoice:
   * once in the request, POSTED, of the day's branch, and not delivered
   * already in another day that is not cancelled (400 field
   * deliveries.N.salesInvoiceId). The invoices' rows are locked (in id order),
   * so two days can't deliver the same invoice at the same moment; nothing is
   * ever written on the invoice.
   */
  async replaceDeliveries(
    id: string,
    dto: VehicleDayDeliveriesDto,
    authUser: AuthUser,
  ) {
    const current = await this.getActive(id, authUser);
    await this.prisma.$transaction(async (tx) => {
      await this.claim(tx, id, authUser, DocumentStatus.DRAFT, 'edited', {
        modifiedBy: authUser.sub,
      });
      await this.assertDeliveries(tx, current, dto);
      const removed = await tx.vehicleDayDelivery.deleteMany({
        where: { vehicleDayId: id },
      });
      await tx.vehicleDayDelivery.createMany({
        data: dto.deliveries.map((d) => ({
          vehicleDayId: id,
          salesInvoiceId: d.salesInvoiceId,
          delivered: d.delivered ?? true,
          notes: d.notes ?? null,
        })),
      });
      await this.audit.log(tx, {
        user: authUser,
        action: AuditAction.UPDATE,
        entityType: 'VehicleDay',
        entityId: id,
        entityCode: current.code,
        branchId: current.branchId,
        changes: {
          deliveries: { from: removed.count, to: dto.deliveries.length },
        },
      });
    });
    return ok(
      'Vehicle day deliveries updated successfully',
      await this.getDetail(id),
    );
  }

  private async assertDeliveries(
    tx: Tx,
    day: { id: string; branchId: string },
    dto: VehicleDayDeliveriesDto,
  ) {
    const ids = dto.deliveries.map((d) => d.salesInvoiceId);
    if (ids.length === 0) return;
    await tx.$queryRaw`
      SELECT id FROM "SalesInvoice" WHERE id IN (${Prisma.join(ids)})
      ORDER BY id FOR NO KEY UPDATE`;
    const invoices = new Map(
      (
        await tx.salesInvoice.findMany({
          where: { id: { in: ids }, deletedAt: null },
          select: { id: true, code: true, status: true, branchId: true },
        })
      ).map((i) => [i.id, i]),
    );
    const elsewhere = new Map(
      (
        await tx.vehicleDayDelivery.findMany({
          where: {
            salesInvoiceId: { in: ids },
            delivered: true,
            vehicleDayId: { not: day.id },
            vehicleDay: {
              deletedAt: null,
              status: { not: DocumentStatus.CANCELLED },
            },
          },
          select: {
            salesInvoiceId: true,
            vehicleDay: { select: { code: true } },
          },
        })
      ).map((d) => [d.salesInvoiceId, d.vehicleDay.code]),
    );
    const seen = new Set<string>();
    for (const [index, invoiceId] of ids.entries()) {
      const field = `deliveries.${index}.salesInvoiceId`;
      const invoice = invoices.get(invoiceId);
      if (!invoice) throw doesNotExist(field);
      if (seen.has(invoiceId)) {
        throw badRequest(`${invoice.code} is sent twice`, field);
      }
      seen.add(invoiceId);
      if (invoice.status !== DocumentStatus.POSTED) {
        throw badRequest(
          `${invoice.code} is ${invoice.status}: only a POSTED sales invoice can be delivered`,
          field,
        );
      }
      if (invoice.branchId !== day.branchId) {
        throw badRequest(
          `${invoice.code} must belong to the day's branch`,
          field,
        );
      }
      const other = elsewhere.get(invoiceId);
      if (other) {
        throw badRequest(
          `${invoice.code} is already delivered in ${other}`,
          field,
        );
      }
    }
  }

  // ------------------------------------------------------------ post / cancel

  /**
   * POST /:id/post (قفل اليوم والتسوية), ONE transaction:
   * 1. DRAFT -> POSTED with a conditional update (twice -> 409 INVALID_STATUS).
   * 2. The vehicle's row locked: two closes of one vehicle can't read the
   *    custody at the same time.
   * 3. handedAmount is there; no later closed day; the driver and the cash
   *    box still exist (they may have been deleted since the save).
   * 4. expectedAmount = the custody's balance up to dayDate (balances.ts).
   * 5. cashShortage = expected - handed. A NEGATIVE custody (he spent more
   *    than he collected): handedAmount must be 0, cashShortage = 0, and the
   *    entry pays him back.
   * 6. Both stored, then the entry is built from the stored numbers
   *    (recordDocument 'VD'; every amount 0 -> no entry).
   * 7. The vehicle's odometer = the highest reading.
   * Example: expected 910, handed 900, goods 10.68 -> 1101 Dr 900, custody
   * Cr 910, 1107 (سعيد) Dr 10 + Dr 10.68, 5102 Cr 10.68 = 920.68 each side.
   */
  async post(id: string, authUser: AuthUser) {
    await this.prisma.$transaction(async (tx) => {
      await this.claim(tx, id, authUser, DocumentStatus.DRAFT, 'posted', {
        status: DocumentStatus.POSTED,
        postedBy: authUser.sub,
        postedDate: new Date(),
      });
      const day = await tx.vehicleDay.findUniqueOrThrow({
        where: { id },
        include: { vehicle: { select: { custodyAccountId: true } } },
      });
      await this.lockVehicle(tx, day.vehicleId);

      const handed = day.handedAmount;
      if (handed === null) {
        throw badRequest(
          'handedAmount is required to close the day',
          'handedAmount',
        );
      }
      const later = await this.laterPostedDay(tx, day.vehicleId, day.dayDate);
      if (later) {
        throw badRequest(
          `The vehicle has a later closed day (${later.code}, ${ymd(later.dayDate)})`,
          'dayDate',
        );
      }
      await this.assertDriver(tx, day.driverId, day.branchId);
      if (day.cashAccountId) {
        await this.assertCash(tx, day.cashAccountId, day.vehicleId);
      }

      const expected = await custodyBalance(tx, day.vehicle.custodyAccountId, {
        dateTo: ymd(day.dayDate),
      });
      if (expected.lt(0) && handed.gt(0)) {
        throw badRequest(
          `The custody balance is ${money(expected)}: handedAmount must be 0 (the driver is paid back)`,
          'handedAmount',
        );
      }
      await tx.vehicleDay.update({
        where: { id },
        data: {
          expectedAmount: expected,
          cashShortage: expected.lt(0) ? ZERO : expected.minus(handed),
        },
      });
      const entry = await this.journal.recordDocument(
        tx,
        'VD',
        id,
        authUser.sub,
      );
      await tx.vehicleDay.update({
        where: { id },
        data: { journalEntryId: entry?.id ?? null },
      });
      if (day.odometerEnd !== null) {
        await tx.$executeRaw`
          UPDATE "Vehicle"
          SET "currentOdometer" = GREATEST("currentOdometer", ${day.odometerEnd}::int)
          WHERE "id" = ${day.vehicleId}`;
      }
      await this.audit.log(tx, {
        user: authUser,
        action: AuditAction.POST,
        entityType: 'VehicleDay',
        entityId: id,
        entityCode: day.code,
        branchId: day.branchId,
      });
    });
    return ok('Vehicle day closed successfully', await this.getDetail(id));
  }

  /**
   * POST /:id/cancel (إلغاء), ONE transaction: POSTED -> CANCELLED (not
   * POSTED -> 409), only the vehicle's LAST closed day (else 400 field id),
   * then its entry is reversed (same date). The odometer never goes back
   * (decision 17). The stored expectedAmount / cashShortage stay.
   */
  async cancel(id: string, authUser: AuthUser) {
    await this.prisma.$transaction(async (tx) => {
      await this.claim(tx, id, authUser, DocumentStatus.POSTED, 'cancelled', {
        status: DocumentStatus.CANCELLED,
        cancelledBy: authUser.sub,
        cancelledDate: new Date(),
      });
      const day = await tx.vehicleDay.findUniqueOrThrow({
        where: { id },
        select: { code: true, branchId: true, vehicleId: true, dayDate: true },
      });
      await this.lockVehicle(tx, day.vehicleId);
      const later = await this.laterPostedDay(tx, day.vehicleId, day.dayDate);
      if (later) {
        throw badRequest(
          `Only the vehicle's last closed day can be cancelled: cancel ${later.code} first`,
          'id',
        );
      }
      await this.journal.reverseDocument(tx, 'VD', id, authUser.sub);
      await this.audit.log(tx, {
        user: authUser,
        action: AuditAction.CANCEL,
        entityType: 'VehicleDay',
        entityId: id,
        entityCode: day.code,
        branchId: day.branchId,
      });
    });
    return ok('Vehicle day cancelled successfully', await this.getDetail(id));
  }
}
