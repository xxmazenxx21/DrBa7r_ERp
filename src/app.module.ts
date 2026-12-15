import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { PrismaModule } from './prisma/prisma.module';
import { BranchModule } from './branch/branch.module';
import { InventoryModule } from './inventory/inventory.module';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { CategoriesModule } from './categories/categories.module';
import { ItemUnitModule } from './item-unit/item-unit.module';
import { ProductsModule } from './products/products.module';
import { ProductInventoryModule } from './product-inventory/product-inventory.module';
import { CustomerModule } from './customer/customer.module';
import { SupplierModule } from './supplier/supplier.module';
import { EmployeesModule } from './employees/employees.module';
import { UsersModule } from './users/users.module';
import { AuthModule } from './auth/auth.module';
import { NumberingModule } from './numbering/numbering.module';
import { CurrencyModule } from './currency/currency.module';
import { ProductUnitsModule } from './product-units/product-units.module';
import { StockModule } from './stock/stock.module';
import { PurchaseQuotationsModule } from './purchase-quotations/purchase-quotations.module';
import { PurchaseInvoicesModule } from './purchase-invoices/purchase-invoices.module';
import { PurchaseReturnsModule } from './purchase-returns/purchase-returns.module';
import { SalesQuotationsModule } from './sales-quotations/sales-quotations.module';
import { SalesInvoicesModule } from './sales-invoices/sales-invoices.module';
import { SalesReturnsModule } from './sales-returns/sales-returns.module';
import { StockTransfersModule } from './stock-transfers/stock-transfers.module';
import { StockCountsModule } from './stock-counts/stock-counts.module';
import { AccountsModule } from './accounts/accounts.module';
import { JournalModule } from './journal/journal.module';
import { VouchersModule } from './vouchers/vouchers.module';
import { RolesModule } from './roles/roles.module';
import { AuditModule } from './audit/audit.module';
import { SettingsModule } from './settings/settings.module';
import { ImportModule } from './import/import.module';
import { ReportsModule } from './reports/reports.module';
import { DashboardModule } from './dashboard/dashboard.module';
import { SystemModule } from './system/system.module';
import { VehiclesModule } from './vehicles/vehicles.module';
import { VehicleExpensesModule } from './vehicle-expenses/vehicle-expenses.module';
import { VehicleDaysModule } from './vehicle-days/vehicle-days.module';
import { CashTransfersModule } from './cash-transfers/cash-transfers.module';
import { ScrapNotesModule } from './scrap-notes/scrap-notes.module';
import { MaintenanceOrdersModule } from './maintenance-orders/maintenance-orders.module';
import { PurchaseCostsModule } from './purchase-costs/purchase-costs.module';
import { AttendanceModule } from './attendance/attendance.module';
import { EmployeeAdjustmentsModule } from './employee-adjustments/employee-adjustments.module';
import { PayrollModule } from './payroll/payroll.module';
import { EmployeeAdvancesModule } from './employee-advances/employee-advances.module';
import { JwtModule, type JwtSignOptions } from '@nestjs/jwt';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { AuthGuard } from './guards/auth.guard';
import { PermissionsGuard } from './guards/permissions.guard';
import { CostFieldsInterceptor } from './utils/permissions/cost-fields.interceptor';

/**
 * JWT_SECRET is required (Week 5 decision 9): without it, or with an empty
 * value, the app refuses to start instead of signing tokens with a known secret.
 */
function requiredJwtSecret(configService: ConfigService): string {
  const secret = configService.get<string>('JWT_SECRET')?.trim();
  if (!secret) {
    throw new Error(
      'JWT_SECRET is missing or empty: set it in .env or in the environment (see .env.example)',
    );
  }
  return secret;
}

/**
 * Token lifetime: JWT_EXPIRES_IN, default '12h' (decision 9). A time span like
 * '12h' / '30m' / '7d', or a plain number of seconds ('43200'; a digits-only
 * string would otherwise be read as milliseconds by jsonwebtoken).
 */
function jwtExpiresIn(configService: ConfigService) {
  const raw = configService.get<string>('JWT_EXPIRES_IN')?.trim() || '12h';
  return (/^\d+$/.test(raw) ? Number(raw) : raw) as JwtSignOptions['expiresIn'];
}

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    JwtModule.registerAsync({
      imports: [ConfigModule],
      useFactory: (configService: ConfigService) => ({
        secret: requiredJwtSecret(configService),
        signOptions: { expiresIn: jwtExpiresIn(configService) },
      }),
      inject: [ConfigService],
      global: true,
    }),
    PrismaModule,
    BranchModule,
    InventoryModule,
    CategoriesModule,
    ItemUnitModule,
    ProductsModule,
    ProductInventoryModule,
    CustomerModule,
    SupplierModule,
    EmployeesModule,
    UsersModule,
    AuthModule,
    NumberingModule,
    CurrencyModule,
    ProductUnitsModule,
    StockModule,
    PurchaseQuotationsModule,
    PurchaseInvoicesModule,
    PurchaseReturnsModule,
    SalesQuotationsModule,
    SalesInvoicesModule,
    SalesReturnsModule,
    StockTransfersModule,
    StockCountsModule,
    AccountsModule,
    JournalModule,
    VouchersModule,
    RolesModule,
    AuditModule,
    SettingsModule,
    ImportModule,
    ReportsModule,
    DashboardModule,
    SystemModule,
    VehiclesModule,
    VehicleExpensesModule,
    VehicleDaysModule,
    CashTransfersModule,
    ScrapNotesModule,
    MaintenanceOrdersModule,
    PurchaseCostsModule, // Week 10: مصاريف الشراء (landed cost)
    AttendanceModule, // Week 11: الحضور
    EmployeeAdjustmentsModule, // Week 11: المكافآت والجزاءات
    EmployeeAdvancesModule, // Week 11: سلف الموظفين
    PayrollModule, // Week 11: مسير الرواتب
  ],
  controllers: [AppController],
  providers: [
    AppService,
    {
      // #1: the token + the user and its role from the DB (else 401)
      provide: APP_GUARD,
      useClass: AuthGuard,
    },
    {
      // #2: @Public / system admin / @AnyUser / @Permissions / @PermissionsAny, else 403
      provide: APP_GUARD,
      useClass: PermissionsGuard,
    },
    {
      // after the guards: removes the cost keys from the response of a user
      // without "cost.view" (Week 5 Task 5, rule 5)
      provide: APP_INTERCEPTOR,
      useClass: CostFieldsInterceptor,
    },
  ],
})
export class AppModule {}
