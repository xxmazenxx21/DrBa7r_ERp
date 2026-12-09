import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '../../generated/prisma/client.js';
import { AuditAction, DocumentStatus } from '../../generated/prisma/enums.js';
import { AccountsService } from '../accounts/accounts.service';
import { AuditService } from '../audit/audit.service';
import { auditChanges } from '../audit/audit-changes';
import { leafBalance, money } from '../journal/balances';
import { generateUniqueCode } from '../utils/code-generator/code.generator';
import { assertNotBefore, toDate } from '../utils/document/document-lines';
import { ErrorCode, errorBody } from '../utils/errors/error-codes';
import { assertExists } from '../utils/exists/assert-exists';
import {
  assertBranchInScope,
  branchWhere,
} from '../utils/permissions/branch-scope';
import { ok } from '../utils/response/response';
import { assertNotUsedByDeleted } from '../utils/unique/deleted-unique';
import type { AuthUser } from '../guards/auth.guard';
import { CreateVehicleDto } from './dto/create-vehicle.dto';
import { UpdateVehicleDto } from './dto/update-vehicle.dto';
import { VehicleQueryDto } from './dto/vehicle-query.dto';
import { CreateVehicleDocumentDto } from './dto/create-vehicle-document.dto';
import { UpdateVehicleDocumentDto } from './dto/update-vehicle-document.dto';

type Tx = Prisma.TransactionClient;

/** 400 BAD_REQUEST on `field`. */
const badRequest = (message: string, field: string) =>
  new BadRequestException(
    errorBody(400, message, ErrorCode.BAD_REQUEST, field),
  );

/** The names the server gives the vehicle's warehouse and custody account. */
const warehouseName = (plate: string) => `عربية ${plate}`;
const custodyName = (plate: string) => `عهدة عربية ${plate}`;
const WAREHOUSE_ADDRESS = 'عربية متنقلة';

const DRIVER_BRANCH = "The driver must work in the vehicle's branch";
const HAS_ACTIVITY =
  'The vehicle has activity: set its status to INACTIVE instead';

/** What every vehicle answer carries (list, create, update). */
const vehicleInclude = {
  branch: { select: { id: true, code: true, name: true } },
  driver: {
    select: {
      id: true,
      code: true,
      fullName: true,
      drivingLicenseNumber: true,
      drivingLicenseExpiry: true,
    },
  },
  warehouse: { select: { id: true, name: true, branchId: true } },
  custodyAccount: { select: { id: true, code: true, name: true } },
} satisfies Prisma.VehicleInclude;

const user = { select: { id: true, username: true } };

/** The documents of a vehicle: active ones, the next to expire first. */
const documentsOf = {
  where: { deletedAt: null },
  orderBy: [{ expiryDate: 'asc' }, { createdAt: 'asc' }],
} satisfies Prisma.Vehicle$documentsArgs;

/**
 * العربيات (Week 7 Task 1). A vehicle = a moving warehouse + a small cash box
 * with the driver: POST makes, in ONE transaction under the chart lock
 * (AccountsService.lockedTransaction), the warehouse "عربية <plate>" + the
 * custody account "عهدة عربية <plate>" under acc-1106 (createVehicleCustody)
 * + the vehicle. Nobody creates or deletes those two alone (rule 1 of the
 * week; the protections live in the inventory / accounts / branch modules).
 * Branch scope like a document (branch-scope.ts): a list shows the user's
 * branch, another branch's vehicle is 404, creating / moving one into another
 * branch is 403 field branchId. Every write ends with ONE AuditService.log in
 * its transaction.
 */
