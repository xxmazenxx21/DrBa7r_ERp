import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '../../generated/prisma/client.js';
import { JournalSource } from '../../generated/prisma/enums.js';
import { ok } from '../utils/response/response';
import { ErrorCode, errorBody } from '../utils/errors/error-codes';
import { assertExists } from '../utils/exists/assert-exists';
import { pageArgs, paginated } from '../utils/pagination/pagination';
import { dateFilter, inLine, toDate } from '../utils/document/document-lines';
import { SystemAccount } from '../utils/accounting/system-accounts';
import {
  JournalLineInput,
  JournalService,
  automaticEntry,
} from './journal.service';
import { CreateJournalEntryDto } from './dto/create-journal-entry.dto';
import { UpdateJournalEntryDto } from './dto/update-journal-entry.dto';
import { JournalEntryQueryDto } from './dto/journal-entry-query.dto';
import { JournalEntryLineDto } from './dto/journal-entry-line.dto';
import type { AuthUser } from '../guards/auth.guard';
import {
  assertBranchInScope,
  branchWhere,
} from '../utils/permissions/branch-scope';
import { AuditService } from '../audit/audit.service';
import { auditChanges, auditChangesWithLines } from '../audit/audit-changes';
import { AuditAction } from '../../generated/prisma/enums.js';

type Tx = Prisma.TransactionClient;

interface ManualLine {
  accountId: string;
  customerId?: string | null;
  supplierId?: string | null;
  employeeId?: string | null;
  vehicleId?: string | null;
}

const branch = { select: { id: true, code: true, name: true } };
const user = { select: { id: true, username: true } };
const linked = {
  select: { id: true, code: true, entryDate: true, status: true },
};

const listInclude = {
  branch,
  _count: { select: { lines: true } },
} satisfies Prisma.JournalEntryInclude;

const detailInclude = {
  branch,
  createdByUser: user,
  modifiedByUser: user,
  postedByUser: user,
  cancelledByUser: user,
  reversalOf: linked,
  reversedBy: linked,
  lines: {
    orderBy: { lineNo: 'asc' },
    include: {
      account: { select: { id: true, code: true, name: true, type: true } },
      customer: { select: { id: true, code: true, name: true } },
      supplier: { select: { id: true, code: true, name: true } },
      warehouse: { select: { id: true, name: true } },
      employee: { select: { id: true, fullName: true } },
      vehicle: { select: { id: true, plateNumber: true } },
      branch,
    },
  },
} satisfies Prisma.JournalEntryInclude;

/**
 * GET /journal-entries (all entries, automatic and manual) and the manual
 * entry (القيد اليدوي): DRAFT -> POSTED -> CANCELLED (decision 12).
 * This class only reads and checks the request; every write goes through
 * JournalService (Week 4 rule 1).
 */
