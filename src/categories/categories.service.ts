import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CreateCategoryDto } from './dto/create-category.dto';
import { UpdateCategoryDto } from './dto/update-category.dto';
import { PrismaService } from '../prisma/prisma.service';
import { generateUniqueCode } from '../utils/code-generator/code.generator';
import { ok } from '../utils/response/response';
import { AuditService } from '../audit/audit.service';
import { auditChanges } from '../audit/audit-changes';
import { AuditAction } from '../../generated/prisma/enums.js';
import type { AuthUser } from '../guards/auth.guard';

@Injectable()
export class CategoriesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async create(createCategoryDto: CreateCategoryDto, user: AuthUser) {
    const category = await this.prisma.$transaction(async (tx) => {
      const created = await tx.categories.create({
        data: {
          name: createCategoryDto.name,
          code: await generateUniqueCode(tx.categories, 'category'),
        },
      });
      await this.audit.log(tx, {
        user,
        action: AuditAction.CREATE,
        entityType: 'Categories',
        entityId: created.id,
        entityCode: created.code,
        branchId: null,
      });
      return created;
    });
    return ok('Category created successfully', category);
  }

  async findAll() {
    const categories = await this.prisma.categories.findMany({
      where: { deletedAt: null },
      orderBy: { createdAt: 'desc' },
    });
    return ok('All categories returned successfully', categories);
  }

  async findOne(id: string) {
    const category = await this.prisma.categories.findFirst({
      where: { id, deletedAt: null },
    });
    if (!category) {
      throw new NotFoundException(`Category with id ${id} not found`);
    }
    return ok('Category returned successfully', category);
  }

  async update(
    id: string,
    updateCategoryDto: UpdateCategoryDto,
    user: AuthUser,
  ) {
    const { data: before } = await this.findOne(id);
    const category = await this.prisma.$transaction(async (tx) => {
      const after = await tx.categories.update({
        where: { id },
        data: { name: updateCategoryDto.name },
      });
      await this.audit.log(tx, {
        user,
        action: AuditAction.UPDATE,
        entityType: 'Categories',
        entityId: id,
        entityCode: after.code,
        branchId: null,
        changes: auditChanges(before, after),
      });
      return after;
    });
    return ok('Category updated successfully', category);
  }

  async remove(id: string, user: AuthUser) {
    const { data: before } = await this.findOne(id);
    const productsCount = await this.prisma.product.count({
      where: { categoryId: id, deletedAt: null },
    });
    if (productsCount > 0) {
      throw new BadRequestException(
        `Category is used by ${productsCount} product(s) and cannot be deleted`,
      );
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.categories.update({
        where: { id },
        data: { deletedAt: new Date() },
      });
      await this.audit.log(tx, {
        user,
        action: AuditAction.DELETE,
        entityType: 'Categories',
        entityId: id,
        entityCode: before.code,
        branchId: null,
      });
    });
    return ok('Category deleted successfully', null);
  }
}
