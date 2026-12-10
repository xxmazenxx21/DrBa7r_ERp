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
  VehicleExpenseType,
} from '../../generated/prisma/enums.js';
import { NumberingService } from '../numbering/numbering.service';
import { JournalService } from '../journal/journal.service';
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
import { assertExists } from '../utils/exists/assert-exists';
import { pageArgs, paginated } from '../utils/pagination/pagination';
import {
  assertNotBefore,
  dateFilter,
  invalidStatus,
  toDate,
} from '../utils/document/document-lines';
import { lockVehicle } from '../vehicles/vehicle-lock';
import { CreateVehicleExpenseDto } from './dto/create-vehicle-expense.dto';
import { UpdateVehicleExpenseDto } from './dto/update-vehicle-expense.dto';
import { VehicleExpenseQueryDto } from './dto/vehicle-expense-query.dto';

type Tx = Prisma.TransactionClient;

/** Everything an expense is made of (after merging a PATCH with the saved row). */
interface ExpenseInput {
  expenseDate: Date;
  vehicleId: string;
  branchId: string; // = the vehicle's
  driverId: string | null;
  type: VehicleExpenseType;
  amount: Prisma.Decimal;
  liters: Prisma.Decimal | null;
  odometer: number | null;
  nextServiceKm: number | null;
  nextServiceDate: Date | null;
  cashAccountId: string | null;
  supplierId: string | null;
  reference: string | null;
  notes: string | null;
}

/** The fields only ONE type may have. */
const ONLY_ON = {
  liters: VehicleExpenseType.FUEL,
  nextServiceKm: VehicleExpenseType.MAINTENANCE,
  nextServiceDate: VehicleExpenseType.MAINTENANCE,
} as const;
type TypedField = keyof typeof ONLY_ON;

const decimal = (v: number | null | undefined) =>
  v === null || v === undefined ? null : new Prisma.Decimal(v);

const badRequest = (message: string, field: string) =>
  new BadRequestException(
    errorBody(400, message, ErrorCode.BAD_REQUEST, field),
  );
const required = (field: string, when: string) =>
  new BadRequestException(
    errorBody(
      400,
      [`${field} is required when ${when}`],
      ErrorCode.VALIDATION_FAILED,
      field,
    ),
  );

const code3 = { select: { id: true, code: true, name: true } };
const listInclude = {
  vehicle: {
    select: { id: true, code: true, plateNumber: true, name: true },
  },
  driver: { select: { id: true, code: true, fullName: true } },
  branch: code3,
  cashAccount: code3,
  supplier: code3,
  journalEntry: { select: { id: true, code: true } },
} satisfies Prisma.VehicleExpenseInclude;

const user = { select: { id: true, username: true } };
const detailInclude = {
  ...listInclude,
  createdByUser: user,
  modifiedByUser: user,
  postedByUser: user,
  cancelledByUser: user,
} satisfies Prisma.VehicleExpenseInclude;

/**
 * مصروفات العربيات VX (Week 7 Task 2): fuel, maintenance, licences, tolls,
 * fines ... DRAFT -> POSTED -> CANCELLED like every document; every status
 * change is ONE conditional updateMany (twice -> 409 INVALID_STATUS).
 * Posting writes the entry (JournalService.recordDocument 'VX': the type's
 * expense account debit + vehicleId / the cash account or the supplier
 * credit) and raises the vehicle's odometer; cancelling reverses the entry
 * and never lowers the odometer. Branch scope by the expense's branchId.
 */
