import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CreateItemUnitDto } from './dto/create-item-unit.dto';
import { UpdateItemUnitDto } from './dto/update-item-unit.dto';
import { PrismaService } from '../prisma/prisma.service';
import { generateUniqueCode } from '../utils/code-generator/code.generator';
import { ok } from '../utils/response/response';
import { AuditService } from '../audit/audit.service';
import { auditChanges } from '../audit/audit-changes';
import { AuditAction } from '../../generated/prisma/enums.js';
import type { AuthUser } from '../guards/auth.guard';

@Injectable()
export class ItemUnitService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async create(createItemUnitDto: CreateItemUnitDto, user: AuthUser) {
    const item = await this.prisma.$transaction(async (tx) => {
      const created = await tx.itemUnit.create({
        data: {
          name: createItemUnitDto.name,
          etaUnitCode: createItemUnitDto.etaUnitCode,
          code: await generateUniqueCode(tx.itemUnit, 'unit'),
        },
      });
      await this.audit.log(tx, {
        user,
        action: AuditAction.CREATE,
        entityType: 'ItemUnit',
        entityId: created.id,
        entityCode: created.code,
        branchId: null,
      });
      return created;
    });
    return ok('ItemUnit created successfully', item);
  }

  async findAll() {
    const items = await this.prisma.itemUnit.findMany({
      where: { deletedAt: null },
      orderBy: { createdAt: 'desc' },
    });
    return ok('All item units returned successfully', items);
  }

  async findOne(id: string) {
    const item = await this.prisma.itemUnit.findFirst({
      where: { id, deletedAt: null },
    });
    if (!item) {
      throw new NotFoundException(`ItemUnit with id ${id} not found`);
    }
    return ok('ItemUnit returned successfully', item);
  }

  async update(
    id: string,
    updateItemUnitDto: UpdateItemUnitDto,
    user: AuthUser,
  ) {
    const { data: before } = await this.findOne(id);
    const item = await this.prisma.$transaction(async (tx) => {
      const after = await tx.itemUnit.update({
        where: { id },
        data: {
          name: updateItemUnitDto.name,
          etaUnitCode: updateItemUnitDto.etaUnitCode,
        },
      });
      await this.audit.log(tx, {
        user,
        action: AuditAction.UPDATE,
        entityType: 'ItemUnit',
        entityId: id,
        entityCode: after.code,
        branchId: null,
        changes: auditChanges(before, after),
      });
      return after;
    });
    return ok('ItemUnit updated successfully', item);
  }

  async remove(id: string, user: AuthUser) {
    const { data: before } = await this.findOne(id);
    const productsCount = await this.prisma.product.count({
      where: { primaryItemUnitId: id, deletedAt: null },
    });
    if (productsCount > 0) {
      throw new BadRequestException(
        `ItemUnit is used by ${productsCount} product(s) and cannot be deleted`,
      );
    }
    // Also used as another unit (carton = 12) of an active product?
    const productUnitsCount = await this.prisma.productUnit.count({
      where: { itemUnitId: id, deletedAt: null, product: { deletedAt: null } },
    });
    if (productUnitsCount > 0) {
      throw new BadRequestException(
        `ItemUnit is used by ${productUnitsCount} product unit(s) and cannot be deleted`,
      );
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.itemUnit.update({
        where: { id },
        data: { deletedAt: new Date() },
      });
      await this.audit.log(tx, {
        user,
        action: AuditAction.DELETE,
        entityType: 'ItemUnit',
        entityId: id,
        entityCode: before.code,
        branchId: null,
      });
    });
    return ok('ItemUnit deleted successfully', null);
  }
}
