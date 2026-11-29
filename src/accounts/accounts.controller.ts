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
import { Roles } from '../decorators/roles.decorator';
import { Role } from '../utils/enum/enum';

@Controller('accounts')
export class AccountsController {
  constructor(private readonly accountsService: AccountsService) {}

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
