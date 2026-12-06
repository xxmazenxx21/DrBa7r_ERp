import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { AuditModule } from '../audit/audit.module';
import { ProductsModule } from '../products/products.module';
import { ProductUnitsModule } from '../product-units/product-units.module';
import { CustomerModule } from '../customer/customer.module';
import { SupplierModule } from '../supplier/supplier.module';
import { ProductInventoryModule } from '../product-inventory/product-inventory.module';
import { StockModule } from '../stock/stock.module';
import { ImportController } from './import.controller';
import { ImportService } from './import.service';

@Module({
  imports: [
    PrismaModule,
    AuditModule,
    ProductsModule,
    ProductUnitsModule,
    CustomerModule,
    SupplierModule,
    ProductInventoryModule,
    StockModule,
  ],
  controllers: [ImportController],
  providers: [ImportService],
})
export class ImportModule {}
