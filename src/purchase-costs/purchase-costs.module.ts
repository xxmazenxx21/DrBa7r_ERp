import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { NumberingModule } from '../numbering/numbering.module';
import { AccountsModule } from '../accounts/accounts.module';
import { AuditModule } from '../audit/audit.module';
import { StockModule } from '../stock/stock.module';
import { JournalModule } from '../journal/journal.module';
import { PurchaseCostsService } from './purchase-costs.service';
import { PurchaseCostsController } from './purchase-costs.controller';

// مصاريف الشراء LC (Week 10). AccountsModule for assertCashAccount() (the
// payee checks shared with VX); StockModule (addCost / removeCost /
// movementsAfter) and JournalModule (the entry) for post / cancel (Task 3).
@Module({
  imports: [
    AuditModule,
    PrismaModule,
    NumberingModule,
    AccountsModule,
    StockModule,
    JournalModule,
  ],
  controllers: [PurchaseCostsController],
  providers: [PurchaseCostsService],
})
export class PurchaseCostsModule {}
