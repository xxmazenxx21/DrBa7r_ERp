import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { AuditModule } from '../audit/audit.module';
import { AccountsModule } from '../accounts/accounts.module';
import { VehiclesService } from './vehicles.service';
import { VehiclesController } from './vehicles.controller';
import { VehicleDocumentsController } from './vehicle-documents.controller';

// الأسطول: العربيات ومستنداتها (Week 7 Task 1). AccountsModule for
// lockedTransaction() + createVehicleCustody() (the custody account).
@Module({
  imports: [PrismaModule, AuditModule, AccountsModule],
  controllers: [VehiclesController, VehicleDocumentsController],
  providers: [VehiclesService],
  exports: [VehiclesService],
})
export class VehiclesModule {}
