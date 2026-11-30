import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { NumberingModule } from '../numbering/numbering.module';
import { JournalModule } from '../journal/journal.module';
import { AccountsModule } from '../accounts/accounts.module';
import { VouchersService } from './vouchers.service';
import { ReceiptVouchersController } from './receipt-vouchers.controller';
import { PaymentVouchersController } from './payment-vouchers.controller';

// سندات القبض والصرف (Week 4 Task 7): ONE service, two thin controllers.
// AccountsModule for assertCashAccount(), JournalModule for the entry.
@Module({
  imports: [PrismaModule, NumberingModule, JournalModule, AccountsModule],
  controllers: [ReceiptVouchersController, PaymentVouchersController],
  providers: [VouchersService],
})
export class VouchersModule {}
