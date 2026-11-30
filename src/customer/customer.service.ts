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

type Tx = Prisma.TransactionClient;

@Injectable()
export class CustomerService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly journal: JournalService,
  ) {}

  /**
   * POST /customer. One transaction: the customer + its opening-balance
   * entry (Week 4 Task 5) when openingBalance != 0:
   *   + (he owes us)  CUSTOMERS debit / OPENING_BALANCE (3102) credit
   *   - (we owe him)  the other way round
   */
  async create(dto: CreateCustomerDto, userId: string) {
    const customer = await this.prisma.$transaction(async (tx) => {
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
        },
      });
      await this.journal.recordPartyOpening(tx, 'CUSTOMER', created, userId);
      return created;
    });
    return ok('customer created successfully', customer);
  }

  async findAll() {
    const customers = await this.prisma.customer.findMany({
      where: { deletedAt: null },
      orderBy: { createdAt: 'desc' },
    });
    return ok('Customers returned successfully', customers);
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
    return ok('Customer returned successfully', customer);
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
  async update(id: string, dto: UpdateCustomerDto, userId: string) {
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
        },
      });
      if (openingChanged) {
        await this.journal.replacePartyOpening(tx, 'CUSTOMER', updated, userId);
      }
      return updated;
    });
    return ok('customer updated successfully', customer);
  }

  /**
   * openingBalance is locked once the customer has a posted document: a
   * not-deleted sales invoice or sales return that is not DRAFT (POSTED or
   * CANCELLED). -> 400 BAD_REQUEST field openingBalance.
   * TODO(Task 7): a receipt voucher (سند قبض) of the customer locks it too.
   */
  private async assertOpeningNotLocked(tx: Tx, customerId: string) {
    const where = {
      customerId,
      deletedAt: null,
      status: { not: DocumentStatus.DRAFT },
    };
    const [invoices, returns] = await Promise.all([
      tx.salesInvoice.count({ where }),
      tx.salesReturn.count({ where }),
    ]);
    if (invoices + returns > 0) {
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

  async remove(id: string) {
    await this.getActive(id, 'customer not found');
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
    await this.prisma.customer.update({
      where: { id },
      data: { deletedAt: new Date() },
    });
    return ok('customer deleted successfully', null);
  }
}
