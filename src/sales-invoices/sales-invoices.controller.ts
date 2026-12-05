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

@Controller('sales-invoices')
export class SalesInvoicesController {
  constructor(private readonly salesInvoicesService: SalesInvoicesService) {}

  @Post()
  @Permissions(P.SALES_INVOICES_CREATE)
  create(
    @Body() dto: CreateSalesInvoiceDto,
    @CurrentUser('sub') userId: string,
  ) {
    return this.salesInvoicesService.create(dto, userId);
  }

  @Get()
  @Permissions(P.SALES_INVOICES_VIEW)
  findAll(@Query() query: SalesInvoiceQueryDto) {
    return this.salesInvoicesService.findAll(query);
  }

  @Get(':id/returnable')
  @PermissionsAny(P.SALES_INVOICES_VIEW, P.SALES_RETURNS_CREATE)
  returnable(@Param('id') id: string) {
    return this.salesInvoicesService.returnable(id);
  }

  @Get(':id')
  @Permissions(P.SALES_INVOICES_VIEW)
  findOne(@Param('id') id: string) {
    return this.salesInvoicesService.findOne(id);
  }

  @Patch(':id')
  @Permissions(P.SALES_INVOICES_CREATE)
  update(
    @Param('id') id: string,
    @Body() dto: UpdateSalesInvoiceDto,
    @CurrentUser('sub') userId: string,
  ) {
    return this.salesInvoicesService.update(id, dto, userId);
  }

  @Delete(':id')
  @Permissions(P.SALES_INVOICES_CREATE)
  remove(@Param('id') id: string, @CurrentUser('sub') userId: string) {
    return this.salesInvoicesService.remove(id, userId);
  }

  @Post(':id/post')
  @Permissions(P.SALES_INVOICES_POST)
  post(@Param('id') id: string, @CurrentUser('sub') userId: string) {
    return this.salesInvoicesService.post(id, userId);
  }

  @Post(':id/cancel')
  @Permissions(P.SALES_INVOICES_CANCEL)
  cancel(@Param('id') id: string, @CurrentUser('sub') userId: string) {
    return this.salesInvoicesService.cancel(id, userId);
  }
}
