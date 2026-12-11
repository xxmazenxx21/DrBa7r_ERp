import { Controller, Get, Query } from '@nestjs/common';
import { ReportsService } from './reports.service';
import { AccountingReportsService } from './accounting-reports.service';
import { FleetReportsService } from './fleet-reports.service';
import { ServiceReportsService } from './service-reports.service';
import { DailyReportQueryDto } from './dto/daily-report-query.dto';
import { SalesReportQueryDto } from './dto/sales-report-query.dto';
import { PurchasesReportQueryDto } from './dto/purchases-report-query.dto';
import {
  ExpiryReportQueryDto,
  ReorderReportQueryDto,
  StockValueQueryDto,
} from './dto/stock-report-query.dto';
import {
  AgingReportQueryDto,
  BalanceSheetQueryDto,
  IncomeStatementQueryDto,
  VatReportQueryDto,
} from './dto/accounting-report-query.dto';
import {
  FleetAlertsQueryDto,
  FleetCostsQueryDto,
  FleetDriversQueryDto,
} from './dto/fleet-report-query.dto';
import {
  MaintenanceReportQueryDto,
  ScrapRateQueryDto,
} from './dto/service-report-query.dto';
import { Permissions } from '../decorators/permissions.decorator';
import { P } from '../utils/permissions/permissions';
import { CurrentUser } from '../decorators/current-user.decorator';
import type { AuthUser } from '../guards/auth.guard';

/**
 * التقارير (Week 6). Every route only reads; the branch-scoped ones go
 * through reportBranch() (rule 2).
 */
@Controller('reports')
export class ReportsController {
  constructor(
    private readonly reportsService: ReportsService,
    private readonly accountingReports: AccountingReportsService,
    private readonly fleetReports: FleetReportsService,
    private readonly serviceReports: ServiceReportsService,
  ) {}

  // التقرير اليومي (Task 3)
  @Get('daily')
  @Permissions(P.REPORTS_DAILY)
  daily(@Query() query: DailyReportQueryDto, @CurrentUser() user: AuthUser) {
    return this.reportsService.daily(query, user);
  }

  // تقرير المبيعات والأرباح (Task 4)
  @Get('sales')
  @Permissions(P.REPORTS_SALES)
  sales(@Query() query: SalesReportQueryDto, @CurrentUser() user: AuthUser) {
    return this.reportsService.sales(query, user);
  }

  // تقرير المشتريات (Task 4)
  @Get('purchases')
  @Permissions(P.REPORTS_PURCHASES)
  purchases(
    @Query() query: PurchasesReportQueryDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.reportsService.purchases(query, user);
  }

  // قيمة المخزون (Task 5)
  @Get('stock-value')
  @Permissions(P.REPORTS_STOCK)
  stockValue(
    @Query() query: StockValueQueryDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.reportsService.stockValue(query, user);
  }

  // حد الطلب (Task 5)
  @Get('reorder')
  @Permissions(P.REPORTS_STOCK)
  reorder(
    @Query() query: ReorderReportQueryDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.reportsService.reorder(query, user);
  }

  // الصلاحية التقديرية (Task 5)
  @Get('expiry')
  @Permissions(P.REPORTS_STOCK)
  expiry(@Query() query: ExpiryReportQueryDto, @CurrentUser() user: AuthUser) {
    return this.reportsService.expiry(query, user);
  }

  // قائمة الدخل (Task 6; reports.accounts, NOT branch-scoped)
  @Get('income-statement')
  @Permissions(P.REPORTS_ACCOUNTS)
  incomeStatement(@Query() query: IncomeStatementQueryDto) {
    return this.accountingReports.incomeStatement(query);
  }

  // الميزانية (Task 6)
  @Get('balance-sheet')
  @Permissions(P.REPORTS_ACCOUNTS)
  balanceSheet(@Query() query: BalanceSheetQueryDto) {
    return this.accountingReports.balanceSheet(query);
  }

  // تقرير الضريبة (Task 6)
  @Get('vat')
  @Permissions(P.REPORTS_ACCOUNTS)
  vat(@Query() query: VatReportQueryDto) {
    return this.accountingReports.vat(query);
  }

  // أعمار الديون (Task 7; reports.accounts, NOT branch-scoped)
  @Get('aging')
  @Permissions(P.REPORTS_ACCOUNTS)
  aging(@Query() query: AgingReportQueryDto) {
    return this.accountingReports.aging(query);
  }

  // تكلفة الأسطول (Week 7 Task 4)
  @Get('fleet-costs')
  @Permissions(P.REPORTS_FLEET)
  fleetCosts(
    @Query() query: FleetCostsQueryDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.fleetReports.costs(query, user);
  }

  // تنبيهات الأسطول (Week 7 Task 4)
  @Get('fleet-alerts')
  @Permissions(P.REPORTS_FLEET)
  fleetAlerts(
    @Query() query: FleetAlertsQueryDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.fleetReports.alerts(query, user);
  }

  // مديونية السواقين (Week 7 Task 4)
  @Get('fleet-drivers')
  @Permissions(P.REPORTS_FLEET)
  fleetDrivers(
    @Query() query: FleetDriversQueryDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.fleetReports.drivers(query, user);
  }

  // نسبة الهالك (Week 8 Task 4)
  @Get('scrap-rate')
  @Permissions(P.REPORTS_SERVICE)
  scrapRate(@Query() query: ScrapRateQueryDto, @CurrentUser() user: AuthUser) {
    return this.serviceReports.scrapRate(query, user);
  }

  // تقرير الصيانة (Week 8 Task 4)
  @Get('maintenance')
  @Permissions(P.REPORTS_SERVICE)
  maintenance(
    @Query() query: MaintenanceReportQueryDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.serviceReports.maintenance(query, user);
  }
}
