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

@Controller('sales-quotations')
export class SalesQuotationsController {
  constructor(
    private readonly salesQuotationsService: SalesQuotationsService,
  ) {}

  @Post()
  @Permissions(P.SALES_QUOTATIONS_CREATE)
  create(
    @Body() dto: CreateSalesQuotationDto,
    @CurrentUser('sub') userId: string,
  ) {
    return this.salesQuotationsService.create(dto, userId);
  }

  @Get()
  @Permissions(P.SALES_QUOTATIONS_VIEW)
  findAll(@Query() query: SalesQuotationQueryDto) {
    return this.salesQuotationsService.findAll(query);
  }

  @Get(':id')
  @Permissions(P.SALES_QUOTATIONS_VIEW)
  findOne(@Param('id') id: string) {
    return this.salesQuotationsService.findOne(id);
  }

  @Post(':id/convert-to-invoice')
  @Permissions(P.SALES_QUOTATIONS_CREATE, P.SALES_INVOICES_CREATE)
  convertToInvoice(
    @Param('id') id: string,
    @Body() dto: ConvertToInvoiceDto,
    @CurrentUser('sub') userId: string,
  ) {
    return this.salesQuotationsService.convertToInvoice(id, dto, userId);
  }

  @Patch(':id/status')
  @Permissions(P.SALES_QUOTATIONS_CREATE)
  changeStatus(@Param('id') id: string, @Body() dto: UpdateQuotationStatusDto) {
    return this.salesQuotationsService.changeStatus(id, dto);
  }

  @Patch(':id')
  @Permissions(P.SALES_QUOTATIONS_CREATE)
  update(
    @Param('id') id: string,
    @Body() dto: UpdateSalesQuotationDto,
    @CurrentUser('sub') userId: string,
  ) {
    return this.salesQuotationsService.update(id, dto, userId);
  }

  @Delete(':id')
  @Permissions(P.SALES_QUOTATIONS_CREATE)
  remove(@Param('id') id: string) {
    return this.salesQuotationsService.remove(id);
  }
}
