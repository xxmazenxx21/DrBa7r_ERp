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
import { AccountsService } from './accounts.service';
import { CreateAccountDto } from './dto/create-account.dto';
import { UpdateAccountDto } from './dto/update-account.dto';
import { AccountQueryDto } from './dto/account-query.dto';
import { LedgerQueryDto } from './dto/ledger-query.dto';
import { TrialBalanceQueryDto } from './dto/trial-balance-query.dto';
import { AccountReportsService } from './account-reports.service';
import { Roles } from '../decorators/roles.decorator';
import { Role } from '../utils/enum/enum';

@Controller('accounts')
export class AccountsController {
  constructor(
    private readonly accountsService: AccountsService,
    private readonly reports: AccountReportsService,
  ) {}

  @Post()
  @Roles(Role.SUPERADMIN)
  create(@Body() dto: CreateAccountDto) {
    return this.accountsService.create(dto);
  }

  // Static routes stay BEFORE @Get(':id').
  // No ?flat -> the tree; ?flat=true -> a flat list (filters type, leafOnly, search).
  @Get()
  @Roles(Role.SUPERADMIN)
  findAll(@Query() query: AccountQueryDto) {
    return query.flat
      ? this.accountsService.findAll(query)
      : this.accountsService.findTree();
  }

  @Get('cash')
  @Roles(Role.SUPERADMIN)
  findCash() {
    return this.accountsService.findCash();
  }

  // ميزان المراجعة (Week 4 Task 8)
  @Get('trial-balance')
  @Roles(Role.SUPERADMIN)
  trialBalance(@Query() query: TrialBalanceQueryDto) {
    return this.reports.trialBalance(query);
  }

  // فحص السلامة (Week 4 Task 8)
  @Get('integrity')
  @Roles(Role.SUPERADMIN)
  integrity() {
    return this.reports.integrity();
  }

  // كشف حساب (Week 4 Task 8): a group account = all its leaf descendants
  @Get(':id/ledger')
  @Roles(Role.SUPERADMIN)
  ledger(@Param('id') id: string, @Query() query: LedgerQueryDto) {
    return this.reports.ledger(id, query);
  }

  @Get(':id')
  @Roles(Role.SUPERADMIN)
  findOne(@Param('id') id: string) {
    return this.accountsService.findOne(id);
  }

  @Patch(':id')
  @Roles(Role.SUPERADMIN)
  update(@Param('id') id: string, @Body() dto: UpdateAccountDto) {
    return this.accountsService.update(id, dto);
  }

  @Delete(':id')
  @Roles(Role.SUPERADMIN)
  remove(@Param('id') id: string) {
    return this.accountsService.remove(id);
  }
}
