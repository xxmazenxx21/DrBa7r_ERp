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
  // Documents (Task 4 ...) call JournalService.record / reverseBySource in
  // their own post / cancel transaction.
  exports: [JournalService],
})
export class JournalModule {}