@Injectable()
export class VehicleExpensesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly numbering: NumberingService,
    private readonly journal: JournalService,
    private readonly accounts: AccountsService,
    private readonly audit: AuditService,
  ) {}

  // ------------------------------------------------------------ helpers

  /** The active expense in the user's branch scope, or 404. */
  private async getActive(id: string, authUser: AuthUser) {
    const expense = await this.prisma.vehicleExpense.findFirst({
      where: { id, deletedAt: null, ...branchWhere(authUser) },
    });
    if (!expense) {
      throw new NotFoundException(`Vehicle expense with id ${id} not found`);
    }
    return expense;
  }

  private getDetail(id: string) {
    return this.prisma.vehicleExpense.findUniqueOrThrow({
      where: { id },
      include: detailInclude,
    });
  }

  /**
   * The vehicle of an expense: not deleted, any status (a stopped one can
   * still get a fine; else 400 DOES_NOT_EXIST vehicleId) and of a branch the
   * user works on (else 403 FORBIDDEN field vehicleId).
   */
  private async vehicleInScope(vehicleId: string, authUser: AuthUser) {
    const vehicle = await assertExists(
      this.prisma.vehicle,
      'vehicleId',
      vehicleId,
    );
    assertBranchInScope(authUser, vehicle.branchId, 'vehicleId');
    return vehicle;
  }

  /**
   * Every rule of an expense (create, update, and again inside post):
   *  - FUEL: liters and odometer required (400 VALIDATION_FAILED on it)
   *  - liters on another type; nextServiceKm / nextServiceDate on a type that
   *    is not MAINTENANCE -> 400 BAD_REQUEST on it
   *  - nextServiceKm needs the odometer and must be greater;
   *    nextServiceDate >= expenseDate
   *  - exactly ONE of cashAccountId / supplierId (400 field cashAccountId)
   *  - driverId: an active employee; cashAccountId: an active leaf with
   *    isCash (the van's custody too); supplierId: an active supplier
   *  - amount > 0 with 2 decimals: checked by the DTO (always stored so).
   * A negative cash balance is allowed (Week 4 decision 13).
   */
  private async assertExpense(db: Tx, input: ExpenseInput) {
    if (input.type === VehicleExpenseType.FUEL) {
      if (input.liters === null) throw required('liters', 'type is FUEL');
      if (input.odometer === null) throw required('odometer', 'type is FUEL');
    }
    for (const field of Object.keys(ONLY_ON) as TypedField[]) {
      if (input.type !== ONLY_ON[field] && input[field] !== null) {
        throw badRequest(
          `${field} must be empty when type is ${input.type}`,
          field,
        );
      }
    }
    if (input.nextServiceKm !== null) {
      if (input.odometer === null) {
        throw required('odometer', 'nextServiceKm is sent');
      }
      if (input.nextServiceKm <= input.odometer) {
        throw badRequest(
          'nextServiceKm must be greater than odometer',
          'nextServiceKm',
        );
      }
    }
    assertNotBefore(
      input.nextServiceDate,
      input.expenseDate,
      'nextServiceDate',
      'expenseDate',
    );
    if (!input.cashAccountId === !input.supplierId) {
      throw badRequest('Send cashAccountId OR supplierId', 'cashAccountId');
    }

    if (input.driverId) {
      await assertExists(db.employee, 'driverId', input.driverId);
    }
    if (input.cashAccountId) {
      await this.accounts.assertCashAccount(db, input.cashAccountId);
    }
    if (input.supplierId) {
      await assertExists(db.supplier, 'supplierId', input.supplierId);
    }
  }

  /** The columns written on create / update (never a raw DTO). */
  private columns(input: ExpenseInput) {
    return {
      expenseDate: input.expenseDate,
      vehicleId: input.vehicleId,
      branchId: input.branchId,
      driverId: input.driverId,
      type: input.type,
      amount: input.amount,
      liters: input.liters,
      odometer: input.odometer,
      nextServiceKm: input.nextServiceKm,
      nextServiceDate: input.nextServiceDate,
      cashAccountId: input.cashAccountId,
      supplierId: input.supplierId,
      reference: input.reference,
      notes: input.notes,
    };
  }

  /** "only a DRAFT expense can be ..." / 404 when it doesn't exist (any more). */
  private async refuse(
    id: string,
    authUser: AuthUser,
    needed: string,
    action: string,
  ) {
    const current = await this.getActive(id, authUser); // 404 if missing / not in scope
    return invalidStatus(
      `This vehicle expense is ${current.status}: only a ${needed} vehicle expense can be ${action}`,
    );
  }

  // ------------------------------------------------------------ CRUD

  /** POST: a new DRAFT, number VX-<year of expenseDate>-NNNNNN. */
  async create(dto: CreateVehicleExpenseDto, authUser: AuthUser) {
    const vehicle = await this.vehicleInScope(dto.vehicleId, authUser);
    const input: ExpenseInput = {
      expenseDate: toDate(dto.expenseDate),
      vehicleId: vehicle.id,
      branchId: vehicle.branchId,
      driverId: dto.driverId === undefined ? vehicle.driverId : dto.driverId,
      type: dto.type,
      amount: new Prisma.Decimal(dto.amount),
      liters: decimal(dto.liters),
      odometer: dto.odometer ?? null,
      nextServiceKm: dto.nextServiceKm ?? null,
      nextServiceDate: dto.nextServiceDate ? toDate(dto.nextServiceDate) : null,
      cashAccountId: dto.cashAccountId ?? null,
      supplierId: dto.supplierId ?? null,
      reference: dto.reference ?? null,
      notes: dto.notes ?? null,
    };
    await this.assertExpense(this.prisma, input);
    const { id } = await this.prisma.$transaction(async (tx) => {
      const code = await this.numbering.next(tx, 'VX', input.expenseDate);
      const created = await tx.vehicleExpense.create({
        data: { ...this.columns(input), code, createdBy: authUser.sub },
        select: { id: true, code: true, branchId: true },
      });
      await this.audit.log(tx, {
        user: authUser,
        action: AuditAction.CREATE,
        entityType: 'VehicleExpense',
        entityId: created.id,
        entityCode: created.code,
        branchId: created.branchId,
      });
      return created;
    });
    return ok('Vehicle expense created successfully', await this.getDetail(id));
  }

  /** GET: filters + search (code / reference / notes), newest first, paginated. */
  async findAll(query: VehicleExpenseQueryDto, authUser: AuthUser) {
    const search = query.search
      ? { contains: query.search, mode: 'insensitive' as const }
      : undefined;
    const where: Prisma.VehicleExpenseWhereInput = {
      deletedAt: null,
      vehicleId: query.vehicleId,
      driverId: query.driverId,
      type: query.type,
      status: query.status,
      branchId: query.branchId,
      supplierId: query.supplierId,
      expenseDate: dateFilter(query.dateFrom, query.dateTo),
      AND: [branchWhere(authUser)],
      ...(search && {
        OR: [{ code: search }, { reference: search }, { notes: search }],
      }),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.vehicleExpense.findMany({
        where,
        include: listInclude,
        orderBy: [{ expenseDate: 'desc' }, { createdDate: 'desc' }],
        ...pageArgs(query),
      }),
      this.prisma.vehicleExpense.count({ where }),
    ]);
    return ok(
      'Vehicle expenses returned successfully',
      paginated(items, total, query),
    );
  }

  /** GET /:id: + vehicle, driver, branch, cash box / supplier, journalEntry. */
  async findOne(id: string, authUser: AuthUser) {
    await this.getActive(id, authUser);
    return ok(
      'Vehicle expense returned successfully',
      await this.getDetail(id),
    );
  }

  /**
   * PATCH /:id: DRAFT only. Merged with the saved expense, then checked like
   * a create:
   *  - a new vehicleId brings its branch and (driverId not sent) its driver;
   *  - a new type clears the fields it can't have (liters, nextService...)
   *    unless they are sent (then the "must be empty" 400);
   *  - sending cashAccountId clears supplierId and the other way round,
   *    unless both are sent.
   */
  async update(id: string, dto: UpdateVehicleExpenseDto, authUser: AuthUser) {
    const current = await this.getActive(id, authUser);
    if (current.status !== DocumentStatus.DRAFT) {
      throw await this.refuse(id, authUser, 'DRAFT', 'edited');
    }
    const vehicle = await this.vehicleInScope(
      dto.vehicleId ?? current.vehicleId,
      authUser,
    );
    const type = dto.type ?? current.type;
    /** The saved value, or null when the (new) type can't have this field. */
    const kept = <F extends TypedField>(field: F) =>
      type === ONLY_ON[field] ? current[field] : null;
    const input: ExpenseInput = {
      expenseDate: dto.expenseDate
        ? toDate(dto.expenseDate)
        : current.expenseDate,
      vehicleId: vehicle.id,
      branchId: vehicle.branchId,
      driverId:
        dto.driverId !== undefined
          ? dto.driverId
          : vehicle.id !== current.vehicleId
            ? vehicle.driverId
            : current.driverId,
      type,
      amount:
        dto.amount !== undefined
          ? new Prisma.Decimal(dto.amount)
          : current.amount,
      liters: dto.liters !== undefined ? decimal(dto.liters) : kept('liters'),
      odometer: dto.odometer !== undefined ? dto.odometer : current.odometer,
      nextServiceKm:
        dto.nextServiceKm !== undefined
          ? dto.nextServiceKm
          : kept('nextServiceKm'),
      nextServiceDate:
        dto.nextServiceDate === undefined
          ? kept('nextServiceDate')
          : dto.nextServiceDate
            ? toDate(dto.nextServiceDate)
            : null,
      cashAccountId:
        dto.cashAccountId !== undefined
          ? dto.cashAccountId
          : dto.supplierId
            ? null
            : current.cashAccountId,
      supplierId:
        dto.supplierId !== undefined
          ? dto.supplierId
          : dto.cashAccountId
            ? null
            : current.supplierId,
      reference:
        dto.reference !== undefined ? dto.reference : current.reference,
      notes: dto.notes !== undefined ? dto.notes : current.notes,
    };
    await this.assertExpense(this.prisma, input);
    await this.prisma.$transaction(async (tx) => {
      const before = await tx.vehicleExpense.findUniqueOrThrow({
        where: { id },
      });
      // Re-check DRAFT INSIDE the transaction (claims the row).
      const claimed = await tx.vehicleExpense.updateMany({
        where: {
          id,
          deletedAt: null,
          status: DocumentStatus.DRAFT,
          ...branchWhere(authUser),
        },
        data: { ...this.columns(input), modifiedBy: authUser.sub },
      });
      if (claimed.count === 0) {
        throw await this.refuse(id, authUser, 'DRAFT', 'edited');
      }
      const after = await tx.vehicleExpense.findUniqueOrThrow({
        where: { id },
      });
      await this.audit.log(tx, {
        user: authUser,
        action: AuditAction.UPDATE,
        entityType: 'VehicleExpense',
        entityId: id,
        entityCode: after.code,
        branchId: after.branchId,
        changes: auditChanges(before, after),
      });
    });
    return ok('Vehicle expense updated successfully', await this.getDetail(id));
  }

  /** DELETE /:id: soft delete, DRAFT only (a POSTED expense is cancelled). */
  async remove(id: string, authUser: AuthUser) {
    const current = await this.getActive(id, authUser);
    await this.prisma.$transaction(async (tx) => {
      const deleted = await tx.vehicleExpense.updateMany({
        where: {
          id,
          deletedAt: null,
          status: DocumentStatus.DRAFT,
          ...branchWhere(authUser),
        },
        data: { deletedAt: new Date(), modifiedBy: authUser.sub },
      });
      if (deleted.count === 0) {
        throw await this.refuse(id, authUser, 'DRAFT', 'deleted');
      }
      await this.audit.log(tx, {
        user: authUser,
        action: AuditAction.DELETE,
        entityType: 'VehicleExpense',
        entityId: id,
        entityCode: current.code,
        branchId: current.branchId,
      });
    });
    return ok('Vehicle expense deleted successfully', null);
  }

  // ------------------------------------------------------------ post / cancel

  /**
   * POST /:id/post (ترحيل), ONE transaction:
   * 1. DRAFT -> POSTED with a conditional update (twice -> 409 INVALID_STATUS).
   * 2. The vehicle's row locked, before the entry takes its number (the lock
   *    order rule of lockVehicle(): the same order as the close of a day).
   * 3. Every rule checked again on the saved expense (the driver, the cash
   *    account or the supplier may have been deleted since the save).
   * 4. The journal entry (JournalService.recordDocument VX, POSTED, dated
   *    expenseDate) and its id saved on the expense (journalEntryId).
   * 5. The vehicle's odometer = the highest reading (when there is one).
   * Example: FUEL 650 from the cash box -> 5202 وقود العربيات debit 650
   * (vehicleId) / 1101 الخزنة credit 650.
   */
  async post(id: string, authUser: AuthUser) {
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.vehicleExpense.updateMany({
        where: {
          id,
          deletedAt: null,
          status: DocumentStatus.DRAFT,
          ...branchWhere(authUser),
        },
        data: {
          status: DocumentStatus.POSTED,
          postedBy: authUser.sub,
          postedDate: new Date(),
        },
      });
      if (claimed.count === 0) {
        throw await this.refuse(id, authUser, 'DRAFT', 'posted');
      }
      const expense = await tx.vehicleExpense.findUniqueOrThrow({
        where: { id },
      });
      await lockVehicle(tx, expense.vehicleId);
      await assertExists(tx.vehicle, 'vehicleId', expense.vehicleId);
      await this.assertExpense(tx, expense);
      const entry = await this.journal.recordDocument(
        tx,
        'VX',
        id,
        authUser.sub,
      );
      await tx.vehicleExpense.update({
        where: { id },
        data: { journalEntryId: entry?.id ?? null },
      });
      if (expense.odometer !== null) {
        await tx.$executeRaw`
          UPDATE "Vehicle"
          SET "currentOdometer" = GREATEST("currentOdometer", ${expense.odometer}::int)
          WHERE "id" = ${expense.vehicleId}`;
      }
      await this.audit.log(tx, {
        user: authUser,
        action: AuditAction.POST,
        entityType: 'VehicleExpense',
        entityId: id,
        entityCode: expense.code,
        branchId: expense.branchId,
      });
    });
    return ok('Vehicle expense posted successfully', await this.getDetail(id));
  }

  /**
   * POST /:id/cancel (إلغاء), ONE transaction: POSTED -> CANCELLED (not
   * POSTED -> 409), the vehicle's row locked (lock order, as in post), then
   * its entry is reversed (same date, the original becomes CANCELLED). The odometer never goes back (decision 17).
   */
  async cancel(id: string, authUser: AuthUser) {
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.vehicleExpense.updateMany({
        where: {
          id,
          deletedAt: null,
          status: DocumentStatus.POSTED,
          ...branchWhere(authUser),
        },
        data: {
          status: DocumentStatus.CANCELLED,
          cancelledBy: authUser.sub,
          cancelledDate: new Date(),
        },
      });
      if (claimed.count === 0) {
        throw await this.refuse(id, authUser, 'POSTED', 'cancelled');
      }
      const expense = await tx.vehicleExpense.findUniqueOrThrow({
        where: { id },
        select: { code: true, branchId: true, vehicleId: true },
      });
      await lockVehicle(tx, expense.vehicleId);
      await this.journal.reverseDocument(tx, 'VX', id, authUser.sub);
      await this.audit.log(tx, {
        user: authUser,
        action: AuditAction.CANCEL,
        entityType: 'VehicleExpense',
        entityId: id,
        entityCode: expense.code,
        branchId: expense.branchId,
      });
    });
    return ok(
      'Vehicle expense cancelled successfully',
      await this.getDetail(id),
    );
  }
}
