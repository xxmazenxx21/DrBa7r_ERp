import { Module } from '@nestjs/common';
import { AccountsService } from './accounts.service';
import { AccountsController } from './accounts.controller';
import { PrismaModule } from '../prisma/prisma.module';
import { JournalModule } from '../journal/journal.module';
import { AccountReportsService } from './account-reports.service';
import { AuditModule } from '../audit/audit.module';

@Module({
  // JournalModule: the integrity check builds a document's entry (read only)
  // with JournalService.buildDocumentEntry (Week 4 Task 8).
  imports: [AuditModule, PrismaModule, JournalModule],
  controllers: [AccountsController],
  providers: [AccountsService, AccountReportsService],
  // BranchModule needs lockedTransaction() + assertCashAccount() for
  // PATCH /branch/:id cashAccountId.
  exports: [AccountsService],
})
export class AccountsModule {}
