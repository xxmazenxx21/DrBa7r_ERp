import { Module } from '@nestjs/common';
import { SupplierService } from './supplier.service';
import { SupplierController } from './supplier.controller';
import { PrismaModule } from '../prisma/prisma.module';
import { JournalModule } from '../journal/journal.module';
import { AuditModule } from '../audit/audit.module';

@Module({
  imports: [AuditModule, PrismaModule, JournalModule],
  controllers: [SupplierController],
  providers: [SupplierService],
  exports: [SupplierService], // the Excel import (Week 5 Task 9)
})
export class SupplierModule {}
