import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { NumberingModule } from '../numbering/numbering.module';
import { AccountsModule } from '../accounts/accounts.module';
import { JournalModule } from '../journal/journal.module';
import { AuditModule } from '../audit/audit.module';
import { PayrollService } from './payroll.service';
import { PayrollController } from './payroll.controller';

// مسير الرواتب PY (Week 11 Prompt 2). AccountsModule for assertCashAccount(),
// JournalModule for the entry.
@Module({
  imports: [
    AuditModule,
    PrismaModule,
    NumberingModule,
    AccountsModule,
    JournalModule,
  ],
  controllers: [PayrollController],
  providers: [PayrollService],
})
export class PayrollModule {}
