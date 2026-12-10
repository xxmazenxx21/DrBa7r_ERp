import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { NumberingModule } from '../numbering/numbering.module';
import { JournalModule } from '../journal/journal.module';
import { AccountsModule } from '../accounts/accounts.module';
import { AuditModule } from '../audit/audit.module';
import { VehicleDaysService } from './vehicle-days.service';
import { VehicleDaysController } from './vehicle-days.controller';

// يومية العربية VD (Week 7 Task 3). AccountsModule for assertCashAccount(),
// JournalModule for the settlement entry.
@Module({
  imports: [
    AuditModule,
    PrismaModule,
    NumberingModule,
    JournalModule,
    AccountsModule,
  ],
  controllers: [VehicleDaysController],
  providers: [VehicleDaysService],
})
export class VehicleDaysModule {}
