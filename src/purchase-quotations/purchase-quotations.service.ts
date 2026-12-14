import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '../../generated/prisma/client.js';
import { QuotationStatus } from '../../generated/prisma/enums.js';
import { NumberingService } from '../numbering/numbering.service';
import { ProductUnitsService } from '../product-units/product-units.service';
import { ok } from '../utils/response/response';
import { assertExists } from '../utils/exists/assert-exists';
import { pageArgs, paginated } from '../utils/pagination/pagination';
import { DecimalInput } from '../utils/document/document-totals';
import {
  calcDocumentTotals,
  lineRates,
  patchHeaderRate,
  TaxLine,
  withTaxes,
} from '../utils/document/document-tax';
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
import { CreatePurchaseQuotationDto } from './dto/create-purchase-quotation.dto';
import { UpdatePurchaseQuotationDto } from './dto/update-purchase-quotation.dto';
import { UpdateQuotationStatusDto } from './dto/update-quotation-status.dto';
import { PurchaseQuotationQueryDto } from './dto/purchase-quotation-query.dto';
import { PurchaseQuotationLineDto } from './dto/purchase-quotation-line.dto';
import { ConvertToInvoiceDto } from './dto/convert-to-invoice.dto';
import { PurchaseInvoicesService } from '../purchase-invoices/purchase-invoices.service';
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
  supplier: { select: { id: true, code: true, name: true } },
  branch: { select: { id: true, code: true, name: true } },
  warehouse: { select: { id: true, name: true } },
  _count: { select: { lines: true } },
} satisfies Prisma.PurchaseQuotationInclude;

const detailInclude = {
  supplier: { select: { id: true, code: true, name: true } },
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
} satisfies Prisma.PurchaseQuotationInclude;

/** Adds isExpired: validUntil has passed (compared with today's date). */
const withExpiry = <T extends { validUntil: Date | null }>(q: T) => ({
  ...q,
  isExpired: q.validUntil !== null && q.validUntil < todayDate(),
});

