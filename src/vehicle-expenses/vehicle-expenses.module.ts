import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { NumberingModule } from '../numbering/numbering.module';
import { JournalModule } from '../journal/journal.module';
import { AccountsModule } from '../accounts/accounts.module';
import { AuditModule } from '../audit/audit.module';
import { VehicleExpensesService } from './vehicle-expenses.service';
import { VehicleExpensesController } from './vehicle-expenses.controller';

// مصروفات العربيات VX (Week 7 Task 2). AccountsModule for assertCashAccount(),
// JournalModule for the entry.
@Module({
  imports: [
    AuditModule,
    PrismaModule,
    NumberingModule,
    JournalModule,
    AccountsModule,
  ],
  controllers: [VehicleExpensesController],
  providers: [VehicleExpensesService],
})
export class VehicleExpensesModule {}
