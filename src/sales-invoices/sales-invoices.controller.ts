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
import { SalesInvoicesService } from './sales-invoices.service';
import { CreateSalesInvoiceDto } from './dto/create-sales-invoice.dto';
import { UpdateSalesInvoiceDto } from './dto/update-sales-invoice.dto';
import { SalesInvoiceQueryDto } from './dto/sales-invoice-query.dto';
import {
  Permissions,
  PermissionsAny,
} from '../decorators/permissions.decorator';
import { P } from '../utils/permissions/permissions';
import { CurrentUser } from '../decorators/current-user.decorator';
import type { AuthUser } from '../guards/auth.guard';

@Controller('sales-invoices')
export class SalesInvoicesController {
  constructor(private readonly salesInvoicesService: SalesInvoicesService) {}

  @Post()
  @Permissions(P.SALES_INVOICES_CREATE)
  create(@Body() dto: CreateSalesInvoiceDto, @CurrentUser() user: AuthUser) {
    return this.salesInvoicesService.create(dto, user);
  }

  @Get()
  @Permissions(P.SALES_INVOICES_VIEW)
  findAll(@Query() query: SalesInvoiceQueryDto, @CurrentUser() user: AuthUser) {
    return this.salesInvoicesService.findAll(query, user);
  }

  @Get(':id/returnable')
  @PermissionsAny(P.SALES_INVOICES_VIEW, P.SALES_RETURNS_CREATE)
  returnable(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.salesInvoicesService.returnable(id, user);
  }

  @Get(':id')
  @Permissions(P.SALES_INVOICES_VIEW)
  findOne(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.salesInvoicesService.findOne(id, user);
  }

  @Patch(':id')
  @Permissions(P.SALES_INVOICES_CREATE)
  update(
    @Param('id') id: string,
    @Body() dto: UpdateSalesInvoiceDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.salesInvoicesService.update(id, dto, user);
  }

  @Delete(':id')
  @Permissions(P.SALES_INVOICES_CREATE)
  remove(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.salesInvoicesService.remove(id, user);
  }

  @Post(':id/post')
  @Permissions(P.SALES_INVOICES_POST)
  post(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.salesInvoicesService.post(id, user);
  }

  @Post(':id/cancel')
  @Permissions(P.SALES_INVOICES_CANCEL)
  cancel(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.salesInvoicesService.cancel(id, user);
  }
}
