import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CreateCustomerDto } from './dto/create-customer.dto';
import { UpdateCustomerDto } from './dto/update-customer.dto';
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
  customerBalance,
  customerBalances,
  money,
} from '../journal/balances';
import { SystemAccount } from '../utils/accounting/system-accounts';
import { OPEN_STATUSES } from '../maintenance-orders/maintenance-status';
import { StatementQueryDto } from '../utils/dto/statement-query.dto';
import { AuditService } from '../audit/audit.service';
import { auditChanges } from '../audit/audit-changes';
import { AuditAction } from '../../generated/prisma/enums.js';
import type { AuthUser } from '../guards/auth.guard';

type Tx = Prisma.TransactionClient;

@Injectable()
export class CustomerService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly journal: JournalService,
    private readonly audit: AuditService,
  ) {}

  /**
   * POST /customer. One transaction: the customer + its opening-balance
   * entry (Week 4 Task 5) when openingBalance != 0:
   *   + (he owes us)  CUSTOMERS debit / OPENING_BALANCE (3102) credit
   *   - (we owe him)  the other way round
   */
  async create(dto: CreateCustomerDto, user: AuthUser) {
    const customer = await this.prisma.$transaction(async (tx) => {
      const created = await this.createWith(tx, dto, user);
      await this.audit.log(tx, {
        user,
        action: AuditAction.CREATE,
        entityType: 'Customer',
        entityId: created.id,
        entityCode: created.code,
      });
      return created;
    });
    return ok('customer created successfully', customer);
  }

  /**
   * The whole logic of POST /customer (code, row, the opening-balance entry) in
   * the CALLER's transaction, without the audit line (create() adds CREATE;
   * the Excel import, Week 5 Task 9, one IMPORT line for the whole file).
   */
  async createWith(
    tx: Prisma.TransactionClient,
    dto: CreateCustomerDto,
    user: AuthUser,
  ) {
    const created = await tx.customer.create({
      data: {
        code: await generateUniqueCode(tx.customer, 'CUS'),
        name: dto.name,
        taxNumber: dto.taxNumber,
        commercialRecord: dto.commercialRecord,
        phone: dto.phone,
        address: dto.address,
        creditLimit: dto.creditLimit,
        openingBalance: dto.openingBalance,
        customerType: dto.customerType,
        nationalId: dto.nationalId,
        governorate: dto.governorate,
        city: dto.city,
        street: dto.street,
        buildingNumber: dto.buildingNumber,
      },
    });
    await this.journal.recordPartyOpening(tx, 'CUSTOMER', created, user.sub);
    return created;
  }

  /**
   * GET /customer: every active customer + its balance (Week 4 Task 8): ONE
   * groupBy for the whole list (src/journal/balances.ts).
   */
  async findAll() {
    const customers = await this.prisma.customer.findMany({
      where: { deletedAt: null },
      orderBy: { createdAt: 'desc' },
    });
    const balances = await customerBalances(
      this.prisma,
      customers.map((c) => c.id),
    );
    return ok(
      'Customers returned successfully',
      customers.map((c) => ({ ...c, balance: money(balances.get(c.id)!) })),
    );
  }

  private async getActive(id: string, notFoundMessage: string) {
    const customer = await this.prisma.customer.findFirst({
      where: { id, deletedAt: null },
    });
    if (!customer) throw new NotFoundException(notFoundMessage);
    return customer;
  }

  async findOne(id: string) {
    const customer = await this.getActive(id, 'customer does not exist');
    const balance = await customerBalance(this.prisma, id);
    return ok('Customer returned successfully', {
      ...customer,
      balance: money(balance),
    });
  }

  /**
   * GET /customer/:id/statement?dateFrom&dateTo (كشف حساب, Week 4 Task 8):
   * the customer's counted lines on CUSTOMERS (1103), balance = debit - credit (he owes us),
   * openingBalance = the balance before dateFrom (src/journal/balances.ts).
   */
  async statement(id: string, query: StatementQueryDto) {
    const customer = await this.getActive(id, 'customer not found');
    const statement = await buildStatement(
      this.prisma,
      { customerId: id, account: { systemKey: SystemAccount.CUSTOMERS } },
      'DEBIT',
      query,
    );
    return ok('Customer statement returned successfully', {
      customer: {
        id: customer.id,
        code: customer.code,
        name: customer.name,
        creditLimit: customer.creditLimit,
      },
      ...statement,
    });
  }

  /**
   * PATCH /customer/:id. One transaction. When openingBalance is sent and
   * DIFFERENT from the stored one (Week 4 Task 5):
   *  - locked once the customer has a posted document -> 400 BAD_REQUEST
   *    field openingBalance (assertOpeningNotLocked);
   *  - else the last active opening entry is reversed and the new one is
   *    recorded (none when the new value is 0).
   * The same value (a form sent back unchanged) changes nothing.
   */
  async update(id: string, dto: UpdateCustomerDto, user: AuthUser) {
    const userId = user.sub;
    await this.getActive(id, 'customer not found');
    const customer = await this.prisma.$transaction(async (tx) => {
      // Two changes of the same customer run one after the other (NO KEY:
      // doesn't block the inserts of invoices / entries pointing to it).
      await tx.$executeRaw`SELECT 1 FROM "Customer" WHERE "id" = ${id} FOR NO KEY UPDATE`;
      const current = await tx.customer.findUniqueOrThrow({ where: { id } });
      const openingChanged =
        dto.openingBalance !== undefined &&
        !new Prisma.Decimal(dto.openingBalance).eq(current.openingBalance);
      if (openingChanged) await this.assertOpeningNotLocked(tx, id);

      const updated = await tx.customer.update({
        where: { id },
        data: {
          name: dto.name,
          taxNumber: dto.taxNumber,
          commercialRecord: dto.commercialRecord,
          phone: dto.phone,
          address: dto.address,
          creditLimit: dto.creditLimit,
          openingBalance: dto.openingBalance,
          customerType: dto.customerType,
          nationalId: dto.nationalId,
          governorate: dto.governorate,
          city: dto.city,
          street: dto.street,
          buildingNumber: dto.buildingNumber,
        },
      });
      if (openingChanged) {
        await this.journal.replacePartyOpening(tx, 'CUSTOMER', updated, userId);
      }
      await this.audit.log(tx, {
        user,
        action: AuditAction.UPDATE,
        entityType: 'Customer',
        entityId: id,
        entityCode: updated.code,
        changes: auditChanges(current, updated),
      });
      return updated;
    });
    return ok('customer updated successfully', customer);
  }

  /**
   * openingBalance is locked once the customer has a posted document: a
   * not-deleted sales invoice or sales return or voucher (سند قبض / صرف, Task 7) that is not DRAFT
   * (POSTED or CANCELLED). -> 400 BAD_REQUEST field openingBalance.
   * The counts run one after the other: `tx` is ONE connection and can't run
   * two queries at the same time.
   */
  private async assertOpeningNotLocked(tx: Tx, customerId: string) {
    const where = {
      customerId,
      deletedAt: null,
      status: { not: DocumentStatus.DRAFT },
    };
    const invoices = await tx.salesInvoice.count({ where });
    const returns = await tx.salesReturn.count({ where });
    const vouchers = await tx.voucher.count({ where });
    if (invoices + returns + vouchers > 0) {
      throw new BadRequestException(
        errorBody(
          400,
          "openingBalance can't change after the customer has posted documents",
          ErrorCode.BAD_REQUEST,
          'openingBalance',
        ),
      );
    }
  }

  async remove(id: string, user: AuthUser) {
    const customer = await this.getActive(id, 'customer not found');
    // Like a currency used by invoices: a customer with any (not deleted)
    // sales invoice can't be deleted.
    const invoices = await this.prisma.salesInvoice.count({
      where: { customerId: id, deletedAt: null },
    });
    if (invoices > 0) {
      throw new BadRequestException(
        `Customer is used by ${invoices} sales invoice(s) and cannot be deleted`,
      );
    }
    // Week 4 Task 7: nor while a (not deleted) voucher of any status uses it.
    const vouchers = await this.prisma.voucher.count({
      where: { customerId: id, deletedAt: null },
    });
    if (vouchers > 0) {
      throw new BadRequestException(
        `Customer is used by ${vouchers} voucher(s) and cannot be deleted`,
      );
    }
    // Week 8 Task 3: nor while a device of theirs is still with us.
    const orders = await this.prisma.maintenanceOrder.count({
      where: {
        customerId: id,
        deletedAt: null,
        status: { in: OPEN_STATUSES },
      },
    });
    if (orders > 0) {
      throw new BadRequestException(
        errorBody(
          400,
          `Customer is used by ${orders} open maintenance order(s) and cannot be deleted`,
          ErrorCode.BAD_REQUEST,
          'id',
        ),
      );
    }
    // Week 4 Task 8: nor while it still owes us / we owe it (its opening
    // balance counts too).
    assertZeroBalance('Customer', await customerBalance(this.prisma, id));
    await this.prisma.$transaction(async (tx) => {
      await tx.customer.update({
        where: { id },
        data: { deletedAt: new Date() },
      });
      await this.audit.log(tx, {
        user,
        action: AuditAction.DELETE,
        entityType: 'Customer',
        entityId: id,
        entityCode: customer.code,
      });
    });
    return ok('customer deleted successfully', null);
  }
}
