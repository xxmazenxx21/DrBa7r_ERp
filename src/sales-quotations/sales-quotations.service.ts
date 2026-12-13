import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '../../generated/prisma/client.js';
import { QuotationStatus } from '../../generated/prisma/enums.js';
import { NumberingService } from '../numbering/numbering.service';
import { ProductUnitsService } from '../product-units/product-units.service';
import { ok } from '../utils/response/response';
import { assertExists } from '../utils/exists/assert-exists';
import { pageArgs, paginated } from '../utils/pagination/pagination';
import { calcTotals, DecimalInput } from '../utils/document/document-totals';
import {
  assertNotBefore,
  assertWarehouseInBranch,
  dateFilter,
  headerDiscount,
  invalidStatus,
  resolveLines,
  ResolvedLine,
  toDate,
  todayDate,
} from '../utils/document/document-lines';
import { CreateSalesQuotationDto } from './dto/create-sales-quotation.dto';
import { UpdateSalesQuotationDto } from './dto/update-sales-quotation.dto';
import { UpdateQuotationStatusDto } from './dto/update-quotation-status.dto';
import { SalesQuotationQueryDto } from './dto/sales-quotation-query.dto';
import { SalesQuotationLineDto } from './dto/sales-quotation-line.dto';
import { ConvertToInvoiceDto } from './dto/convert-to-invoice.dto';
import { SalesInvoicesService } from '../sales-invoices/sales-invoices.service';
import { assertNotDamaged } from '../inventory/damaged-warehouse';
import type { AuthUser } from '../guards/auth.guard';
import {
  assertBranchInScope,
  branchWhere,
} from '../utils/permissions/branch-scope';
import { AuditService } from '../audit/audit.service';
import { auditChanges, auditChangesWithLines } from '../audit/audit-changes';
import { AuditAction } from '../../generated/prisma/enums.js';

const EDITABLE: QuotationStatus[] = [
  QuotationStatus.DRAFT,
  QuotationStatus.SENT,
];

/** Allowed status moves: new status -> the status it must come from. */
const STATUS_FROM: Record<UpdateQuotationStatusDto['status'], QuotationStatus> =
  {
    SENT: QuotationStatus.DRAFT,
    ACCEPTED: QuotationStatus.SENT,
    REJECTED: QuotationStatus.SENT,
  };

const listInclude = {
  customer: { select: { id: true, code: true, name: true } },
  branch: { select: { id: true, code: true, name: true } },
  warehouse: { select: { id: true, name: true } },
  _count: { select: { lines: true } },
} satisfies Prisma.SalesQuotationInclude;

const detailInclude = {
  customer: { select: { id: true, code: true, name: true } },
  branch: { select: { id: true, code: true, name: true } },
  warehouse: { select: { id: true, name: true } },
  createdByUser: { select: { id: true, username: true } },
  modifiedByUser: { select: { id: true, username: true } },
  lines: {
    include: {
      product: { select: { id: true, code: true, name: true, itemType: true } },
      itemUnit: { select: { id: true, code: true, name: true } },
    },
    orderBy: { id: 'asc' },
  },
} satisfies Prisma.SalesQuotationInclude;

/** Adds isExpired: validUntil has passed (compared with today's date). */
const withExpiry = <T extends { validUntil: Date | null }>(q: T) => ({
  ...q,
  isExpired: q.validUntil !== null && q.validUntil < todayDate(),
});

