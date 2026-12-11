import {
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Req,
  Res,
  StreamableFile,
  UploadedFile,
  UseFilters,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request, Response } from 'express';
import { ProductImageService } from './product-image.service';
import { MAX_IMAGE_BYTES } from './product-image';
import { FileTooLargeFilter } from '../filters/file-too-large.filter';
import { Permissions } from '../decorators/permissions.decorator';
import { P } from '../utils/permissions/permissions';
import { CurrentUser } from '../decorators/current-user.decorator';
import type { AuthUser } from '../guards/auth.guard';

/** /products/:id/image (صورة الصنف), Week 8 Task 1. */
@Controller('products/:id/image')
export class ProductImageController {
  constructor(private readonly images: ProductImageService) {}

  // multipart/form-data, field "file": a PNG, JPEG or WebP of at most 1 MB.
  @Post()
  @Permissions(P.PRODUCTS_MANAGE)
  @UseFilters(new FileTooLargeFilter('The image must be at most 1MB'))
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MAX_IMAGE_BYTES, files: 1 },
    }), // memory storage
  )
  add(
    @Param('id') id: string,
    @UploadedFile() file: Express.Multer.File | undefined,
    @CurrentUser() user: AuthUser,
  ) {
    return this.images.add(id, file, user);
  }

  // The bytes themselves (not { message, data }). "no-cache" = the browser
  // keeps the image but asks every time; its ETag (the image's id, new on
  // every upload) unchanged -> 304 with no body.
  @Get()
  @Permissions(P.PRODUCTS_VIEW)
  async find(
    @Param('id') id: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const image = await this.images.find(id);
    res.set({
      'Cache-Control': 'private, no-cache',
      ETag: `"${image.id}"`,
    });
    if (req.fresh) {
      res.status(304);
      return;
    }
    return new StreamableFile(image.data, {
      type: image.mimeType,
      length: image.data.length,
    });
  }

  @Delete()
  @Permissions(P.PRODUCTS_MANAGE)
  remove(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.images.remove(id, user);
  }
}
