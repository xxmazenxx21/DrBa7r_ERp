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
import { SalesQuotationsService } from './sales-quotations.service';
import { CreateSalesQuotationDto } from './dto/create-sales-quotation.dto';
import { UpdateSalesQuotationDto } from './dto/update-sales-quotation.dto';
import { UpdateQuotationStatusDto } from './dto/update-quotation-status.dto';
import { SalesQuotationQueryDto } from './dto/sales-quotation-query.dto';
import { ConvertToInvoiceDto } from './dto/convert-to-invoice.dto';
import { Permissions } from '../decorators/permissions.decorator';
import { P } from '../utils/permissions/permissions';
import { CurrentUser } from '../decorators/current-user.decorator';
import type { AuthUser } from '../guards/auth.guard';

@Controller('sales-quotations')
export class SalesQuotationsController {
  constructor(
    private readonly salesQuotationsService: SalesQuotationsService,
  ) {}

  @Post()
  @Permissions(P.SALES_QUOTATIONS_CREATE)
  create(@Body() dto: CreateSalesQuotationDto, @CurrentUser() user: AuthUser) {
    return this.salesQuotationsService.create(dto, user);
  }

  @Get()
  @Permissions(P.SALES_QUOTATIONS_VIEW)
  findAll(
    @Query() query: SalesQuotationQueryDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.salesQuotationsService.findAll(query, user);
  }

  @Get(':id')
  @Permissions(P.SALES_QUOTATIONS_VIEW)
  findOne(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.salesQuotationsService.findOne(id, user);
  }

  @Post(':id/convert-to-invoice')
  @Permissions(P.SALES_QUOTATIONS_CREATE, P.SALES_INVOICES_CREATE)
  convertToInvoice(
    @Param('id') id: string,
    @Body() dto: ConvertToInvoiceDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.salesQuotationsService.convertToInvoice(id, dto, user);
  }

  @Patch(':id/status')
  @Permissions(P.SALES_QUOTATIONS_CREATE)
  changeStatus(
    @Param('id') id: string,
    @Body() dto: UpdateQuotationStatusDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.salesQuotationsService.changeStatus(id, dto, user);
  }

  @Patch(':id')
  @Permissions(P.SALES_QUOTATIONS_CREATE)
  update(
    @Param('id') id: string,
    @Body() dto: UpdateSalesQuotationDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.salesQuotationsService.update(id, dto, user);
  }

  @Delete(':id')
  @Permissions(P.SALES_QUOTATIONS_CREATE)
  remove(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.salesQuotationsService.remove(id, user);
  }
}