@Injectable()
export class SalesQuotationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly numbering: NumberingService,
    private readonly productUnits: ProductUnitsService,
    private readonly salesInvoices: SalesInvoicesService,
    private readonly audit: AuditService,
  ) {}

  /** The quotation, if it exists AND is in the user's branch scope (else 404). */
  private async getActive(id: string, user: AuthUser) {
    const quotation = await this.prisma.salesQuotation.findFirst({
      where: { id, deletedAt: null, ...branchWhere(user) },
      include: { lines: true },
    });
    if (!quotation) {
      throw new NotFoundException(`Sales quotation with id ${id} not found`);
    }
    return quotation;
  }

  private async getDetail(id: string) {
    const quotation = await this.prisma.salesQuotation.findFirstOrThrow({
      where: { id, deletedAt: null },
      include: detailInclude,
    });
    return withExpiry(quotation);
  }

  /** Lines from the request -> checked + priced (getUnitFactor + calcLine). */
  private resolve(lines: SalesQuotationLineDto[]) {
    return resolveLines(
      this.prisma,
      this.productUnits,
      lines.map((l) => ({ ...l, price: l.unitPrice })),
    );
  }

  /**
   * The rows to save for the lines. taxPercent = the header's rate (Week 9
   * Task 1: every line keeps its own rate; until Task 2 it is the header's).
   */
  private lineRows(
    lines: SalesQuotationLineDto[],
    resolved: ResolvedLine[],
    taxPercent: DecimalInput,
  ) {
    return lines.map((l, i) => ({
      productId: l.productId,
      itemUnitId: l.itemUnitId,
      unitFactor: resolved[i].unitFactor,
      quantity: l.quantity,
      unitPrice: l.unitPrice,
      discountPercent: l.discountPercent ?? null,
      discountValue: l.discountValue ?? null,
      lineTotal: resolved[i].lineTotal,
      taxPercent,
      notes: l.notes ?? null,
    }));
  }

  /**
   * Header totals with calcTotals. A discountPercent above 0 wins; otherwise
   * the fixed discountValue is used. Returns the values to save.
   */
  private totals(
    lineTotals: DecimalInput[],
    discountPercent: DecimalInput | null | undefined,
    discountValue: DecimalInput | null | undefined,
    taxPercent: DecimalInput | null | undefined,
  ) {
    const discount = headerDiscount(discountPercent, discountValue);
    const totals = calcTotals(
      lineTotals,
      discount.percent,
      discount.value,
      taxPercent,
    );
    return {
      ...totals,
      discountPercent: discount.percent ?? 0,
      taxPercent: taxPercent ?? 0,
    };
  }

  /**
   * POST /sales-quotations: a new DRAFT quotation with its lines.
   * Checks the customer, branch and warehouse, prices every line, computes
   * the totals, takes the next SQ number and saves header + lines in ONE
   * transaction.
   */
  async create(dto: CreateSalesQuotationDto, user: AuthUser) {
    const userId = user.sub;
    assertBranchInScope(user, dto.branchId);
    await assertExists(this.prisma.customer, 'customerId', dto.customerId);
    await assertExists(this.prisma.branch, 'branchId', dto.branchId);
    if (dto.warehouseId) {
      await assertWarehouseInBranch(this.prisma, dto.warehouseId, dto.branchId);
      await assertNotDamaged(this.prisma, dto.warehouseId);
    }
    const quotationDate = toDate(dto.quotationDate);
    const validUntil = dto.validUntil ? toDate(dto.validUntil) : null;
    assertNotBefore(validUntil, quotationDate, 'validUntil', 'quotationDate');

    const resolved = await this.resolve(dto.lines);
    const totals = this.totals(
      resolved.map((l) => l.lineTotal),
      dto.discountPercent,
      dto.discountValue,
      dto.taxPercent,
    );

    const { id } = await this.prisma.$transaction(async (tx) => {
      const code = await this.numbering.next(tx, 'SQ', quotationDate);
      const created = await tx.salesQuotation.create({
        data: {
          code,
          quotationDate,
          validUntil,
          customerId: dto.customerId,
          branchId: dto.branchId,
          warehouseId: dto.warehouseId ?? null,
          ...totals,
          notes: dto.notes ?? null,
          createdBy: userId,
          lines: {
            create: this.lineRows(dto.lines, resolved, totals.taxPercent),
          },
        },
        select: { id: true, code: true, branchId: true },
      });
      await this.audit.log(tx, {
        user,
        action: AuditAction.CREATE,
        entityType: 'SalesQuotation',
        entityId: created.id,
        entityCode: created.code,
        branchId: created.branchId,
      });
      return created;
    });
    return ok('Sales quotation created successfully', await this.getDetail(id));
  }

  /** GET /sales-quotations: filters + search, newest first, paginated. */
  async findAll(query: SalesQuotationQueryDto, user: AuthUser) {
    const search = query.search
      ? { contains: query.search, mode: 'insensitive' as const }
      : undefined;
    const where: Prisma.SalesQuotationWhereInput = {
      deletedAt: null,
      customerId: query.customerId,
      branchId: query.branchId,
      status: query.status,
      quotationDate: dateFilter(query.dateFrom, query.dateTo),
      AND: [branchWhere(user)],
      ...(search && {
        OR: [
          { code: search },
          { customer: { name: search } },
          { notes: search },
        ],
      }),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.salesQuotation.findMany({
        where,
        include: listInclude,
        orderBy: [{ quotationDate: 'desc' }, { createdDate: 'desc' }],
        ...pageArgs(query),
      }),
      this.prisma.salesQuotation.count({ where }),
    ]);
    return ok(
      'Sales quotations returned successfully',
      paginated(items.map(withExpiry), total, query),
    );
  }

  /** GET /sales-quotations/:id: header + lines (product, unit) + isExpired. */
  async findOne(id: string, user: AuthUser) {
    await this.getActive(id, user);
    return ok(
      'Sales quotation returned successfully',
      await this.getDetail(id),
    );
  }

  /**
   * PATCH /sales-quotations/:id: only while DRAFT or SENT (else 409
   * INVALID_STATUS). "lines", when sent, REPLACES all lines (old ones are
   * deleted: a quotation has no effect, so there is nothing to keep).
   * Totals are always computed again. Everything in one transaction.
   */
  async update(id: string, dto: UpdateSalesQuotationDto, user: AuthUser) {
    const userId = user.sub;
    const current = await this.getActive(id, user);
    if (dto.branchId !== undefined) assertBranchInScope(user, dto.branchId);
    if (!EDITABLE.includes(current.status)) {
      throw invalidStatus(
        `This quotation is ${current.status}: only DRAFT or SENT quotations can be edited`,
      );
    }

    const branchId = dto.branchId ?? current.branchId;
    const warehouseId =
      dto.warehouseId !== undefined ? dto.warehouseId : current.warehouseId;
    if (dto.customerId !== undefined) {
      await assertExists(this.prisma.customer, 'customerId', dto.customerId);
    }
    if (dto.branchId !== undefined) {
      await assertExists(this.prisma.branch, 'branchId', dto.branchId);
    }
    if (
      warehouseId &&
      (dto.warehouseId !== undefined || dto.branchId !== undefined)
    ) {
      await assertWarehouseInBranch(this.prisma, warehouseId, branchId);
      await assertNotDamaged(this.prisma, warehouseId);
    }
    const quotationDate = dto.quotationDate
      ? toDate(dto.quotationDate)
      : current.quotationDate;
    const validUntil =
      dto.validUntil === undefined
        ? current.validUntil
        : dto.validUntil === null
          ? null
          : toDate(dto.validUntil);
    assertNotBefore(validUntil, quotationDate, 'validUntil', 'quotationDate');

    const resolved = dto.lines ? await this.resolve(dto.lines) : null;
    const totals = this.totals(
      resolved
        ? resolved.map((l) => l.lineTotal)
        : current.lines.map((l) => l.lineTotal),
      // a new discountValue alone switches to a fixed discount
      dto.discountPercent !== undefined
        ? dto.discountPercent
        : dto.discountValue !== undefined
          ? 0
          : current.discountPercent,
      dto.discountValue !== undefined
        ? dto.discountValue
        : current.discountValue,
      dto.taxPercent !== undefined ? dto.taxPercent : current.taxPercent,
    );

    await this.prisma.$transaction(async (tx) => {
      // Re-check the status INSIDE the transaction (and lock the row), so a
      // status change at the same moment can't slip in between.
      const claimed = await tx.salesQuotation.updateMany({
        where: {
          id,
          deletedAt: null,
          status: { in: EDITABLE },
          ...branchWhere(user),
        },
        data: { modifiedBy: userId },
      });
      if (claimed.count === 0) {
        throw invalidStatus('Only DRAFT or SENT quotations can be edited');
      }
      const before = await tx.salesQuotation.findUniqueOrThrow({
        where: { id },
        include: { _count: { select: { lines: true } } },
      });
      const after = await tx.salesQuotation.update({
        where: { id },
        data: {
          quotationDate,
          validUntil,
          customerId: dto.customerId,
          branchId: dto.branchId,
          warehouseId,
          ...totals,
          notes: dto.notes,
          ...(dto.lines && resolved
            ? {
                lines: {
                  deleteMany: {},
                  create: this.lineRows(dto.lines, resolved, totals.taxPercent),
                },
              }
            : // a new header rate without lines: the lines take it too
              dto.taxPercent !== undefined && {
                lines: {
                  updateMany: {
                    where: {},
                    data: { taxPercent: totals.taxPercent },
                  },
                },
              }),
        },
      });
      await this.audit.log(tx, {
        user,
        action: AuditAction.UPDATE,
        entityType: 'SalesQuotation',
        entityId: id,
        entityCode: after.code,
        branchId: after.branchId,
        changes: resolved
          ? auditChangesWithLines(
              before,
              after,
              before._count.lines,
              resolved.length,
            )
          : auditChanges(before, after),
      });
    });
    return ok('Sales quotation updated successfully', await this.getDetail(id));
  }

  /**
   * DELETE /sales-quotations/:id: soft delete. A CONVERTED quotation (it
   * became an invoice) can't be deleted -> 409 INVALID_STATUS.
   */
  async remove(id: string, user: AuthUser) {
    const current = await this.getActive(id, user);
    await this.prisma.$transaction(async (tx) => {
      const deleted = await tx.salesQuotation.updateMany({
        where: {
          id,
          deletedAt: null,
          ...branchWhere(user),
          status: { not: QuotationStatus.CONVERTED },
        },
        data: { deletedAt: new Date() },
      });
      if (deleted.count === 0) {
        throw invalidStatus("A CONVERTED quotation can't be deleted");
      }
      await this.audit.log(tx, {
        user,
        action: AuditAction.DELETE,
        entityType: 'SalesQuotation',
        entityId: id,
        entityCode: current.code,
        branchId: current.branchId,
      });
    });
    return ok('Sales quotation deleted successfully', null);
  }

  /**
   * PATCH /sales-quotations/:id/status
   * Allowed: DRAFT -> SENT, SENT -> ACCEPTED, SENT -> REJECTED.
   * Anything else -> 409 INVALID_STATUS. (CONVERTED is set only by
   * convert-to-invoice.) The check and the change are ONE conditional update.
   */
  async changeStatus(
    id: string,
    dto: UpdateQuotationStatusDto,
    user: AuthUser,
  ) {
    const from = STATUS_FROM[dto.status];
    await this.prisma.$transaction(async (tx) => {
      const changed = await tx.salesQuotation.updateMany({
        where: { id, deletedAt: null, status: from, ...branchWhere(user) },
        data: { status: dto.status },
      });
      if (changed.count === 0) {
        const current = await this.getActive(id, user); // 404 if missing / not in scope
        throw invalidStatus(
          `Can't change status from ${current.status} to ${dto.status} (allowed: DRAFT -> SENT, SENT -> ACCEPTED or REJECTED)`,
        );
      }
      const quotation = await tx.salesQuotation.findUniqueOrThrow({
        where: { id },
        select: { code: true, branchId: true },
      });
      await this.audit.log(tx, {
        user,
        action: AuditAction.STATUS,
        entityType: 'SalesQuotation',
        entityId: id,
        entityCode: quotation.code,
        branchId: quotation.branchId,
        changes: { status: { from, to: dto.status } },
      });
    });
    return ok(
      'Sales quotation status updated successfully',
      await this.getDetail(id),
    );
  }

  /**
   * POST /sales-quotations/:id/convert-to-invoice
   * An ACCEPTED quotation becomes a DRAFT sales invoice with the same
   * customer, branch, lines, discounts and tax (default currency, rate 1).
   * In ONE transaction:
   *  1. ACCEPTED -> CONVERTED with a conditional update (not ACCEPTED, or
   *     converted already -> 409 INVALID_STATUS; two clicks can't make two
   *     invoices),
   *  2. SalesInvoicesService.createFromQuotation creates the invoice
   *     (same tx: if it fails, the quotation stays ACCEPTED and no SI
   *     number is used),
   *  3. convertedToInvoiceId = the new invoice.
   * No stock effect: the invoice is a DRAFT (post it to take the goods out).
   * Returns both: the quotation (CONVERTED) and the new invoice (DRAFT).
   */
  async convertToInvoice(id: string, dto: ConvertToInvoiceDto, user: AuthUser) {
    const userId = user.sub;
    const invoice = await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.salesQuotation.updateMany({
        where: {
          id,
          deletedAt: null,
          status: QuotationStatus.ACCEPTED,
          ...branchWhere(user),
        },
        data: { status: QuotationStatus.CONVERTED, modifiedBy: userId },
      });
      if (claimed.count === 0) {
        const current = await this.getActive(id, user); // 404 if missing / not in scope
        throw invalidStatus(
          `This quotation is ${current.status}: only an ACCEPTED quotation can be converted to an invoice`,
        );
      }
      const quotation = await tx.salesQuotation.findUniqueOrThrow({
        where: { id },
        include: { lines: { orderBy: { id: 'asc' } } },
      });
      await this.audit.log(tx, {
        user,
        action: AuditAction.STATUS,
        entityType: 'SalesQuotation',
        entityId: id,
        entityCode: quotation.code,
        branchId: quotation.branchId,
        changes: {
          status: {
            from: QuotationStatus.ACCEPTED,
            to: QuotationStatus.CONVERTED,
          },
        },
      });
      const created = await this.salesInvoices.createFromQuotation(
        tx,
        quotation,
        dto,
        user,
      );
      await tx.salesQuotation.update({
        where: { id },
        data: { convertedToInvoiceId: created.id },
      });
      return created;
    });
    return ok('Sales quotation converted to invoice successfully', {
      quotation: await this.getDetail(id),
      invoice: (await this.salesInvoices.findOne(invoice.id, user)).data,
    });
  }
}
