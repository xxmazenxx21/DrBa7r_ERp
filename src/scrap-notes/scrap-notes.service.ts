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
  ScrapReason,
  StockMovementType,
} from '../../generated/prisma/enums.js';
import { NumberingService } from '../numbering/numbering.service';
import { ProductUnitsService } from '../product-units/product-units.service';
import { StockService } from '../stock/stock.service';
import { JournalService } from '../journal/journal.service';
import { AuditService } from '../audit/audit.service';
import { auditChangesWithLines } from '../audit/audit-changes';
import type { AuthUser } from '../guards/auth.guard';
import {
  assertWarehouseInScope,
  branchWhere,
} from '../utils/permissions/branch-scope';
import { ok } from '../utils/response/response';
import { ErrorCode, errorBody } from '../utils/errors/error-codes';
import { assertExists } from '../utils/exists/assert-exists';
import { pageArgs, paginated } from '../utils/pagination/pagination';
import type { DecimalInput } from '../utils/document/document-totals';
import {
  dateFilter,
  inLine,
  invalidStatus,
  toDate,
} from '../utils/document/document-lines';
import { CreateScrapNoteDto } from './dto/create-scrap-note.dto';
import { UpdateScrapNoteDto } from './dto/update-scrap-note.dto';
import { ScrapNoteQueryDto } from './dto/scrap-note-query.dto';

type Tx = Prisma.TransactionClient;
const q4 = (v: Prisma.Decimal) =>
  v.toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);

interface ScrapLineInput {
  productId: string;
  itemUnitId: string;
  quantity: DecimalInput;
  reason: ScrapReason;
  supplierId?: string | null;
  notes?: string | null;
}

/** A whole note (after merging a PATCH with the saved one). */
interface ScrapInput {
  scrapDate: Date;
  warehouseId: string;
  notes: string | null;
  lines: ScrapLineInput[];
}

const code3 = { select: { id: true, code: true, name: true } };
const listInclude = {
  branch: code3,
  warehouse: { select: { id: true, name: true, isDamaged: true } },
  journalEntry: { select: { id: true, code: true } },
  _count: { select: { lines: true } },
} satisfies Prisma.ScrapNoteInclude;

const username = { select: { id: true, username: true } };
const detailInclude = {
  ...listInclude,
  lines: {
    include: { product: code3, itemUnit: code3, supplier: code3 },
    orderBy: { id: 'asc' },
  },
  createdByUser: username,
  modifiedByUser: username,
  postedByUser: username,
  cancelledByUser: username,
} satisfies Prisma.ScrapNoteInclude;

/**
 * إذن هالك SW (Week 8 Task 2): goods that leave a warehouse for good (broken,
 * expired ...), each line with its reason and, optionally, the supplier
 * responsible for it (for the reports: his balance doesn't change).
 * DRAFT -> POSTED -> CANCELLED, every status change ONE conditional updateMany
 * (twice -> 409 INVALID_STATUS). Posting takes the goods out at the
 * warehouse's average cost (StockService.stockOut SCRAP) and writes the entry
 * (JournalService 'SW': 5103 debit / 1104 credit); cancelling puts them back
 * at the SAME cost and reverses the entry. Any warehouse, the damaged-goods
 * one included. Branch scope by branchId = the warehouse's branch.
 */
