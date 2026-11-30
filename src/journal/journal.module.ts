import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { NumberingModule } from '../numbering/numbering.module';
import { JournalService } from './journal.service';
import { JournalEntriesService } from './journal-entries.service';
import { JournalEntriesController } from './journal-entries.controller';

@Module({
  imports: [PrismaModule, NumberingModule],
  controllers: [JournalEntriesController],
  providers: [JournalService, JournalEntriesService],
  // Documents call JournalService in their own post / cancel transaction:
  // purchase / sales invoices and returns use recordDocument /
  // reverseDocument (Task 4); stock transfers / counts too, product-inventory
  // uses recordStockAdjustment and customer / supplier the opening-balance
  // methods (Task 5).
  exports: [JournalService],
})
export class JournalModule {}