@Injectable()
export class JournalEntriesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly journal: JournalService,
    private readonly audit: AuditService,
  ) {}

  private getDetail(id: string) {
    return this.prisma.journalEntry.findFirstOrThrow({
      where: { id },
      include: detailInclude,
    });
  }

  /**
   * The active entry in the user's branch scope (404), and it must be a
   * MANUAL one (400 field sourceType).
   */
  private async getManual(id: string, user: AuthUser) {
    const entry = await this.journal.getActive(
      this.prisma,
      id,
      branchWhere(user),
    );
    if (entry.sourceType !== JournalSource.MANUAL) throw automaticEntry(entry);
    return entry;
  }

  /**
   * The rules of a MANUAL entry on top of assertLines (errors lines.N.<field>):
   *  - 1104 المخزون is not allowed: the stock changes only through stock
   *    documents (400 BAD_REQUEST lines.N.accountId)
   *  - customerId / supplierId: an active customer / supplier
   *    (400 DOES_NOT_EXIST lines.N.customerId / supplierId); the same for
   *    employeeId / vehicleId (Week 7 Task 2)
   */
  private async assertManualLines(db: Tx, lines: ManualLine[]) {
    const inventoryId = await this.journal.accountId(
      db,
      SystemAccount.INVENTORY,
    );
    for (const [i, line] of lines.entries()) {
      if (line.accountId === inventoryId) {
        throw new BadRequestException(
          errorBody(
            400,
            "The inventory account (1104) can't be used in a manual entry: the stock changes only through stock documents",
            ErrorCode.BAD_REQUEST,
            `lines.${i}.accountId`,
          ),
        );
      }
      await inLine(i, async () => {
        if (line.customerId) {
          await assertExists(db.customer, 'customerId', line.customerId);
        }
        if (line.supplierId) {
          await assertExists(db.supplier, 'supplierId', line.supplierId);
        }
        if (line.employeeId) {
          await assertExists(db.employee, 'employeeId', line.employeeId);
        }
        if (line.vehicleId) {
          await assertExists(db.vehicle, 'vehicleId', line.vehicleId);
        }
      });
    }
  }

  private toLineInputs(lines: JournalEntryLineDto[]): JournalLineInput[] {
    return lines.map((l) => ({
      account: l.accountId,
      debit: l.debit,
      credit: l.credit,
      customerId: l.customerId,
      supplierId: l.supplierId,
      employeeId: l.employeeId,
      vehicleId: l.vehicleId,
      description: l.description,
    }));
  }

  // ------------------------------------------------------------ reads

  /** GET /journal-entries: filters + search, newest first, paginated, no lines. */
  async findAll(query: JournalEntryQueryDto, user: AuthUser) {
    const search = query.search
      ? { contains: query.search, mode: 'insensitive' as const }
      : undefined;
    const lineFilter: Prisma.JournalLineWhereInput = {
      ...(query.accountId && { accountId: query.accountId }),
      ...(query.customerId && { customerId: query.customerId }),
      ...(query.supplierId && { supplierId: query.supplierId }),
      ...(query.employeeId && { employeeId: query.employeeId }),
      ...(query.vehicleId && { vehicleId: query.vehicleId }),
    };
    const where: Prisma.JournalEntryWhereInput = {
      deletedAt: null,
      entryDate: dateFilter(query.dateFrom, query.dateTo),
      sourceType: query.sourceType,
      sourceCode: query.sourceCode,
      status: query.status,
      // a scoped user sees his branch's entries only (not the ones without a branch)
      AND: [branchWhere(user)],
      ...(Object.keys(lineFilter).length > 0 && {
        lines: { some: lineFilter },
      }),
      ...(search && { OR: [{ code: search }, { description: search }] }),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.journalEntry.findMany({
        where,
        include: listInclude,
        orderBy: [{ entryDate: 'desc' }, { createdDate: 'desc' }],
        ...pageArgs(query),
      }),
      this.prisma.journalEntry.count({ where }),
    ]);
    return ok(
      'Journal entries returned successfully',
      paginated(items, total, query),
    );
  }

  /** GET /journal-entries/:id: header + lines (account, party, warehouse, vehicle) + reversal links. */
  async findOne(id: string, user: AuthUser) {
    await this.journal.getActive(this.prisma, id, branchWhere(user));
    return ok('Journal entry returned successfully', await this.getDetail(id));
  }

  // ------------------------------------------------------------ manual entry

  /** POST /journal-entries: a MANUAL DRAFT (checked like a post: unbalanced -> 400). */
  async create(dto: CreateJournalEntryDto, user: AuthUser) {
    const userId = user.sub;
    const branchId = dto.branchId ?? null;
    // a scoped user must send HIS branch (an entry without a branch -> 403)
    assertBranchInScope(user, branchId);
    if (branchId) await assertExists(this.prisma.branch, 'branchId', branchId);
    await this.assertManualLines(this.prisma, dto.lines);
    const { id } = await this.prisma.$transaction(async (tx) => {
      const created = await this.journal.createDraft(
        tx,
        {
          entryDate: toDate(dto.entryDate),
          description: dto.description,
          branchId,
        },
        this.toLineInputs(dto.lines),
        userId,
      );
      await this.audit.log(tx, {
        user,
        action: AuditAction.CREATE,
        entityType: 'JournalEntry',
        entityId: created.id,
        entityCode: created.code,
        branchId: created.branchId,
      });
      return created;
    });
    return ok('Journal entry created successfully', await this.getDetail(id));
  }

  /** PATCH /journal-entries/:id: MANUAL DRAFT only; "lines" REPLACES all lines. */
  async update(id: string, dto: UpdateJournalEntryDto, user: AuthUser) {
    const userId = user.sub;
    await this.getManual(id, user);
    if (dto.branchId !== undefined) assertBranchInScope(user, dto.branchId);
    if (dto.branchId) {
      await assertExists(this.prisma.branch, 'branchId', dto.branchId);
    }
    if (dto.lines) await this.assertManualLines(this.prisma, dto.lines);
    await this.prisma.$transaction(async (tx) => {
      const before = await tx.journalEntry.findUniqueOrThrow({
        where: { id },
        include: { _count: { select: { lines: true } } },
      });
      await this.journal.updateDraft(
        tx,
        id,
        {
          entryDate: dto.entryDate ? toDate(dto.entryDate) : undefined,
          description: dto.description,
          branchId: dto.branchId,
        },
        dto.lines && this.toLineInputs(dto.lines),
        userId,
        branchWhere(user),
      );
      const after = await tx.journalEntry.findUniqueOrThrow({
        where: { id },
        include: { _count: { select: { lines: true } } },
      });
      await this.audit.log(tx, {
        user,
        action: AuditAction.UPDATE,
        entityType: 'JournalEntry',
        entityId: id,
        entityCode: after.code,
        branchId: after.branchId,
        changes: dto.lines
          ? auditChangesWithLines(
              before,
              after,
              before._count.lines,
              after._count.lines,
            )
          : auditChanges(before, after),
      });
    });
    return ok('Journal entry updated successfully', await this.getDetail(id));
  }

  /** DELETE /journal-entries/:id: soft delete, MANUAL DRAFT only. */
  async remove(id: string, user: AuthUser) {
    const entry = await this.getManual(id, user);
    await this.prisma.$transaction(async (tx) => {
      await this.journal.deleteDraft(tx, id, user.sub, branchWhere(user));
      await this.audit.log(tx, {
        user,
        action: AuditAction.DELETE,
        entityType: 'JournalEntry',
        entityId: id,
        entityCode: entry.code,
        branchId: entry.branchId,
      });
    });
    return ok('Journal entry deleted successfully', null);
  }

  /** POST /journal-entries/:id/post: MANUAL DRAFT -> POSTED, lines checked again. */
  async post(id: string, user: AuthUser) {
    const entry = await this.getManual(id, user);
    await this.prisma.$transaction(async (tx) => {
      const lines = await this.journal.postDraft(
        tx,
        id,
        user.sub,
        branchWhere(user),
      );
      await this.assertManualLines(tx, lines);
      await this.audit.log(tx, {
        user,
        action: AuditAction.POST,
        entityType: 'JournalEntry',
        entityId: id,
        entityCode: entry.code,
        branchId: entry.branchId,
      });
    });
    return ok('Journal entry posted successfully', await this.getDetail(id));
  }

  /**
   * POST /journal-entries/:id/cancel: MANUAL POSTED only (an automatic entry
   * -> 400 field sourceType: cancel its document). The original becomes
   * CANCELLED and a reversing entry with the same date is POSTED; the answer
   * is the original, with "reversedBy" = the reversing entry.
   */
  async cancel(id: string, user: AuthUser) {
    const entry = await this.getManual(id, user);
    await this.prisma.$transaction(async (tx) => {
      await this.journal.reverse(tx, id, user.sub, branchWhere(user));
      await this.audit.log(tx, {
        user,
        action: AuditAction.CANCEL,
        entityType: 'JournalEntry',
        entityId: id,
        entityCode: entry.code,
        branchId: entry.branchId,
      });
    });
    return ok('Journal entry cancelled successfully', await this.getDetail(id));
  }
}