@Injectable()
export class VehiclesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accounts: AccountsService,
    private readonly audit: AuditService,
  ) {}

  // ------------------------------------------------------------ helpers

  /** The active vehicle in the user's branch scope, or 404 (same answer). */
  private async getActive(
    id: string,
    authUser: AuthUser,
    db: Tx = this.prisma,
  ) {
    const vehicle = await db.vehicle.findFirst({
      where: { id, deletedAt: null, ...branchWhere(authUser) },
    });
    if (!vehicle) {
      throw new NotFoundException(`Vehicle with id ${id} not found`);
    }
    return vehicle;
  }

  /**
   * The driver must be an active employee (400 DOES_NOT_EXIST driverId) of
   * the vehicle's branch (400 BAD_REQUEST driverId).
   */
  private async assertDriver(tx: Tx, driverId: string, branchId: string) {
    const driver = await assertExists(tx.employee, 'driverId', driverId);
    if (driver.branchId !== branchId) {
      throw badRequest(DRIVER_BRANCH, 'driverId');
    }
  }

  /** The custody balance (عهدة العربية): from the journal, never stored. */
  private async custodyBalance(db: Tx, custodyAccountId: string) {
    const account = await db.account.findUniqueOrThrow({
      where: { id: custodyAccountId },
      select: { id: true, type: true },
    });
    return leafBalance(db, account);
  }

  /** The vehicle with its relations, for create / update answers. */
  private withRelations(db: Tx, id: string) {
    return db.vehicle.findUniqueOrThrow({
      where: { id },
      include: vehicleInclude,
    });
  }

  // ------------------------------------------------------------ vehicles

  /**
   * POST /vehicles. Inside the chart lock (it adds an account):
   * scope + branch + plate + driver checks, then 1. the warehouse, 2. the
   * custody account (createVehicleCustody: next code under acc-1106, isCash),
   * 3. the vehicle (code VEH-123456), and ONE audit line CREATE.
   * An active plate -> the P2002 filter (409 "plateNumber already exists"),
   * a deleted one -> 409 BELONGS_TO_DELETED.
   */
  async create(dto: CreateVehicleDto, authUser: AuthUser) {
    const vehicle = await this.accounts.lockedTransaction(async (tx) => {
      assertBranchInScope(authUser, dto.branchId);
      const branch = await assertExists(tx.branch, 'branchId', dto.branchId);
      await assertNotUsedByDeleted(tx.vehicle, 'vehicle', {
        plateNumber: dto.plateNumber,
      });
      if (dto.driverId) await this.assertDriver(tx, dto.driverId, branch.id);

      const warehouse = await tx.inventory.create({
        data: {
          name: warehouseName(dto.plateNumber),
          branchId: branch.id,
          address: WAREHOUSE_ADDRESS,
        },
      });
      const custody = await this.accounts.createVehicleCustody(
        tx,
        custodyName(dto.plateNumber),
      );
      const created = await tx.vehicle.create({
        data: {
          code: await generateUniqueCode(tx.vehicle, 'VEH'),
          plateNumber: dto.plateNumber,
          name: dto.name,
          brand: dto.brand,
          model: dto.model,
          year: dto.year,
          capacityKg: dto.capacityKg,
          branchId: branch.id,
          driverId: dto.driverId,
          status: dto.status,
          currentOdometer: dto.currentOdometer,
          purchaseDate: dto.purchaseDate ? toDate(dto.purchaseDate) : null,
          purchasePrice: dto.purchasePrice,
          notes: dto.notes,
          warehouseId: warehouse.id,
          custodyAccountId: custody.id,
          createdBy: authUser.sub,
        },
      });
      await this.audit.log(tx, {
        user: authUser,
        action: AuditAction.CREATE,
        entityType: 'Vehicle',
        entityId: created.id,
        entityCode: created.code,
        branchId: created.branchId,
      });
      return this.withRelations(tx, created.id);
    });
    return ok('Vehicle created successfully', vehicle);
  }

  /** GET /vehicles: a plain list (dropdowns), by plate number. */
  async findAll(query: VehicleQueryDto, authUser: AuthUser) {
    const where: Prisma.VehicleWhereInput = {
      deletedAt: null,
      // the scope and the ?branchId filter together: another branch -> []
      AND: [
        branchWhere(authUser),
        ...(query.branchId ? [{ branchId: query.branchId }] : []),
      ],
      ...(query.status && { status: query.status }),
      ...(query.driverId && { driverId: query.driverId }),
      ...(query.search && {
        OR: [
          { plateNumber: { contains: query.search, mode: 'insensitive' } },
          { name: { contains: query.search, mode: 'insensitive' } },
          { code: { contains: query.search, mode: 'insensitive' } },
        ],
      }),
    };
    const vehicles = await this.prisma.vehicle.findMany({
      where,
      include: vehicleInclude,
      orderBy: [{ plateNumber: 'asc' }, { id: 'asc' }],
    });
    return ok('Vehicles returned successfully', vehicles);
  }

  /**
   * GET /vehicles/:id: the vehicle + driver + documents (next to expire
   * first) + stock (its warehouse's rows with quantity > 0, by product code;
   * costPrice is a cost key, hidden without cost.view) + custodyBalance
   * ("0.00", from the journal: balances.ts, never stored).
   */
  async findOne(id: string, authUser: AuthUser) {
    const current = await this.getActive(id, authUser);
    const vehicle = await this.prisma.vehicle.findUniqueOrThrow({
      where: { id },
      include: {
        ...vehicleInclude,
        documents: documentsOf,
        createdByUser: user,
        modifiedByUser: user,
      },
    });
    const stock = await this.prisma.productInventory.findMany({
      where: {
        inventoryId: current.warehouseId,
        deletedAt: null,
        quantity: { gt: 0 },
      },
      select: {
        id: true,
        productId: true,
        quantity: true,
        costPrice: true,
        product: {
          select: {
            id: true,
            code: true,
            name: true,
            primaryItemUnit: { select: { id: true, name: true } },
          },
        },
      },
      orderBy: { product: { code: 'asc' } },
    });
    const balance = await this.custodyBalance(
      this.prisma,
      current.custodyAccountId,
    );
    return ok('Vehicle returned successfully', {
      ...vehicle,
      stock,
      custodyBalance: money(balance),
    });
  }

  /**
   * PATCH /vehicles/:id: every field but the code, the warehouse and the
   * custody (inside the chart lock: it may rename the custody account).
   *  - plateNumber -> the warehouse and the custody get the new name too;
   *  - branchId -> only when the vehicle's stock, its custody balance are 0
   *    and it has no open (DRAFT) day; the warehouse moves with it;
   *  - driverId null -> no driver; the final driver must work in the final
   *    branch;
   *  - currentOdometer: a correction by hand (the audit line keeps who).
   */
  async update(id: string, dto: UpdateVehicleDto, authUser: AuthUser) {
    const vehicle = await this.accounts.lockedTransaction(async (tx) => {
      const before = await this.getActive(id, authUser, tx);
      const branchId = dto.branchId ?? before.branchId;
      const movesBranch = branchId !== before.branchId;

      if (movesBranch) {
        assertBranchInScope(authUser, branchId);
        await assertExists(tx.branch, 'branchId', branchId);
        // Serializes with a stock transfer of this warehouse (same lock).
        await tx.$queryRaw`
          SELECT id FROM "Inventory" WHERE id = ${before.warehouseId}
          FOR NO KEY UPDATE`;
        const stocked = await tx.productInventory.count({
          where: {
            inventoryId: before.warehouseId,
            deletedAt: null,
            quantity: { not: 0 },
          },
        });
        if (stocked > 0) {
          throw badRequest(
            `The vehicle still has stock (${stocked} item(s)): unload it before changing the branch`,
            'branchId',
          );
        }
        const balance = await this.custodyBalance(tx, before.custodyAccountId);
        if (!balance.isZero()) {
          throw badRequest(
            `The vehicle's custody balance is ${money(balance)}: settle it before changing the branch`,
            'branchId',
          );
        }
        const openDays = await tx.vehicleDay.count({
          where: {
            vehicleId: id,
            deletedAt: null,
            status: DocumentStatus.DRAFT,
          },
        });
        if (openDays > 0) {
          throw badRequest(
            'The vehicle has an open day: close or delete it before changing the branch',
            'branchId',
          );
        }
      }

      const driverId =
        dto.driverId === undefined ? before.driverId : dto.driverId;
      if (driverId && (movesBranch || driverId !== before.driverId)) {
        await this.assertDriver(tx, driverId, branchId);
      }

      const plateNumber = dto.plateNumber ?? before.plateNumber;
      const renames = plateNumber !== before.plateNumber;
      if (renames) {
        await assertNotUsedByDeleted(
          tx.vehicle,
          'vehicle',
          { plateNumber },
          id,
        );
      }
      if (renames || movesBranch) {
        await tx.inventory.update({
          where: { id: before.warehouseId },
          data: {
            name: warehouseName(plateNumber),
            branchId,
          },
        });
      }
      if (renames) {
        await tx.account.update({
          where: { id: before.custodyAccountId },
          data: { name: custodyName(plateNumber) },
        });
      }

      const after = await tx.vehicle.update({
        where: { id },
        data: {
          plateNumber: dto.plateNumber,
          name: dto.name,
          brand: dto.brand,
          model: dto.model,
          year: dto.year,
          capacityKg: dto.capacityKg,
          branchId: dto.branchId,
          driverId: dto.driverId,
          status: dto.status,
          currentOdometer: dto.currentOdometer,
          // null clears the date, undefined leaves it unchanged
          purchaseDate: dto.purchaseDate
            ? toDate(dto.purchaseDate)
            : dto.purchaseDate,
          purchasePrice: dto.purchasePrice,
          notes: dto.notes,
          modifiedBy: authUser.sub,
        },
      });
      await this.audit.log(tx, {
        user: authUser,
        action: AuditAction.UPDATE,
        entityType: 'Vehicle',
        entityId: id,
        entityCode: after.code,
        branchId: after.branchId,
        changes: auditChanges(before, after),
      });
      return this.withRelations(tx, id);
    });
    return ok('Vehicle updated successfully', vehicle);
  }

  /**
   * DELETE /vehicles/:id (soft), only when the vehicle never did anything:
   * no stock movement in its warehouse, no journal line on its custody or
   * with its vehicleId (a deleted manual draft doesn't count), no expense and
   * no day that is not deleted. Then the vehicle, its warehouse, its custody
   * account and its documents get the same deletedAt (acc-1106 stays a group).
   * Else 400 BAD_REQUEST field id: set it INACTIVE instead.
   */
  async remove(id: string, authUser: AuthUser) {
    await this.accounts.lockedTransaction(async (tx) => {
      const vehicle = await this.getActive(id, authUser, tx);
      const movements = await tx.stockMovement.count({
        where: { warehouseId: vehicle.warehouseId },
      });
      const lines = await tx.journalLine.count({
        where: {
          OR: [{ accountId: vehicle.custodyAccountId }, { vehicleId: id }],
          journalEntry: { deletedAt: null },
        },
      });
      const expenses = await tx.vehicleExpense.count({
        where: { vehicleId: id, deletedAt: null },
      });
      const days = await tx.vehicleDay.count({
        where: { vehicleId: id, deletedAt: null },
      });
      if (movements + lines + expenses + days > 0) {
        throw badRequest(HAS_ACTIVITY, 'id');
      }

      const deletedAt = new Date();
      await tx.vehicle.update({ where: { id }, data: { deletedAt } });
      await tx.inventory.update({
        where: { id: vehicle.warehouseId },
        data: { deletedAt },
      });
      await tx.account.update({
        where: { id: vehicle.custodyAccountId },
        data: { deletedAt },
      });
      await tx.vehicleDocument.updateMany({
        where: { vehicleId: id, deletedAt: null },
        data: { deletedAt },
      });
      await this.audit.log(tx, {
        user: authUser,
        action: AuditAction.DELETE,
        entityType: 'Vehicle',
        entityId: id,
        entityCode: vehicle.code,
        branchId: vehicle.branchId,
      });
    });
    return ok('Vehicle deleted successfully', null);
  }

  // ------------------------------------------------------------ documents

  /** The active document of a vehicle in the user's scope, or 404. */
  private async getDocument(id: string, authUser: AuthUser, db: Tx) {
    const document = await db.vehicleDocument.findFirst({
      where: {
        id,
        deletedAt: null,
        vehicle: { deletedAt: null, ...branchWhere(authUser) },
      },
      include: {
        vehicle: { select: { id: true, code: true, branchId: true } },
      },
    });
    if (!document) {
      throw new NotFoundException(`Vehicle document with id ${id} not found`);
    }
    return document;
  }

  /** POST /vehicles/:id/documents (the vehicle in scope, else 404). */
  async createDocument(
    vehicleId: string,
    dto: CreateVehicleDocumentDto,
    authUser: AuthUser,
  ) {
    const issueDate = dto.issueDate ? toDate(dto.issueDate) : null;
    const expiryDate = toDate(dto.expiryDate);
    if (issueDate) {
      assertNotBefore(expiryDate, issueDate, 'expiryDate', 'issueDate');
    }
    const document = await this.prisma.$transaction(async (tx) => {
      const vehicle = await this.getActive(vehicleId, authUser, tx);
      const created = await tx.vehicleDocument.create({
        data: {
          vehicleId,
          type: dto.type,
          number: dto.number,
          issueDate,
          expiryDate,
          notes: dto.notes,
        },
      });
      await this.audit.log(tx, {
        user: authUser,
        action: AuditAction.CREATE,
        entityType: 'VehicleDocument',
        entityId: created.id,
        entityCode: vehicle.code,
        branchId: vehicle.branchId,
      });
      return created;
    });
    return ok('Vehicle document created successfully', document);
  }

  /** GET /vehicles/:id/documents: next to expire first. */
  async findDocuments(vehicleId: string, authUser: AuthUser) {
    await this.getActive(vehicleId, authUser);
    const documents = await this.prisma.vehicleDocument.findMany({
      where: { vehicleId, ...documentsOf.where },
      orderBy: documentsOf.orderBy,
    });
    return ok('Vehicle documents returned successfully', documents);
  }

  /** PATCH /vehicle-documents/:id (a renewal = a new expiryDate). */
  async updateDocument(
    id: string,
    dto: UpdateVehicleDocumentDto,
    authUser: AuthUser,
  ) {
    const document = await this.prisma.$transaction(async (tx) => {
      const { vehicle, ...before } = await this.getDocument(id, authUser, tx);
      const issueDate =
        dto.issueDate === undefined
          ? before.issueDate
          : dto.issueDate && toDate(dto.issueDate);
      const expiryDate = dto.expiryDate
        ? toDate(dto.expiryDate)
        : before.expiryDate;
      if (issueDate) {
        assertNotBefore(expiryDate, issueDate, 'expiryDate', 'issueDate');
      }
      const after = await tx.vehicleDocument.update({
        where: { id },
        data: {
          type: dto.type,
          number: dto.number,
          issueDate,
          expiryDate,
          notes: dto.notes,
        },
      });
      await this.audit.log(tx, {
        user: authUser,
        action: AuditAction.UPDATE,
        entityType: 'VehicleDocument',
        entityId: id,
        entityCode: vehicle.code,
        branchId: vehicle.branchId,
        changes: auditChanges(before, after),
      });
      return after;
    });
    return ok('Vehicle document updated successfully', document);
  }

  /** DELETE /vehicle-documents/:id (soft). */
  async removeDocument(id: string, authUser: AuthUser) {
    await this.prisma.$transaction(async (tx) => {
      const document = await this.getDocument(id, authUser, tx);
      await tx.vehicleDocument.update({
        where: { id },
        data: { deletedAt: new Date() },
      });
      await this.audit.log(tx, {
        user: authUser,
        action: AuditAction.DELETE,
        entityType: 'VehicleDocument',
        entityId: id,
        entityCode: document.vehicle.code,
        branchId: document.vehicle.branchId,
      });
    });
    return ok('Vehicle document deleted successfully', null);
  }
}
