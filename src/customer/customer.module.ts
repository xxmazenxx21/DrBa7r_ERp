import { Module } from '@nestjs/common';
import { CustomerService } from './customer.service';
import { CustomerController } from './customer.controller';
import { PrismaModule } from '../prisma/prisma.module';
import { JournalModule } from '../journal/journal.module';
import { AuditModule } from '../audit/audit.module';

@Module({
  imports: [AuditModule, PrismaModule, JournalModule],
  controllers: [CustomerController],
  providers: [CustomerService],
  exports: [CustomerService], // the Excel import (Week 5 Task 9)
})
export class CustomerModule {}
