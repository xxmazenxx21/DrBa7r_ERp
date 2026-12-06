import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { NumberingModule } from '../numbering/numbering.module';
import { JournalService } from './journal.service';
import { JournalEntriesService } from './journal-entries.service';
import { JournalEntriesController } from './journal-entries.controller';
import { JournalBackfillService } from './journal-backfill.service';
import { AuditModule } from '../audit/audit.module';

@Module({
  imports: [AuditModule, PrismaModule, NumberingModule],
  controllers: [JournalEntriesController],
  providers: [JournalService, JournalEntriesService, JournalBackfillService],
  // Documents call JournalService in their own post / cancel transaction:
  // purchase / sales invoices and returns use recordDocument /
  // reverseDocument (Task 4); stock transfers / counts too, product-inventory
  // uses recordStockAdjustment and customer / supplier the opening-balance
  // methods (Task 5). JournalBackfillService = the retroactive entries of
  // Task 6 (run by src/scripts/backfill-journal.ts).
  exports: [JournalService, JournalBackfillService],
})
export class JournalModule {}
