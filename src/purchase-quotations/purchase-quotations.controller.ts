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
import { PurchaseQuotationsService } from './purchase-quotations.service';
import { CreatePurchaseQuotationDto } from './dto/create-purchase-quotation.dto';
import { UpdatePurchaseQuotationDto } from './dto/update-purchase-quotation.dto';
import { UpdateQuotationStatusDto } from './dto/update-quotation-status.dto';
import { PurchaseQuotationQueryDto } from './dto/purchase-quotation-query.dto';
import { ConvertToInvoiceDto } from './dto/convert-to-invoice.dto';
import { Permissions } from '../decorators/permissions.decorator';
import { P } from '../utils/permissions/permissions';
import { CurrentUser } from '../decorators/current-user.decorator';

@Controller('purchase-quotations')
export class PurchaseQuotationsController {
  constructor(
    private readonly purchaseQuotationsService: PurchaseQuotationsService,
  ) {}

  @Post()
  @Permissions(P.PURCHASE_QUOTATIONS_CREATE)
  create(
    @Body() dto: CreatePurchaseQuotationDto,
    @CurrentUser('sub') userId: string,
  ) {
    return this.purchaseQuotationsService.create(dto, userId);
  }

  @Get()
  @Permissions(P.PURCHASE_QUOTATIONS_VIEW)
  findAll(@Query() query: PurchaseQuotationQueryDto) {
    return this.purchaseQuotationsService.findAll(query);
  }

  @Get(':id')
  @Permissions(P.PURCHASE_QUOTATIONS_VIEW)
  findOne(@Param('id') id: string) {
    return this.purchaseQuotationsService.findOne(id);
  }

  @Post(':id/convert-to-invoice')
  @Permissions(P.PURCHASE_QUOTATIONS_CREATE, P.PURCHASE_INVOICES_CREATE)
  convertToInvoice(
    @Param('id') id: string,
    @Body() dto: ConvertToInvoiceDto,
    @CurrentUser('sub') userId: string,
  ) {
    return this.purchaseQuotationsService.convertToInvoice(id, dto, userId);
  }

  @Patch(':id/status')
  @Permissions(P.PURCHASE_QUOTATIONS_CREATE)
  changeStatus(@Param('id') id: string, @Body() dto: UpdateQuotationStatusDto) {
    return this.purchaseQuotationsService.changeStatus(id, dto);
  }

  @Patch(':id')
  @Permissions(P.PURCHASE_QUOTATIONS_CREATE)
  update(
    @Param('id') id: string,
    @Body() dto: UpdatePurchaseQuotationDto,
    @CurrentUser('sub') userId: string,
  ) {
    return this.purchaseQuotationsService.update(id, dto, userId);
  }

  @Delete(':id')
  @Permissions(P.PURCHASE_QUOTATIONS_CREATE)
  remove(@Param('id') id: string) {
    return this.purchaseQuotationsService.remove(id);
  }
}