@Injectable()
export class ScrapNotesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly numbering: NumberingService,
    private readonly productUnits: ProductUnitsService,
    private readonly stock: StockService,
    private readonly journal: JournalService,
    private readonly audit: AuditService,
  ) {}

  // ------------------------------------------------------------ helpers

  /** The active note in the user's branch scope, or 404. */
  private async getActive(id: string, user: AuthUser) {
    const note = await this.prisma.scrapNote.findFirst({
      where: { id, deletedAt: null, ...branchWhere(user) },
      include: { lines: { orderBy: { id: 'asc' } } },
    });
    if (!note) {
      throw new NotFoundException(`Scrap note with id ${id} not found`);
    }
    return note;
  }

  private getDetail(id: string) {
    return this.prisma.scrapNote.findUniqueOrThrow({
      where: { id },
      include: detailInclude,
    });
  }

  /** 409 "only a DRAFT scrap note can be ..." / 404 when it isn't there (any more). */
  private async refuse(
    id: string,
    user: AuthUser,
    needed: string,
    action: string,
  ) {
    const current = await this.getActive(id, user);
    return invalidStatus(
      `This scrap note is ${current.status}: only a ${needed} scrap note can be ${action}`,
    );
  }

  /** A line's product must be an active STOCK product. */
  private async assertStockProduct(db: Tx, productId: string) {
    await assertExists(db.product, 'productId', productId);
    await this.stock.assertNotService(db, productId);
  }

  /**
   * Checks a whole note and computes what to save (create + update):
   *  - warehouseId: in the user's scope (403), active (400 DOES_NOT_EXIST);
   *    branchId = its branch
   *  - each line (errors on lines.N.<field>): an active STOCK product, not
   *    repeated in the note; a unit of that product; supplierId active when
   *    sent; baseQuantity = quantity x factor
   */
  private async build(input: ScrapInput, user: AuthUser) {
    await assertWarehouseInScope(
      this.prisma,
      user,
      input.warehouseId,
      'warehouseId',
    );
    const warehouse = await assertExists(
      this.prisma.inventory,
      'warehouseId',
      input.warehouseId,
    );
    const seen = new Set<string>();
    const lineRows: Prisma.ScrapNoteLineCreateWithoutScrapNoteInput[] = [];
    for (const [i, line] of input.lines.entries()) {
      await inLine(i, async () => {
        await this.assertStockProduct(this.prisma, line.productId);
        if (seen.has(line.productId)) {
          throw new BadRequestException(
            errorBody(
              400,
              'This product is already on another line of the scrap note',
              ErrorCode.BAD_REQUEST,
              'productId',
            ),
          );
        }
        seen.add(line.productId);
        const unitFactor = await this.productUnits.getUnitFactor(
          line.productId,
          line.itemUnitId,
        );
        if (line.supplierId) {
          await assertExists(
            this.prisma.supplier,
            'supplierId',
            line.supplierId,
          );
        }
        const quantity = new Prisma.Decimal(line.quantity);
        lineRows.push({
          product: { connect: { id: line.productId } },
          itemUnit: { connect: { id: line.itemUnitId } },
          quantity,
          baseQuantity: q4(quantity.mul(unitFactor)),
          reason: line.reason,
          ...(line.supplierId && {
            supplier: { connect: { id: line.supplierId } },
          }),
          notes: line.notes ?? null,
        });
      });
    }
    return {
      header: {
        scrapDate: input.scrapDate,
        warehouseId: input.warehouseId,
        branchId: warehouse.branchId,
        notes: input.notes,
      },
      lineRows,
    };
  }

  // ------------------------------------------------------------ CRUD

  /** POST: a new DRAFT (no stock effect), number SW-<year of scrapDate>-NNNNNN. */
  async create(dto: CreateScrapNoteDto, user: AuthUser) {
    const { header, lineRows } = await this.build(
      {
        scrapDate: toDate(dto.scrapDate),
        warehouseId: dto.warehouseId,
        notes: dto.notes ?? null,
        lines: dto.lines,
      },
      user,
    );
    const { id } = await this.prisma.$transaction(async (tx) => {
      const code = await this.numbering.next(tx, 'SW', header.scrapDate);
      const created = await tx.scrapNote.create({
        data: {
          ...header,
          code,
          createdBy: user.sub,
          lines: { create: lineRows },
        },
        select: { id: true, code: true, branchId: true },
      });
      await this.audit.log(tx, {
        user,
        action: AuditAction.CREATE,
        entityType: 'ScrapNote',
        entityId: created.id,
        entityCode: created.code,
        branchId: created.branchId,
      });
      return created;
    });
    return ok('Scrap note created successfully', await this.getDetail(id));
  }

  /** GET: filters, newest first, paginated. */
  async findAll(query: ScrapNoteQueryDto, user: AuthUser) {
    const onLine = {
      productId: query.productId,
      reason: query.reason,
      supplierId: query.supplierId,
    };
    const where: Prisma.ScrapNoteWhereInput = {
      deletedAt: null,
      status: query.status,
      branchId: query.branchId,
      warehouseId: query.warehouseId,
      scrapDate: dateFilter(query.dateFrom, query.dateTo),
      AND: [branchWhere(user)],
      // one line that matches all of the three
      ...(Object.values(onLine).some((v) => v !== undefined) && {
        lines: { some: onLine },
      }),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.scrapNote.findMany({
        where,
        include: listInclude,
        orderBy: [{ scrapDate: 'desc' }, { createdDate: 'desc' }],
        ...pageArgs(query),
      }),
      this.prisma.scrapNote.count({ where }),
    ]);
    return ok(
      'Scrap notes returned successfully',
      paginated(items, total, query),
    );
  }

  /** GET /:id: header + lines + branch, warehouse, journalEntry, the users. */
  async findOne(id: string, user: AuthUser) {
    await this.getActive(id, user);
    return ok('Scrap note returned successfully', await this.getDetail(id));
  }

  /**
   * PATCH /:id: DRAFT only. Merged with the saved note, then checked like a
   * create. "lines", when sent, REPLACES all lines.
   */
  async update(id: string, dto: UpdateScrapNoteDto, user: AuthUser) {
    const current = await this.getActive(id, user);
    if (current.status !== DocumentStatus.DRAFT) {
      throw await this.refuse(id, user, 'DRAFT', 'edited');
    }
    const { header, lineRows } = await this.build(
      {
        scrapDate: dto.scrapDate ? toDate(dto.scrapDate) : current.scrapDate,
        warehouseId: dto.warehouseId ?? current.warehouseId,
        notes: dto.notes !== undefined ? dto.notes : current.notes,
        lines: dto.lines ?? current.lines,
      },
      user,
    );
    await this.prisma.$transaction(async (tx) => {
      // Re-check DRAFT INSIDE the transaction (claims the row).
      const claimed = await tx.scrapNote.updateMany({
        where: {
          id,
          deletedAt: null,
          status: DocumentStatus.DRAFT,
          ...branchWhere(user),
        },
        data: { modifiedBy: user.sub },
      });
      if (claimed.count === 0) {
        throw await this.refuse(id, user, 'DRAFT', 'edited');
      }
      const before = await tx.scrapNote.findUniqueOrThrow({
        where: { id },
        include: { _count: { select: { lines: true } } },
      });
      const after = await tx.scrapNote.update({
        where: { id },
        data: { ...header, lines: { deleteMany: {}, create: lineRows } },
      });
      await this.audit.log(tx, {
        user,
        action: AuditAction.UPDATE,
        entityType: 'ScrapNote',
        entityId: id,
        entityCode: after.code,
        branchId: after.branchId,
        changes: auditChangesWithLines(
          before,
          after,
          before._count.lines,
          lineRows.length,
        ),
      });
    });
    return ok('Scrap note updated successfully', await this.getDetail(id));
  }

  /** DELETE /:id: soft delete, DRAFT only (a POSTED note is cancelled). */
  async remove(id: string, user: AuthUser) {
    const current = await this.getActive(id, user);
    await this.prisma.$transaction(async (tx) => {
      const deleted = await tx.scrapNote.updateMany({
        where: {
          id,
          deletedAt: null,
          status: DocumentStatus.DRAFT,
          ...branchWhere(user),
        },
        data: { deletedAt: new Date(), modifiedBy: user.sub },
      });
      if (deleted.count === 0) {
        throw await this.refuse(id, user, 'DRAFT', 'deleted');
      }
      await this.audit.log(tx, {
        user,
        action: AuditAction.DELETE,
        entityType: 'ScrapNote',
        entityId: id,
        entityCode: current.code,
        branchId: current.branchId,
      });
    });
    return ok('Scrap note deleted successfully', null);
  }

  // ------------------------------------------------------------ post / cancel

  /**
   * POST /:id/post (ترحيل), ONE transaction:
   * 1. DRAFT -> POSTED with a conditional update (twice -> 409 INVALID_STATUS).
   * 2. Each line, sorted by productId (the same lock order everywhere):
   *    StockService.stockOut (SCRAP) at the warehouse's CURRENT average. Not
   *    enough -> 400 INSUFFICIENT_STOCK lines.N.quantity (nothing changes).
   *    Saved on the line: unitCost = the average of ONE piece, totalCost = the
   *    movement's value.
   * 3. The journal entry (JournalService 'SW', dated scrapDate): 5103 debit /
   *    1104 credit, and its id saved on the note. Cost 0 -> no entry.
   * Example (W8-18): 2 brushes at 10.6818 -> 5103 debit 21.36.
   */
  async post(id: string, user: AuthUser) {
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.scrapNote.updateMany({
        where: {
          id,
          deletedAt: null,
          status: DocumentStatus.DRAFT,
          ...branchWhere(user),
        },
        data: {
          status: DocumentStatus.POSTED,
          postedBy: user.sub,
          postedDate: new Date(),
        },
      });
      if (claimed.count === 0) {
        throw await this.refuse(id, user, 'DRAFT', 'posted');
      }
      const note = await tx.scrapNote.findUniqueOrThrow({
        where: { id },
        include: { lines: { orderBy: { id: 'asc' } } },
      });
      await assertExists(tx.inventory, 'warehouseId', note.warehouseId);

      const ordered = note.lines
        .map((line, index) => ({ line, index }))
        .sort((a, b) => a.line.productId.localeCompare(b.line.productId));
      for (const { line, index } of ordered) {
        await inLine(index, async () => {
          await this.assertStockProduct(tx, line.productId);
          const { movement } = await this.stock.stockOut(tx, {
            productId: line.productId,
            warehouseId: note.warehouseId,
            quantity: line.baseQuantity,
            type: StockMovementType.SCRAP,
            userId: user.sub,
            sourceType: 'SW',
            sourceId: note.id,
            sourceLineId: line.id,
            sourceCode: note.code,
          });
          await tx.scrapNoteLine.update({
            where: { id: line.id },
            data: {
              unitCost: movement!.unitCost,
              totalCost: movement!.totalCost.negated(),
            },
          });
        });
      }
      const entry = await this.journal.recordDocument(tx, 'SW', id, user.sub);
      await tx.scrapNote.update({
        where: { id },
        data: { journalEntryId: entry?.id ?? null },
      });
      await this.audit.log(tx, {
        user,
        action: AuditAction.POST,
        entityType: 'ScrapNote',
        entityId: id,
        entityCode: note.code,
        branchId: note.branchId,
      });
    });
    return ok('Scrap note posted successfully', await this.getDetail(id));
  }

  /**
   * POST /:id/cancel (إلغاء), ONE transaction: POSTED -> CANCELLED (not POSTED
   * -> 409); every SCRAP movement comes back with StockService.stockIn
   * (SCRAP_CANCEL) at the SAME unit cost; then the entry is reversed. The
   * lines keep their costs, journalEntryId keeps the original entry.
   */
  async cancel(id: string, user: AuthUser) {
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.scrapNote.updateMany({
        where: {
          id,
          deletedAt: null,
          status: DocumentStatus.POSTED,
          ...branchWhere(user),
        },
        data: {
          status: DocumentStatus.CANCELLED,
          cancelledBy: user.sub,
          cancelledDate: new Date(),
        },
      });
      if (claimed.count === 0) {
        throw await this.refuse(id, user, 'POSTED', 'cancelled');
      }
      const note = await tx.scrapNote.findUniqueOrThrow({
        where: { id },
        include: { lines: { select: { id: true }, orderBy: { id: 'asc' } } },
      });
      const movements = await tx.stockMovement.findMany({
        where: {
          sourceType: 'SW',
          sourceId: id,
          type: StockMovementType.SCRAP,
        },
        orderBy: [{ productId: 'asc' }, { id: 'asc' }],
      });
      for (const movement of movements) {
        const index = note.lines.findIndex(
          (l) => l.id === movement.sourceLineId,
        );
        await inLine(index, () =>
          this.stock.stockIn(tx, {
            productId: movement.productId,
            warehouseId: movement.warehouseId,
            quantity: movement.quantity.negated(), // SCRAP is negative
            unitCost: movement.unitCost, // the cost it left with
            type: StockMovementType.SCRAP_CANCEL,
            userId: user.sub,
            sourceType: 'SW',
            sourceId: note.id,
            sourceLineId: movement.sourceLineId ?? undefined,
            sourceCode: note.code,
          }),
        );
      }
      await this.journal.reverseDocument(tx, 'SW', id, user.sub);
      await this.audit.log(tx, {
        user,
        action: AuditAction.CANCEL,
        entityType: 'ScrapNote',
        entityId: id,
        entityCode: note.code,
        branchId: note.branchId,
      });
    });
    return ok('Scrap note cancelled successfully', await this.getDetail(id));
  }
}
