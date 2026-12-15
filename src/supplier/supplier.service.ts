import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CreateSupplierDto } from './dto/create-supplier.dto';
import { UpdateSupplierDto } from './dto/update-supplier.dto';
import { PrismaService } from '../prisma/prisma.service';
import { generateUniqueCode } from '../utils/code-generator/code.generator';
import { ok } from '../utils/response/response';
import { ErrorCode, errorBody } from '../utils/errors/error-codes';
import { JournalService } from '../journal/journal.service';
import { Prisma } from '../../generated/prisma/client.js';
import { DocumentStatus } from '../../generated/prisma/enums.js';
import {
  assertZeroBalance,
  buildStatement,
  supplierBalance,
  supplierBalances,
  money,
} from '../journal/balances';
import { SystemAccount } from '../utils/accounting/system-accounts';
import { StatementQueryDto } from '../utils/dto/statement-query.dto';
import { AuditService } from '../audit/audit.service';
import { auditChanges } from '../audit/audit-changes';
import { AuditAction } from '../../generated/prisma/enums.js';
import type { AuthUser } from '../guards/auth.guard';

type Tx = Prisma.TransactionClient;

@Injectable()
export class SupplierService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly journal: JournalService,
    private readonly audit: AuditService,
  ) {}

  /**
   * POST /supplier. One transaction: the supplier + its opening-balance
   * entry (Week 4 Task 5) when openingBalance != 0:
   *   + (we owe him)  OPENING_BALANCE (3102) debit / SUPPLIERS credit
   *   - (he owes us)  the other way round
   */
  async create(dto: CreateSupplierDto, user: AuthUser) {
    const supplier = await this.prisma.$transaction(async (tx) => {
      const created = await this.createWith(tx, dto, user);
      await this.audit.log(tx, {
        user,
        action: AuditAction.CREATE,
        entityType: 'Supplier',
        entityId: created.id,
        entityCode: created.code,
      });
      return created;
    });
    return ok('supplier created successfully', supplier);
  }

  /**
   * The whole logic of POST /supplier (code, row, the opening-balance entry) in
   * the CALLER's transaction, without the audit line (create() adds CREATE;
   * the Excel import, Week 5 Task 9, one IMPORT line for the whole file).
   */
  async createWith(
    tx: Prisma.TransactionClient,
    dto: CreateSupplierDto,
    user: AuthUser,
  ) {
    const created = await tx.supplier.create({
      data: {
        code: await generateUniqueCode(tx.supplier, 'SUP'),
        name: dto.name,
        taxNumber: dto.taxNumber,
        contactPerson: dto.contactPerson,
        phone: dto.phone,
        email: dto.email,
        openingBalance: dto.openingBalance,
      },
    });
    await this.journal.recordPartyOpening(tx, 'SUPPLIER', created, user.sub);
    return created;
  }

  /**
   * GET /supplier: every active supplier + its balance (Week 4 Task 8): ONE
   * groupBy for the whole list (src/journal/balances.ts).
   */
  async findAll() {
    const suppliers = await this.prisma.supplier.findMany({
      where: { deletedAt: null },
      orderBy: { createdAt: 'desc' },
    });
    const balances = await supplierBalances(
      this.prisma,
      suppliers.map((c) => c.id),
    );
    return ok(
      'Suppliers returned successfully',
      suppliers.map((c) => ({ ...c, balance: money(balances.get(c.id)!) })),
    );
  }

  private async getActive(id: string, notFoundMessage: string) {
    const supplier = await this.prisma.supplier.findFirst({
      where: { id, deletedAt: null },
    });
    if (!supplier) throw new NotFoundException(notFoundMessage);
    return supplier;
  }

  async findOne(id: string) {
    const supplier = await this.getActive(id, 'supplier does not exist');
    const balance = await supplierBalance(this.prisma, id);
    return ok('Supplier returned successfully', {
      ...supplier,
      balance: money(balance),
    });
  }

  /**
   * GET /supplier/:id/statement?dateFrom&dateTo (كشف حساب, Week 4 Task 8):
   * the supplier's counted lines on SUPPLIERS (2101), balance = credit - debit (we owe him),
   * openingBalance = the balance before dateFrom (src/journal/balances.ts).
   */
  async statement(id: string, query: StatementQueryDto) {
    const supplier = await this.getActive(id, 'supplier not found');
    const statement = await buildStatement(
      this.prisma,
      { supplierId: id, account: { systemKey: SystemAccount.SUPPLIERS } },
      'CREDIT',
      query,
    );
    return ok('Supplier statement returned successfully', {
      supplier: {
        id: supplier.id,
        code: supplier.code,
        name: supplier.name,
      },
      ...statement,
    });
  }

  /**
   * PATCH /supplier/:id. One transaction. When openingBalance is sent and
   * DIFFERENT from the stored one (Week 4 Task 5):
   *  - locked once the supplier has a posted document -> 400 BAD_REQUEST
   *    field openingBalance (assertOpeningNotLocked);
   *  - else the last active opening entry is reversed and the new one is
   *    recorded (none when the new value is 0).
   * The same value (a form sent back unchanged) changes nothing.
   */
  async update(id: string, dto: UpdateSupplierDto, user: AuthUser) {
    const userId = user.sub;
    await this.getActive(id, 'supplier not found');
    const supplier = await this.prisma.$transaction(async (tx) => {
      // Two changes of the same supplier run one after the other (NO KEY:
      // doesn't block the inserts of invoices / entries pointing to it).
      await tx.$executeRaw`SELECT 1 FROM "Supplier" WHERE "id" = ${id} FOR NO KEY UPDATE`;
      const current = await tx.supplier.findUniqueOrThrow({ where: { id } });
      const openingChanged =
        dto.openingBalance !== undefined &&
        !new Prisma.Decimal(dto.openingBalance).eq(current.openingBalance);
      if (openingChanged) await this.assertOpeningNotLocked(tx, id);

      const updated = await tx.supplier.update({
        where: { id },
        data: {
          name: dto.name,
          taxNumber: dto.taxNumber,
          contactPerson: dto.contactPerson,
          phone: dto.phone,
          email: dto.email,
          openingBalance: dto.openingBalance,
        },
      });
      if (openingChanged) {
        await this.journal.replacePartyOpening(tx, 'SUPPLIER', updated, userId);
      }
      await this.audit.log(tx, {
        user,
        action: AuditAction.UPDATE,
        entityType: 'Supplier',
        entityId: id,
        entityCode: updated.code,
        changes: auditChanges(current, updated),
      });
      return updated;
    });
    return ok('supplier updated successfully', supplier);
  }

  /**
   * openingBalance is locked once the supplier has a posted document: a
   * not-deleted purchase invoice or purchase return or voucher (سند قبض / صرف, Task 7)
   * or vehicle expense (مصروف عربية, Week 7 Task 2) or purchase cost
   * (مصاريف شراء, Week 10 Task 3) that is not DRAFT (POSTED or CANCELLED).
   * -> 400 BAD_REQUEST field openingBalance.
   * The counts run one after the other: `tx` is ONE connection and can't run
   * two queries at the same time.
   */
  private async assertOpeningNotLocked(tx: Tx, supplierId: string) {
    const where = {
      supplierId,
      deletedAt: null,
      status: { not: DocumentStatus.DRAFT },
    };
    const invoices = await tx.purchaseInvoice.count({ where });
    const returns = await tx.purchaseReturn.count({ where });
    const vouchers = await tx.voucher.count({ where });
    const vehicleExpenses = await tx.vehicleExpense.count({ where });
    const purchaseCosts = await tx.purchaseCost.count({ where });
    if (invoices + returns + vouchers + vehicleExpenses + purchaseCosts > 0) {
      throw new BadRequestException(
        errorBody(
          400,
          "openingBalance can't change after the supplier has posted documents",
          ErrorCode.BAD_REQUEST,
          'openingBalance',
        ),
      );
    }
  }

  async remove(id: string, user: AuthUser) {
    const supplier = await this.getActive(id, 'supplier not found');
    // Week 4 Task 8 (before: no check at all, then vouchers in Task 7): a
    // supplier used by a (not deleted) purchase invoice, purchase return or
    // voucher, in any status, can't be deleted; nor while its balance != 0.
    // Week 7 Task 2: nor when a vehicle expense that is not DRAFT uses it.
    // Week 10 Task 3: nor a purchase cost that is not DRAFT (like VX).
    const where = { supplierId: id, deletedAt: null };
    const used: [number, string][] = [
      [await this.prisma.purchaseInvoice.count({ where }), 'purchase invoice'],
      [await this.prisma.purchaseReturn.count({ where }), 'purchase return'],
      [await this.prisma.voucher.count({ where }), 'voucher'],
      [
        await this.prisma.vehicleExpense.count({
          where: { ...where, status: { not: DocumentStatus.DRAFT } },
        }),
        'vehicle expense',
      ],
      [
        await this.prisma.purchaseCost.count({
          where: { ...where, status: { not: DocumentStatus.DRAFT } },
        }),
        'purchase cost',
      ],
    ];
    for (const [count, what] of used) {
      if (count > 0) {
        throw new BadRequestException(
          `Supplier is used by ${count} ${what}(s) and cannot be deleted`,
        );
      }
    }
    assertZeroBalance('Supplier', await supplierBalance(this.prisma, id));
    await this.prisma.$transaction(async (tx) => {
      await tx.supplier.update({
        where: { id },
        data: { deletedAt: new Date() },
      });
      await this.audit.log(tx, {
        user,
        action: AuditAction.DELETE,
        entityType: 'Supplier',
        entityId: id,
        entityCode: supplier.code,
      });
    });
    return ok('supplier deleted successfully', null);
  }
}
