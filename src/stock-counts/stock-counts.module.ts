import { Module } from '@nestjs/common';
import { StockCountsService } from './stock-counts.service';
import { StockCountsController } from './stock-counts.controller';
import { PrismaModule } from '../prisma/prisma.module';
import { NumberingModule } from '../numbering/numbering.module';
import { StockModule } from '../stock/stock.module';
import { JournalModule } from '../journal/journal.module';
import { AuditModule } from '../audit/audit.module';

// Lines are in pieces (the primary unit): no ProductUnitsModule needed.
@Module({
  imports: [
    AuditModule,
    PrismaModule,
    NumberingModule,
    StockModule,
    JournalModule,
  ],
  controllers: [StockCountsController],
  providers: [StockCountsService],
})
export class StockCountsModule {}
