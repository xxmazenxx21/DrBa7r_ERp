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
import { PurchaseReturnsService } from './purchase-returns.service';
import { CreatePurchaseReturnDto } from './dto/create-purchase-return.dto';
import { UpdatePurchaseReturnDto } from './dto/update-purchase-return.dto';
import { PurchaseReturnQueryDto } from './dto/purchase-return-query.dto';
import { Permissions } from '../decorators/permissions.decorator';
import { P } from '../utils/permissions/permissions';
import { CurrentUser } from '../decorators/current-user.decorator';

@Controller('purchase-returns')
export class PurchaseReturnsController {
  constructor(
    private readonly purchaseReturnsService: PurchaseReturnsService,
  ) {}

  @Post()
  @Permissions(P.PURCHASE_RETURNS_CREATE)
  create(
    @Body() dto: CreatePurchaseReturnDto,
    @CurrentUser('sub') userId: string,
  ) {
    return this.purchaseReturnsService.create(dto, userId);
  }

  @Get()
  @Permissions(P.PURCHASE_RETURNS_VIEW)
  findAll(@Query() query: PurchaseReturnQueryDto) {
    return this.purchaseReturnsService.findAll(query);
  }

  @Get(':id')
  @Permissions(P.PURCHASE_RETURNS_VIEW)
  findOne(@Param('id') id: string) {
    return this.purchaseReturnsService.findOne(id);
  }

  @Patch(':id')
  @Permissions(P.PURCHASE_RETURNS_CREATE)
  update(
    @Param('id') id: string,
    @Body() dto: UpdatePurchaseReturnDto,
    @CurrentUser('sub') userId: string,
  ) {
    return this.purchaseReturnsService.update(id, dto, userId);
  }

  @Delete(':id')
  @Permissions(P.PURCHASE_RETURNS_CREATE)
  remove(@Param('id') id: string) {
    return this.purchaseReturnsService.remove(id);
  }

  @Post(':id/post')
  @Permissions(P.PURCHASE_RETURNS_POST)
  post(@Param('id') id: string, @CurrentUser('sub') userId: string) {
    return this.purchaseReturnsService.post(id, userId);
  }

  @Post(':id/cancel')
  @Permissions(P.PURCHASE_RETURNS_CANCEL)
  cancel(@Param('id') id: string, @CurrentUser('sub') userId: string) {
    return this.purchaseReturnsService.cancel(id, userId);
  }
}
