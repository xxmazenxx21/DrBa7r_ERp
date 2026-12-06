import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import type { AuthUser } from '../guards/auth.guard';
import { CurrentUser } from '../decorators/current-user.decorator';
import { AccountsService } from './accounts.service';
import { CreateAccountDto } from './dto/create-account.dto';
import { UpdateAccountDto } from './dto/update-account.dto';
import { AccountQueryDto } from './dto/account-query.dto';
import { LedgerQueryDto } from './dto/ledger-query.dto';
import { TrialBalanceQueryDto } from './dto/trial-balance-query.dto';
import { AccountReportsService } from './account-reports.service';
import {
  Permissions,
  PermissionsAny,
} from '../decorators/permissions.decorator';
import { P } from '../utils/permissions/permissions';

@Controller('accounts')
export class AccountsController {
  constructor(
    private readonly accountsService: AccountsService,
    private readonly reports: AccountReportsService,
  ) {}

  @Post()
  @Permissions(P.ACCOUNTS_MANAGE)
  create(@Body() dto: CreateAccountDto, @CurrentUser() user: AuthUser) {
    return this.accountsService.create(dto, user);
  }

  // Static routes stay BEFORE @Get(':id').
  // No ?flat -> the tree; ?flat=true -> a flat list (filters type, leafOnly, search).
  @Get()
  @Permissions(P.ACCOUNTS_VIEW)
  findAll(@Query() query: AccountQueryDto) {
    return query.flat
      ? this.accountsService.findAll(query)
      : this.accountsService.findTree();
  }

  @Get('cash')
  @PermissionsAny(
    P.ACCOUNTS_VIEW,
    P.RECEIPT_VOUCHERS_CREATE,
    P.PAYMENT_VOUCHERS_CREATE,
  )
  findCash() {
    return this.accountsService.findCash();
  }

  // ميزان المراجعة (Week 4 Task 8)
  @Get('trial-balance')
  @Permissions(P.REPORTS_ACCOUNTS)
  trialBalance(@Query() query: TrialBalanceQueryDto) {
    return this.reports.trialBalance(query);
  }

  // فحص السلامة (Week 4 Task 8)
  @Get('integrity')
  @Permissions(P.REPORTS_ACCOUNTS)
  integrity() {
    return this.reports.integrity();
  }

  // كشف حساب (Week 4 Task 8): a group account = all its leaf descendants
  @Get(':id/ledger')
  @Permissions(P.REPORTS_ACCOUNTS)
  ledger(@Param('id') id: string, @Query() query: LedgerQueryDto) {
    return this.reports.ledger(id, query);
  }

  @Get(':id')
  @Permissions(P.ACCOUNTS_VIEW)
  findOne(@Param('id') id: string) {
    return this.accountsService.findOne(id);
  }

  @Patch(':id')
  @Permissions(P.ACCOUNTS_MANAGE)
  update(
    @Param('id') id: string,
    @Body() dto: UpdateAccountDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.accountsService.update(id, dto, user);
  }

  @Delete(':id')
  @Permissions(P.ACCOUNTS_MANAGE)
  remove(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.accountsService.remove(id, user);
  }
}
