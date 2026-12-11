import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditAction } from '../../generated/prisma/enums.js';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../guards/auth.guard';
import { ErrorCode, errorBody } from '../utils/errors/error-codes';
import { ok } from '../utils/response/response';
import { imageSelect, imageSummary, imageTypeOf } from './product-image';

/** 400 on the uploaded file (like the Excel import). */
const fileError = (message: string, code: ErrorCode = ErrorCode.BAD_REQUEST) =>
  new BadRequestException(errorBody(400, message, code, 'file'));

const noProduct = (id: string) =>
  new NotFoundException(`Product with ID ${id} not found`);
const noImage = () => new NotFoundException('The product has no image');

/**
 * صورة الصنف (Week 8 Task 1): ONE image per product, in its own table
 * (ProductImage), so the backup takes it too. Never edited: a new image =
 * DELETE (the row is really deleted, the one hard delete besides a draft's
 * lines) then POST. The bytes leave the database only in find(): no JSON
 * answer, no audit line and no log has them (Week 8 rule 1).
 */
@Injectable()
export class ProductImageService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /**
   * POST: 404 product -> 400 file (missing / not an image) -> 409 when it has
   * an image already. The product's row is locked first, so two uploads at
   * the same moment end as one image and one clean 409, and a product being
   * deleted right now gets none.
   */
  async add(
    productId: string,
    file: Express.Multer.File | undefined,
    user: AuthUser,
  ) {
    const image = await this.prisma.$transaction(async (tx) => {
      const [product] = await tx.$queryRaw<
        { code: string }[]
      >`SELECT "code" FROM "Product" WHERE "id" = ${productId} AND "deletedAt" IS NULL FOR NO KEY UPDATE`;
      if (!product) throw noProduct(productId);

      if (!file)
        throw fileError('file is required', ErrorCode.VALIDATION_FAILED);
      const mimeType = imageTypeOf(file.buffer);
      if (!mimeType) throw fileError('The image must be a PNG, JPEG or WebP');

      const existing = await tx.productImage.findUnique({
        where: { productId },
        select: { id: true },
      });
      if (existing) {
        throw new ConflictException(
          errorBody(
            409,
            'The product already has an image: delete it first',
            ErrorCode.ALREADY_EXISTS,
            'file',
          ),
        );
      }

      const created = await tx.productImage.create({
        data: {
          productId,
          mimeType,
          sizeBytes: file.buffer.length,
          data: Uint8Array.from(file.buffer),
          createdBy: user.sub,
        },
        select: imageSelect,
      });
      await this.audit.log(tx, {
        user,
        action: AuditAction.UPDATE,
        entityType: 'Product',
        entityId: productId,
        entityCode: product.code,
        changes: {
          image: 'added',
          mimeType: created.mimeType,
          sizeBytes: created.sizeBytes,
        },
      });
      return created;
    });
    return ok('Product image uploaded successfully', imageSummary(image));
  }

  /** GET: the image WITH its bytes (the only place that reads them), or 404. */
  async find(productId: string) {
    const product = await this.prisma.product.findFirst({
      where: { id: productId, deletedAt: null },
      select: {
        image: { select: { id: true, mimeType: true, data: true } },
      },
    });
    if (!product) throw noProduct(productId);
    if (!product.image) throw noImage();
    return product.image;
  }

  /** DELETE: the row is really deleted (مسح نهائي); no image -> 404. */
  async remove(productId: string, user: AuthUser) {
    await this.prisma.$transaction(async (tx) => {
      const product = await tx.product.findFirst({
        where: { id: productId, deletedAt: null },
        select: { code: true, image: { select: { id: true, ...imageSelect } } },
      });
      if (!product) throw noProduct(productId);
      const { image } = product;
      if (!image) throw noImage();
      // deleteMany by id: 0 = another request deleted it a moment ago
      const deleted = await tx.productImage.deleteMany({
        where: { id: image.id },
      });
      if (deleted.count === 0) throw noImage();
      await this.audit.log(tx, {
        user,
        action: AuditAction.UPDATE,
        entityType: 'Product',
        entityId: productId,
        entityCode: product.code,
        changes: {
          image: 'removed',
          mimeType: image.mimeType,
          sizeBytes: image.sizeBytes,
        },
      });
    });
    return ok('Product image deleted successfully', null);
  }
}