@Injectable()
export class PurchaseQuotationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly numbering: NumberingService,
    private readonly productUnits: ProductUnitsService,
    private readonly purchaseInvoices: PurchaseInvoicesService,
    private readonly audit: AuditService,
  ) {}

  /** The quotation, if it exists AND is in the user's branch scope (else 404). */
  private async getActive(id: string, user: AuthUser) {
    const quotation = await this.prisma.purchaseQuotation.findFirst({
      where: { id, deletedAt: null, ...branchWhere(user) },
      include: { lines: true },
    });
    if (!quotation) {
      throw new NotFoundException(`Purchase quotation with id ${id} not found`);
    }
    return quotation;
  }

  /** The answer of ONE quotation: + isExpired + taxes (Week 9, never stored). */
  private async getDetail(id: string) {
    const quotation = await this.prisma.purchaseQuotation.findFirstOrThrow({
      where: { id, deletedAt: null },
      include: detailInclude,
    });
    return withTaxes(withExpiry(quotation));
  }

  /** Lines from the request -> checked + priced (getUnitFactor + calcLine). */
  private resolve(lines: PurchaseQuotationLineDto[]) {
    return resolveLines(
      this.prisma,
      this.productUnits,
      lines.map((l) => ({ ...l, price: l.unitPrice })),
    );
  }

  /**
   * The rows to save for the lines. taxPercent = rates[i], the line's own rate
   * (Week 9 decision 3, see lineRates): a snapshot, kept even if the
   * product's rate changes later.
   */
  private lineRows(
    lines: PurchaseQuotationLineDto[],
    resolved: ResolvedLine[],
    rates: DecimalInput[],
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
      taxPercent: rates[i],
      notes: l.notes ?? null,
    }));
  }

  /**
   * Header totals with calcDocumentTotals (Week 9: every line with its own
   * rate). A discountPercent above 0 wins; otherwise the fixed discountValue
   * is used. Returns the values to save: taxPercent = the rate shared by all
   * the lines, or null when they differ (decision 4); the breakdown (taxes)
   * is not saved.
   */
  private totals(
    lines: TaxLine[],
    discountPercent: DecimalInput | null | undefined,
    discountValue: DecimalInput | null | undefined,
  ) {
    const discount = headerDiscount(discountPercent, discountValue);
    const t = calcDocumentTotals(lines, discount.percent, discount.value);
    return {
      subTotal: t.subTotal,
      discountPercent: discount.percent ?? 0,
      discountValue: t.discountValue,
      taxPercent: t.taxPercent,
      taxValue: t.taxValue,
      netTotal: t.netTotal,
    };
  }

  /**
   * POST /purchase-quotations: a new DRAFT quotation with its lines.
   * Checks the supplier, branch and warehouse, prices every line, computes
   * the totals, takes the next PQ number and saves header + lines in ONE
   * transaction.
   */
  async create(dto: CreatePurchaseQuotationDto, user: AuthUser) {
    const userId = user.sub;
    assertBranchInScope(user, dto.branchId);
    await assertExists(this.prisma.supplier, 'supplierId', dto.supplierId);
    await assertExists(this.prisma.branch, 'branchId', dto.branchId);
    if (dto.warehouseId) {
      await assertWarehouseInBranch(this.prisma, dto.warehouseId, dto.branchId);
      await assertNotDamaged(this.prisma, dto.warehouseId);
    }
    const quotationDate = toDate(dto.quotationDate);
    const validUntil = dto.validUntil ? toDate(dto.validUntil) : null;
    assertNotBefore(validUntil, quotationDate, 'validUntil', 'quotationDate');

    const resolved = await this.resolve(dto.lines);
    const rates = lineRates(
      dto.lines,
      dto.taxPercent,
      resolved.map((r) => r.product),
    );
    const totals = this.totals(
      resolved.map((r, i) => ({
        lineTotal: r.lineTotal,
        taxPercent: rates[i],
      })),
      dto.discountPercent,
      dto.discountValue,
    );

    const { id } = await this.prisma.$transaction(async (tx) => {
      const code = await this.numbering.next(tx, 'PQ', quotationDate);
      const created = await tx.purchaseQuotation.create({
        data: {
          code,
          quotationDate,
          validUntil,
          supplierId: dto.supplierId,
          branchId: dto.branchId,
          warehouseId: dto.warehouseId ?? null,
          ...totals,
          notes: dto.notes ?? null,
          createdBy: userId,
          lines: {
            create: this.lineRows(dto.lines, resolved, rates),
          },
        },
        select: { id: true, code: true, branchId: true },
      });
      await this.audit.log(tx, {
        user,
        action: AuditAction.CREATE,
        entityType: 'PurchaseQuotation',
        entityId: created.id,
        entityCode: created.code,
        branchId: created.branchId,
      });
      return created;
    });
    return ok(
      'Purchase quotation created successfully',
      await this.getDetail(id),
    );
  }

  /** GET /purchase-quotations: filters + search, newest first, paginated. */
  async findAll(query: PurchaseQuotationQueryDto, user: AuthUser) {
    const search = query.search
      ? { contains: query.search, mode: 'insensitive' as const }
      : undefined;
    const where: Prisma.PurchaseQuotationWhereInput = {
      deletedAt: null,
      supplierId: query.supplierId,
      branchId: query.branchId,
      status: query.status,
      quotationDate: dateFilter(query.dateFrom, query.dateTo),
      AND: [branchWhere(user)],
      ...(search && {
        OR: [
          { code: search },
          { supplier: { name: search } },
          { notes: search },
        ],
      }),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.purchaseQuotation.findMany({
        where,
        include: listInclude,
        orderBy: [{ quotationDate: 'desc' }, { createdDate: 'desc' }],
        ...pageArgs(query),
      }),
      this.prisma.purchaseQuotation.count({ where }),
    ]);
    return ok(
      'Purchase quotations returned successfully',
      paginated(items.map(withExpiry), total, query),
    );
  }

  /** GET /purchase-quotations/:id: header + lines (product, unit) + isExpired. */
  async findOne(id: string, user: AuthUser) {
    await this.getActive(id, user);
    return ok(
      'Purchase quotation returned successfully',
      await this.getDetail(id),
    );
  }

  /**
   * PATCH /purchase-quotations/:id: only while DRAFT or SENT (else 409
   * INVALID_STATUS). "lines", when sent, REPLACES all lines (old ones are
   * deleted: a quotation has no effect, so there is nothing to keep).
   * Totals are always computed again. Everything in one transaction.
   */
  async update(id: string, dto: UpdatePurchaseQuotationDto, user: AuthUser) {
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
    if (dto.supplierId !== undefined) {
      await assertExists(this.prisma.supplier, 'supplierId', dto.supplierId);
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

    // The line rates (Week 9): new lines -> the line, the header sent now,
    // the STORED header (if not null), the product (patchHeaderRate); no
    // lines but a header rate -> every current line takes it (the old
    // meaning); neither -> the stored line rates. (The same rule as sales.)
    const resolved = dto.lines ? await this.resolve(dto.lines) : null;
    const rates =
      dto.lines && resolved
        ? lineRates(
            dto.lines,
            patchHeaderRate(dto.taxPercent, current.taxPercent),
            resolved.map((r) => r.product),
          )
        : null;
    const totals = this.totals(
      resolved && rates
        ? resolved.map((r, i) => ({
            lineTotal: r.lineTotal,
            taxPercent: rates[i],
          }))
        : current.lines.map((l) => ({
            lineTotal: l.lineTotal,
            taxPercent:
              dto.taxPercent !== undefined ? dto.taxPercent : l.taxPercent,
          })),
      // a new discountValue alone switches to a fixed discount
      dto.discountPercent !== undefined
        ? dto.discountPercent
        : dto.discountValue !== undefined
          ? 0
          : current.discountPercent,
      dto.discountValue !== undefined
        ? dto.discountValue
        : current.discountValue,
    );

    await this.prisma.$transaction(async (tx) => {
      // Re-check the status INSIDE the transaction (and lock the row), so a
      // status change at the same moment can't slip in between.
      const claimed = await tx.purchaseQuotation.updateMany({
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
      const before = await tx.purchaseQuotation.findUniqueOrThrow({
        where: { id },
        include: { _count: { select: { lines: true } } },
      });
      const after = await tx.purchaseQuotation.update({
        where: { id },
        data: {
          quotationDate,
          validUntil,
          supplierId: dto.supplierId,
          branchId: dto.branchId,
          warehouseId,
          ...totals,
          notes: dto.notes,
          ...(dto.lines && resolved && rates
            ? {
                lines: {
                  deleteMany: {},
                  create: this.lineRows(dto.lines, resolved, rates),
                },
              }
            : // a new header rate without lines: the lines take it too
              dto.taxPercent !== undefined && {
                lines: {
                  updateMany: {
                    where: {},
                    data: { taxPercent: dto.taxPercent },
                  },
                },
              }),
        },
      });
      await this.audit.log(tx, {
        user,
        action: AuditAction.UPDATE,
        entityType: 'PurchaseQuotation',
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
    return ok(
      'Purchase quotation updated successfully',
      await this.getDetail(id),
    );
  }

  /**
   * DELETE /purchase-quotations/:id: soft delete. A CONVERTED quotation (it
   * became an invoice) can't be deleted -> 409 INVALID_STATUS.
   */
  async remove(id: string, user: AuthUser) {
    const current = await this.getActive(id, user);
    await this.prisma.$transaction(async (tx) => {
      const deleted = await tx.purchaseQuotation.updateMany({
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
        entityType: 'PurchaseQuotation',
        entityId: id,
        entityCode: current.code,
        branchId: current.branchId,
      });
    });
    return ok('Purchase quotation deleted successfully', null);
  }

  /**
   * PATCH /purchase-quotations/:id/status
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
      const changed = await tx.purchaseQuotation.updateMany({
        where: { id, deletedAt: null, status: from, ...branchWhere(user) },
        data: { status: dto.status },
      });
      if (changed.count === 0) {
        const current = await this.getActive(id, user); // 404 if missing / not in scope
        throw invalidStatus(
          `Can't change status from ${current.status} to ${dto.status} (allowed: DRAFT -> SENT, SENT -> ACCEPTED or REJECTED)`,
        );
      }
      const quotation = await tx.purchaseQuotation.findUniqueOrThrow({
        where: { id },
        select: { code: true, branchId: true },
      });
      await this.audit.log(tx, {
        user,
        action: AuditAction.STATUS,
        entityType: 'PurchaseQuotation',
        entityId: id,
        entityCode: quotation.code,
        branchId: quotation.branchId,
        changes: { status: { from, to: dto.status } },
      });
    });
    return ok(
      'Purchase quotation status updated successfully',
      await this.getDetail(id),
    );
  }

  /**
   * POST /purchase-quotations/:id/convert-to-invoice
   * An ACCEPTED quotation becomes a DRAFT purchase invoice with the same
   * supplier, branch, lines, discounts and tax; every invoice line takes its
   * quotation line's taxPercent (Week 9 decision 7: the header rate is not
   * passed, it would override them). In ONE transaction:
   *  1. ACCEPTED -> CONVERTED with a conditional update (not ACCEPTED, or
   *     converted already -> 409 INVALID_STATUS; two clicks can't make two
   *     invoices),
   *  2. PurchaseInvoicesService.createFromQuotation creates the invoice
   *     (same tx: if it fails, the quotation stays ACCEPTED),
   *  3. convertedToInvoiceId = the new invoice.
   * Returns both: the quotation (CONVERTED) and the new invoice (DRAFT).
   */
  async convertToInvoice(id: string, dto: ConvertToInvoiceDto, user: AuthUser) {
    const userId = user.sub;
    const invoice = await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.purchaseQuotation.updateMany({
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
      const quotation = await tx.purchaseQuotation.findUniqueOrThrow({
        where: { id },
        include: { lines: { orderBy: { id: 'asc' } } },
      });
      await this.audit.log(tx, {
        user,
        action: AuditAction.STATUS,
        entityType: 'PurchaseQuotation',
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
      const created = await this.purchaseInvoices.createFromQuotation(
        tx,
        quotation,
        dto,
        user,
      );
      await tx.purchaseQuotation.update({
        where: { id },
        data: { convertedToInvoiceId: created.id },
      });
      return created;
    });
    return ok('Purchase quotation converted to invoice successfully', {
      quotation: await this.getDetail(id),
      invoice: (await this.purchaseInvoices.findOne(invoice.id, user)).data,
    });
  }
}
