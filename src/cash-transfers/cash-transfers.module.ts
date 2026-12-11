import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { NumberingModule } from '../numbering/numbering.module';
import { JournalModule } from '../journal/journal.module';
import { AccountsModule } from '../accounts/accounts.module';
import { AuditModule } from '../audit/audit.module';
import { CashTransfersService } from './cash-transfers.service';
import { CashTransfersController } from './cash-transfers.controller';

// تحويل النقدية CT (Week 8 Task 1). AccountsModule for assertCashAccount(),
// JournalModule for the entry.
@Module({
  imports: [
    AuditModule,
    PrismaModule,
    NumberingModule,
    JournalModule,
    AccountsModule,
  ],
  controllers: [CashTransfersController],
  providers: [CashTransfersService],
})
export class CashTransfersModule {}
