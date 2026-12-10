import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '../../generated/prisma/client.js';
import {
  DocumentStatus,
  VoucherPartyType,
  VoucherType,
} from '../../generated/prisma/enums.js';
import { NumberingService } from '../numbering/numbering.service';
import { JournalService } from '../journal/journal.service';
import { AccountsService } from '../accounts/accounts.service';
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
  dateFilter,
  invalidStatus,
  toDate,
} from '../utils/document/document-lines';
import { SystemAccount } from '../utils/accounting/system-accounts';
import { CreateVoucherDto } from './dto/create-voucher.dto';
import { UpdateVoucherDto } from './dto/update-voucher.dto';
import { VoucherQueryDto } from './dto/voucher-query.dto';
import { AuditService } from '../audit/audit.service';
import { auditChanges } from '../audit/audit-changes';
import { AuditAction } from '../../generated/prisma/enums.js';

type Tx = Prisma.TransactionClient;
type PartyField = 'customerId' | 'supplierId' | 'accountId' | 'employeeId';

/** Everything a voucher is made of (after merging a PATCH with the saved row). */
interface VoucherInput {
  voucherDate: Date;
  branchId: string;
  cashAccountId: string;
  partyType: VoucherPartyType;
  customerId: string | null;
  supplierId: string | null;
  accountId: string | null;
  employeeId: string | null;
  amount: Prisma.Decimal;
  reference: string | null;
  notes: string | null;
}

/** Per voucher type: its number prefix / journal source and its name. */
const KIND = {
  [VoucherType.RECEIPT]: { docType: 'RV', name: 'Receipt voucher' },
  [VoucherType.PAYMENT]: { docType: 'PV', name: 'Payment voucher' },
} as const;

/** partyType -> the ONE id it needs (the others must be empty). */
const PARTY_FIELD: Record<VoucherPartyType, PartyField> = {
  [VoucherPartyType.CUSTOMER]: 'customerId',
  [VoucherPartyType.SUPPLIER]: 'supplierId',
  [VoucherPartyType.ACCOUNT]: 'accountId',
  [VoucherPartyType.EMPLOYEE]: 'employeeId', // Week 7 Task 2
};
const PARTY_FIELDS: PartyField[] = [
  'customerId',
  'supplierId',
  'accountId',
  'employeeId',
];

/**
 * Accounts that can't be the "other account" of a voucher: they need a party
 * (use partyType CUSTOMER / SUPPLIER / EMPLOYEE) or are moved only by the stock.
 */
const NOT_A_VOUCHER_ACCOUNT: Partial<Record<string, string>> = {
  [SystemAccount.CUSTOMERS]:
    'use partyType CUSTOMER for the customers account (1103)',
  [SystemAccount.SUPPLIERS]:
    'use partyType SUPPLIER for the suppliers account (2101)',
  [SystemAccount.INVENTORY]:
    "the inventory account (1104) can't be used in a voucher",
  [SystemAccount.EMPLOYEE_RECEIVABLES]:
    'use partyType EMPLOYEE for the employees account (1107)',
};

const code3 = { select: { id: true, code: true, name: true } };
const listInclude = {
  branch: code3,
  cashAccount: code3,
  customer: code3,
  supplier: code3,
  account: code3,
  employee: { select: { id: true, fullName: true } },
  journalEntry: { select: { id: true, code: true } },
} satisfies Prisma.VoucherInclude;

const user = { select: { id: true, username: true } };
const detailInclude = {
  ...listInclude,
  createdByUser: user,
  modifiedByUser: user,
  postedByUser: user,
  cancelledByUser: user,
} satisfies Prisma.VoucherInclude;

const badRequest = (
  message: string | string[],
  code: ErrorCode,
  field: string,
) => new BadRequestException(errorBody(400, message, code, field));

/**
 * Receipt and payment vouchers (سندات القبض والصرف, Week 4 Task 7). ONE
 * service for both: every method takes the VoucherType, which comes from the
 * route (/receipt-vouchers = RECEIPT, /payment-vouchers = PAYMENT), and every
 * read / write filters on it, so a voucher of the other type is 404.
 * DRAFT -> POSTED -> CANCELLED like every document; every status change is
 * ONE conditional updateMany (twice -> 409 INVALID_STATUS).
 * Posting writes the journal entry (JournalService.recordDocument RV / PV):
 *   receipt: cash box debit / party credit;  payment: party debit / cash credit.
 * Cancelling reverses it. A voucher is not linked to an invoice (decision 9).
 */
