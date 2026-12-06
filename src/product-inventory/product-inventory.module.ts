import { Module } from '@nestjs/common';
import { ProductInventoryService } from './product-inventory.service';
import { ProductInventoryController } from './product-inventory.controller';
import { PrismaModule } from '../prisma/prisma.module';
import { StockModule } from '../stock/stock.module';
import { JournalModule } from '../journal/journal.module';
import { AuditModule } from '../audit/audit.module';

@Module({
  imports: [AuditModule, PrismaModule, StockModule, JournalModule],
  controllers: [ProductInventoryController],
  providers: [ProductInventoryService],
  exports: [ProductInventoryService], // the Excel import (Week 5 Task 9)
})
export class ProductInventoryModule {}
