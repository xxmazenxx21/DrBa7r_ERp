import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { NumberingModule } from '../numbering/numbering.module';
import { AccountsModule } from '../accounts/accounts.module';
import { AuditModule } from '../audit/audit.module';
import { PayrollService } from './payroll.service';
import { PayrollController } from './payroll.controller';

// مسير الرواتب PY (Week 11 Prompt 2). AccountsModule for assertCashAccount().
@Module({
  imports: [AuditModule, PrismaModule, NumberingModule, AccountsModule],
  controllers: [PayrollController],
  providers: [PayrollService],
})
export class PayrollModule {}