@Injectable()
export class VouchersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly numbering: NumberingService,
    private readonly journal: JournalService,
    private readonly accounts: AccountsService,
    private readonly audit: AuditService,
  ) {}

  // ------------------------------------------------------------ helpers

  /** The active voucher OF THIS TYPE in the user's branch scope, or 404. */
  private async getActive(type: VoucherType, id: string, user: AuthUser) {
    const voucher = await this.prisma.voucher.findFirst({
      where: { id, voucherType: type, deletedAt: null, ...branchWhere(user) },
    });
    if (!voucher) {
      throw new NotFoundException(`${KIND[type].name} with id ${id} not found`);
    }
    return voucher;
  }

  private getDetail(id: string) {
    return this.prisma.voucher.findUniqueOrThrow({
      where: { id },
      include: detailInclude,
    });
  }

  /** The DTO of a create, as a VoucherInput. */
  private fromDto(dto: CreateVoucherDto): VoucherInput {
    return {
      voucherDate: toDate(dto.voucherDate),
      branchId: dto.branchId,
      cashAccountId: dto.cashAccountId,
      partyType: dto.partyType,
      customerId: dto.customerId ?? null,
      supplierId: dto.supplierId ?? null,
      accountId: dto.accountId ?? null,
      employeeId: dto.employeeId ?? null,
      amount: new Prisma.Decimal(dto.amount),
      reference: dto.reference ?? null,
      notes: dto.notes ?? null,
    };
  }

  /**
   * Every rule of a voucher (create, update, and again inside post):
   *  - branchId: an active branch (400 DOES_NOT_EXIST)
   *  - cashAccountId: an active LEAF account with isCash (missing / deleted
   *    -> 400 DOES_NOT_EXIST, else 400 BAD_REQUEST field cashAccountId)
   *  - partyType decides the ONE id that is required: CUSTOMER -> customerId,
   *    SUPPLIER -> supplierId, ACCOUNT -> accountId, EMPLOYEE -> employeeId
   *    (missing -> 400 VALIDATION_FAILED on it); the others must be empty (400
   *    BAD_REQUEST on that field). The id is checked with assertExists.
   *  - accountId (ACCOUNT): a leaf, not the cash account itself, not
   *    1103 / 2101 / 1104 / 1107 -> 400 BAD_REQUEST field accountId
   *  - amount > 0 with 2 decimals: checked by the DTO (always stored so).
   * A negative cash balance is allowed (decision 13): no balance check.
   */
  private async assertVoucher(db: Tx, input: VoucherInput) {
    const required = PARTY_FIELD[input.partyType];
    for (const field of PARTY_FIELDS) {
      if (field !== required && input[field]) {
        throw badRequest(
          `${field} must be empty when partyType is ${input.partyType}`,
          ErrorCode.BAD_REQUEST,
          field,
        );
      }
    }
    const partyId = input[required];
    if (!partyId) {
      throw badRequest(
        [`${required} is required when partyType is ${input.partyType}`],
        ErrorCode.VALIDATION_FAILED,
        required,
      );
    }

    await assertExists(db.branch, 'branchId', input.branchId);
    await this.accounts.assertCashAccount(db, input.cashAccountId);

    if (input.partyType === VoucherPartyType.CUSTOMER) {
      await assertExists(db.customer, 'customerId', partyId);
    } else if (input.partyType === VoucherPartyType.SUPPLIER) {
      await assertExists(db.supplier, 'supplierId', partyId);
    } else if (input.partyType === VoucherPartyType.EMPLOYEE) {
      await assertExists(db.employee, 'employeeId', partyId);
    } else {
      const account = await assertExists(db.account, 'accountId', partyId);
      const refused = account.systemKey
        ? NOT_A_VOUCHER_ACCOUNT[account.systemKey]
        : undefined;
      const problem = account.isGroup
        ? 'accountId must be a leaf account (entries never go on a group account)'
        : account.id === input.cashAccountId
          ? 'accountId must be different from cashAccountId'
          : refused
            ? `accountId: ${refused}`
            : null;
      if (problem)
        throw badRequest(problem, ErrorCode.BAD_REQUEST, 'accountId');
    }
  }

  /** The columns written on create / update (never a raw DTO). */
  private columns(input: VoucherInput) {
    return {
      voucherDate: input.voucherDate,
      branchId: input.branchId,
      cashAccountId: input.cashAccountId,
      partyType: input.partyType,
      customerId: input.customerId,
      supplierId: input.supplierId,
      accountId: input.accountId,
      employeeId: input.employeeId,
      amount: input.amount,
      reference: input.reference,
      notes: input.notes,
    };
  }

  /** "only a DRAFT voucher can be ..." / 404 when it doesn't exist (any more). */
  private async refuse(
    type: VoucherType,
    id: string,
    user: AuthUser,
    needed: string,
    action: string,
  ) {
    const current = await this.getActive(type, id, user); // 404 if missing / other type / not in scope
    return invalidStatus(
      `This voucher is ${current.status}: only a ${needed} voucher can be ${action}`,
    );
  }

  // ------------------------------------------------------------ CRUD

  /** POST: a new DRAFT voucher, number RV / PV-<year of voucherDate>-NNNNNN. */
  async create(type: VoucherType, dto: CreateVoucherDto, user: AuthUser) {
    const userId = user.sub;
    assertBranchInScope(user, dto.branchId);
    const input = this.fromDto(dto);
    await this.assertVoucher(this.prisma, input);
    const { id } = await this.prisma.$transaction(async (tx) => {
      const code = await this.numbering.next(
        tx,
        KIND[type].docType,
        input.voucherDate,
      );
      const created = await tx.voucher.create({
        data: {
          ...this.columns(input),
          code,
          voucherType: type,
          createdBy: userId,
        },
        select: { id: true, code: true, branchId: true },
      });
      await this.audit.log(tx, {
        user,
        action: AuditAction.CREATE,
        entityType: 'Voucher',
        entityId: created.id,
        entityCode: created.code,
        branchId: created.branchId,
      });
      return created;
    });
    return ok(
      `${KIND[type].name} created successfully`,
      await this.getDetail(id),
    );
  }

  /** GET: filters + search (code / reference / notes), newest first, paginated. */
  async findAll(type: VoucherType, query: VoucherQueryDto, user: AuthUser) {
    const search = query.search
      ? { contains: query.search, mode: 'insensitive' as const }
      : undefined;
    const where: Prisma.VoucherWhereInput = {
      voucherType: type,
      deletedAt: null,
      partyType: query.partyType,
      customerId: query.customerId,
      supplierId: query.supplierId,
      accountId: query.accountId,
      employeeId: query.employeeId,
      cashAccountId: query.cashAccountId,
      branchId: query.branchId,
      status: query.status,
      voucherDate: dateFilter(query.dateFrom, query.dateTo),
      AND: [branchWhere(user)],
      ...(search && {
        OR: [{ code: search }, { reference: search }, { notes: search }],
      }),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.voucher.findMany({
        where,
        include: listInclude,
        orderBy: [{ voucherDate: 'desc' }, { createdDate: 'desc' }],
        ...pageArgs(query),
      }),
      this.prisma.voucher.count({ where }),
    ]);
    return ok(
      `${KIND[type].name}s returned successfully`,
      paginated(items, total, query),
    );
  }

  /** GET /:id: the voucher + branch + cash box + party + journalEntry { id, code }. */
  async findOne(type: VoucherType, id: string, user: AuthUser) {
    await this.getActive(type, id, user);
    return ok(
      `${KIND[type].name} returned successfully`,
      await this.getDetail(id),
    );
  }

  /**
   * PATCH /:id: DRAFT only. Merged with the saved voucher, then checked like
   * a create. When partyType changes, the ids of the old party are cleared
   * (unless they are sent: then the "must be empty" rule answers 400).
   */
  async update(
    type: VoucherType,
    id: string,
    dto: UpdateVoucherDto,
    user: AuthUser,
  ) {
    const userId = user.sub;
    const current = await this.getActive(type, id, user);
    if (dto.branchId !== undefined) assertBranchInScope(user, dto.branchId);
    if (current.status !== DocumentStatus.DRAFT) {
      throw invalidStatus(
        `This voucher is ${current.status}: only a DRAFT voucher can be edited`,
      );
    }
    const partyType = dto.partyType ?? current.partyType;
    const partyId = (field: PartyField) =>
      dto[field] !== undefined
        ? dto[field]
        : field === PARTY_FIELD[partyType]
          ? current[field]
          : null;
    const input: VoucherInput = {
      voucherDate: dto.voucherDate
        ? toDate(dto.voucherDate)
        : current.voucherDate,
      branchId: dto.branchId ?? current.branchId,
      cashAccountId: dto.cashAccountId ?? current.cashAccountId,
      partyType,
      customerId: partyId('customerId'),
      supplierId: partyId('supplierId'),
      accountId: partyId('accountId'),
      employeeId: partyId('employeeId'),
      amount:
        dto.amount !== undefined
          ? new Prisma.Decimal(dto.amount)
          : current.amount,
      reference:
        dto.reference !== undefined ? dto.reference : current.reference,
      notes: dto.notes !== undefined ? dto.notes : current.notes,
    };
    await this.assertVoucher(this.prisma, input);
    await this.prisma.$transaction(async (tx) => {
      const before = await tx.voucher.findUniqueOrThrow({ where: { id } });
      // Re-check DRAFT INSIDE the transaction (claims the row).
      const claimed = await tx.voucher.updateMany({
        where: {
          id,
          voucherType: type,
          deletedAt: null,
          status: DocumentStatus.DRAFT,
          ...branchWhere(user),
        },
        data: { ...this.columns(input), modifiedBy: userId },
      });
      if (claimed.count === 0) {
        throw await this.refuse(type, id, user, 'DRAFT', 'edited');
      }
      const after = await tx.voucher.findUniqueOrThrow({ where: { id } });
      await this.audit.log(tx, {
        user,
        action: AuditAction.UPDATE,
        entityType: 'Voucher',
        entityId: id,
        entityCode: after.code,
        branchId: after.branchId,
        changes: auditChanges(before, after),
      });
    });
    return ok(
      `${KIND[type].name} updated successfully`,
      await this.getDetail(id),
    );
  }

  /** DELETE /:id: soft delete, DRAFT only (a POSTED voucher is cancelled). */
  async remove(type: VoucherType, id: string, user: AuthUser) {
    const userId = user.sub;
    const current = await this.getActive(type, id, user);
    await this.prisma.$transaction(async (tx) => {
      const deleted = await tx.voucher.updateMany({
        where: {
          id,
          voucherType: type,
          deletedAt: null,
          status: DocumentStatus.DRAFT,
          ...branchWhere(user),
        },
        data: { deletedAt: new Date(), modifiedBy: userId },
      });
      if (deleted.count === 0) {
        throw await this.refuse(type, id, user, 'DRAFT', 'deleted');
      }
      await this.audit.log(tx, {
        user,
        action: AuditAction.DELETE,
        entityType: 'Voucher',
        entityId: id,
        entityCode: current.code,
        branchId: current.branchId,
      });
    });
    return ok(`${KIND[type].name} deleted successfully`, null);
  }

  // ------------------------------------------------------------ post / cancel

  /**
   * POST /:id/post (ترحيل), ONE transaction:
   * 1. DRAFT -> POSTED with a conditional update (twice -> 409 INVALID_STATUS).
   * 2. Every rule checked again on the saved voucher (the cash box, the
   *    party or the account may have changed / been deleted since the save).
   * 3. The journal entry (JournalService.recordDocument RV / PV, POSTED,
   *    dated voucherDate) and its id saved on the voucher (journalEntryId).
   * Example: RV 300 from صيدلية الشفاء -> 1101 الخزنة debit 300 / 1103
   * العملاء (الشفاء) credit 300.
   */
  async post(type: VoucherType, id: string, user: AuthUser) {
    const userId = user.sub;
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.voucher.updateMany({
        where: {
          id,
          voucherType: type,
          deletedAt: null,
          status: DocumentStatus.DRAFT,
          ...branchWhere(user),
        },
        data: {
          status: DocumentStatus.POSTED,
          postedBy: userId,
          postedDate: new Date(),
        },
      });
      if (claimed.count === 0) {
        throw await this.refuse(type, id, user, 'DRAFT', 'posted');
      }
      const voucher = await tx.voucher.findUniqueOrThrow({ where: { id } });
      await this.assertVoucher(tx, voucher);
      const entry = await this.journal.recordDocument(
        tx,
        KIND[type].docType,
        id,
        userId,
      );
      await tx.voucher.update({
        where: { id },
        data: { journalEntryId: entry?.id ?? null },
      });
      await this.audit.log(tx, {
        user,
        action: AuditAction.POST,
        entityType: 'Voucher',
        entityId: id,
        entityCode: voucher.code,
        branchId: voucher.branchId,
      });
    });
    return ok(
      `${KIND[type].name} posted successfully`,
      await this.getDetail(id),
    );
  }

  /**
   * POST /:id/cancel (إلغاء), ONE transaction: POSTED -> CANCELLED (+
   * cancelledBy / cancelledDate; not POSTED -> 409), then its entry is
   * reversed: the entry becomes CANCELLED and a reversing entry with the SAME
   * date is POSTED (decision 11). journalEntryId keeps pointing to the
   * original entry.
   */
  async cancel(type: VoucherType, id: string, user: AuthUser) {
    const userId = user.sub;
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.voucher.updateMany({
        where: {
          id,
          voucherType: type,
          deletedAt: null,
          status: DocumentStatus.POSTED,
          ...branchWhere(user),
        },
        data: {
          status: DocumentStatus.CANCELLED,
          cancelledBy: userId,
          cancelledDate: new Date(),
        },
      });
      if (claimed.count === 0) {
        throw await this.refuse(type, id, user, 'POSTED', 'cancelled');
      }
      await this.journal.reverseDocument(tx, KIND[type].docType, id, userId);
      const voucher = await tx.voucher.findUniqueOrThrow({
        where: { id },
        select: { code: true, branchId: true },
      });
      await this.audit.log(tx, {
        user,
        action: AuditAction.CANCEL,
        entityType: 'Voucher',
        entityId: id,
        entityCode: voucher.code,
        branchId: voucher.branchId,
      });
    });
    return ok(
      `${KIND[type].name} cancelled successfully`,
      await this.getDetail(id),
    );
  }
}
