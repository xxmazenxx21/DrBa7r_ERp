import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { NumberingModule } from '../numbering/numbering.module';
import { JournalModule } from '../journal/journal.module';
import { AccountsModule } from '../accounts/accounts.module';
import { AuditModule } from '../audit/audit.module';
import { EmployeeAdvancesService } from './employee-advances.service';
import { EmployeeAdvancesController } from './employee-advances.controller';

// سلف الموظفين EA (Week 11 Prompt 1). AccountsModule for assertCashAccount(),
// JournalModule for the entry.
@Module({
  imports: [
    AuditModule,
    PrismaModule,
    NumberingModule,
    JournalModule,
    AccountsModule,
  ],
  controllers: [EmployeeAdvancesController],
  providers: [EmployeeAdvancesService],
})
export class EmployeeAdvancesModule {}
