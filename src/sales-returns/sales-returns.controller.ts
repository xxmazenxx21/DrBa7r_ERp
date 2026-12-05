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
import { SalesReturnsService } from './sales-returns.service';
import { CreateSalesReturnDto } from './dto/create-sales-return.dto';
import { UpdateSalesReturnDto } from './dto/update-sales-return.dto';
import { SalesReturnQueryDto } from './dto/sales-return-query.dto';
import { Permissions } from '../decorators/permissions.decorator';
import { P } from '../utils/permissions/permissions';
import { CurrentUser } from '../decorators/current-user.decorator';
import type { AuthUser } from '../guards/auth.guard';

@Controller('sales-returns')
export class SalesReturnsController {
  constructor(private readonly salesReturnsService: SalesReturnsService) {}

  @Post()
  @Permissions(P.SALES_RETURNS_CREATE)
  create(@Body() dto: CreateSalesReturnDto, @CurrentUser() user: AuthUser) {
    return this.salesReturnsService.create(dto, user);
  }

  @Get()
  @Permissions(P.SALES_RETURNS_VIEW)
  findAll(@Query() query: SalesReturnQueryDto, @CurrentUser() user: AuthUser) {
    return this.salesReturnsService.findAll(query, user);
  }

  @Get(':id')
  @Permissions(P.SALES_RETURNS_VIEW)
  findOne(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.salesReturnsService.findOne(id, user);
  }

  @Patch(':id')
  @Permissions(P.SALES_RETURNS_CREATE)
  update(
    @Param('id') id: string,
    @Body() dto: UpdateSalesReturnDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.salesReturnsService.update(id, dto, user);
  }

  @Delete(':id')
  @Permissions(P.SALES_RETURNS_CREATE)
  remove(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.salesReturnsService.remove(id, user);
  }

  @Post(':id/post')
  @Permissions(P.SALES_RETURNS_POST)
  post(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.salesReturnsService.post(id, user);
  }

  @Post(':id/cancel')
  @Permissions(P.SALES_RETURNS_CANCEL)
  cancel(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.salesReturnsService.cancel(id, user);
  }
}
