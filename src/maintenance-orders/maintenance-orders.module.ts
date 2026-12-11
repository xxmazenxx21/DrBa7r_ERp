import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { NumberingModule } from '../numbering/numbering.module';
import { ProductUnitsModule } from '../product-units/product-units.module';
import { StockModule } from '../stock/stock.module';
import { JournalModule } from '../journal/journal.module';
import { AuditModule } from '../audit/audit.module';
import { MaintenanceOrdersService } from './maintenance-orders.service';
import { MaintenanceOrdersController } from './maintenance-orders.controller';

// أمر صيانة MO (Week 8 Task 3).
@Module({
  imports: [
    AuditModule,
    PrismaModule,
    NumberingModule,
    ProductUnitsModule,
    StockModule,
    JournalModule,
  ],
  controllers: [MaintenanceOrdersController],
  providers: [MaintenanceOrdersService],
})
export class MaintenanceOrdersModule {}
