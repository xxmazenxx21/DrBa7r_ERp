import { Module } from '@nestjs/common';
import { AccountsService } from './accounts.service';
import { AccountsController } from './accounts.controller';
import { PrismaModule } from '../prisma/prisma.module';

@Module({
  imports: [PrismaModule],
  controllers: [AccountsController],
  providers: [AccountsService],
  // BranchModule needs lockedTransaction() + assertCashAccount() for
  // PATCH /branch/:id cashAccountId.
  exports: [AccountsService],
})
export class AccountsModule {}
