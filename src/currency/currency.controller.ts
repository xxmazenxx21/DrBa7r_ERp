import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
} from '@nestjs/common';
import type { AuthUser } from '../guards/auth.guard';
import { CurrentUser } from '../decorators/current-user.decorator';
import { CurrencyService } from './currency.service';
import { CreateCurrencyDto } from './dto/create-currency.dto';
import { UpdateCurrencyDto } from './dto/update-currency.dto';
import { AnyUser, Permissions } from '../decorators/permissions.decorator';
import { P } from '../utils/permissions/permissions';

@Controller('currency')
export class CurrencyController {
  constructor(private readonly currencyService: CurrencyService) {}

  @Post()
  @Permissions(P.CURRENCIES_MANAGE)
  create(
    @Body() createCurrencyDto: CreateCurrencyDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.currencyService.create(createCurrencyDto, user);
  }

  @Get()
  @AnyUser()
  findAll() {
    return this.currencyService.findAll();
  }

  @Get(':id')
  @AnyUser()
  findOne(@Param('id') id: string) {
    return this.currencyService.findOne(id);
  }

  @Patch(':id')
  @Permissions(P.CURRENCIES_MANAGE)
  update(
    @Param('id') id: string,
    @Body() updateCurrencyDto: UpdateCurrencyDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.currencyService.update(id, updateCurrencyDto, user);
  }

  @Delete(':id')
  @Permissions(P.CURRENCIES_MANAGE)
  remove(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.currencyService.remove(id, user);
  }
}
