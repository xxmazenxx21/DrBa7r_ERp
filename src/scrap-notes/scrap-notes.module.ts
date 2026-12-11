import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { NumberingModule } from '../numbering/numbering.module';
import { ProductUnitsModule } from '../product-units/product-units.module';
import { StockModule } from '../stock/stock.module';
import { JournalModule } from '../journal/journal.module';
import { AuditModule } from '../audit/audit.module';
import { ScrapNotesService } from './scrap-notes.service';
import { ScrapNotesController } from './scrap-notes.controller';

// إذن هالك SW (Week 8 Task 2).
@Module({
  imports: [
    AuditModule,
    PrismaModule,
    NumberingModule,
    ProductUnitsModule,
    StockModule,
    JournalModule,
  ],
  controllers: [ScrapNotesController],
  providers: [ScrapNotesService],
})
export class ScrapNotesModule {}
