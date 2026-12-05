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
import { PurchaseInvoicesService } from './purchase-invoices.service';
import { CreatePurchaseInvoiceDto } from './dto/create-purchase-invoice.dto';
import { UpdatePurchaseInvoiceDto } from './dto/update-purchase-invoice.dto';
import { PurchaseInvoiceQueryDto } from './dto/purchase-invoice-query.dto';
import {
  Permissions,
  PermissionsAny,
} from '../decorators/permissions.decorator';
import { P } from '../utils/permissions/permissions';
import { CurrentUser } from '../decorators/current-user.decorator';
import type { AuthUser } from '../guards/auth.guard';

@Controller('purchase-invoices')
export class PurchaseInvoicesController {
  constructor(
    private readonly purchaseInvoicesService: PurchaseInvoicesService,
  ) {}

  @Post()
  @Permissions(P.PURCHASE_INVOICES_CREATE)
  create(@Body() dto: CreatePurchaseInvoiceDto, @CurrentUser() user: AuthUser) {
    return this.purchaseInvoicesService.create(dto, user);
  }

  @Get()
  @Permissions(P.PURCHASE_INVOICES_VIEW)
  findAll(
    @Query() query: PurchaseInvoiceQueryDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.purchaseInvoicesService.findAll(query, user);
  }

  @Get(':id/returnable')
  @PermissionsAny(P.PURCHASE_INVOICES_VIEW, P.PURCHASE_RETURNS_CREATE)
  returnable(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.purchaseInvoicesService.returnable(id, user);
  }

  @Get(':id')
  @Permissions(P.PURCHASE_INVOICES_VIEW)
  findOne(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.purchaseInvoicesService.findOne(id, user);
  }

  @Patch(':id')
  @Permissions(P.PURCHASE_INVOICES_CREATE)
  update(
    @Param('id') id: string,
    @Body() dto: UpdatePurchaseInvoiceDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.purchaseInvoicesService.update(id, dto, user);
  }

  @Delete(':id')
  @Permissions(P.PURCHASE_INVOICES_CREATE)
  remove(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.purchaseInvoicesService.remove(id, user);
  }

  @Post(':id/post')
  @Permissions(P.PURCHASE_INVOICES_POST)
  post(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.purchaseInvoicesService.post(id, user);
  }

  @Post(':id/cancel')
  @Permissions(P.PURCHASE_INVOICES_CANCEL)
  cancel(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.purchaseInvoicesService.cancel(id, user);
  }
}
