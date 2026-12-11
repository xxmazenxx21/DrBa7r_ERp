import { Module } from '@nestjs/common';
import { ProductsService } from './products.service';
import { ProductsController } from './products.controller';
import { ProductImageController } from './product-image.controller';
import { ProductImageService } from './product-image.service';
import { PrismaModule } from '../prisma/prisma.module';
import { AuditModule } from '../audit/audit.module';

@Module({
  imports: [AuditModule, PrismaModule],
  // صورة الصنف (Week 8 Task 1): its own small controller + service
  controllers: [ProductsController, ProductImageController],
  providers: [ProductsService, ProductImageService],
  exports: [ProductsService], // the Excel import (Week 5 Task 9)
})
export class ProductsModule {}
