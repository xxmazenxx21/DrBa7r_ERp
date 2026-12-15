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
import { PurchaseCostsService } from './purchase-costs.service';
import { CreatePurchaseCostDto } from './dto/create-purchase-cost.dto';
import { UpdatePurchaseCostDto } from './dto/update-purchase-cost.dto';
import { PurchaseCostQueryDto } from './dto/purchase-cost-query.dto';
import { Permissions } from '../decorators/permissions.decorator';
import { P } from '../utils/permissions/permissions';
import { CurrentUser } from '../decorators/current-user.decorator';
import type { AuthUser } from '../guards/auth.guard';

/**
 * /purchase-costs (مصاريف الشراء, numbers LC-2026-000001, Week 10 Task 2:
 * the DRAFT side; post / cancel come with Task 3).
 */
@Controller('purchase-costs')
export class PurchaseCostsController {
  constructor(private readonly costs: PurchaseCostsService) {}

  @Post()
  @Permissions(P.PURCHASE_COSTS_CREATE)
  create(@Body() dto: CreatePurchaseCostDto, @CurrentUser() user: AuthUser) {
    return this.costs.create(dto, user);
  }

  @Get()
  @Permissions(P.PURCHASE_COSTS_VIEW)
  findAll(@Query() query: PurchaseCostQueryDto, @CurrentUser() user: AuthUser) {
    return this.costs.findAll(query, user);
  }

  @Get(':id')
  @Permissions(P.PURCHASE_COSTS_VIEW)
  findOne(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.costs.findOne(id, user);
  }

  @Patch(':id')
  @Permissions(P.PURCHASE_COSTS_CREATE)
  update(
    @Param('id') id: string,
    @Body() dto: UpdatePurchaseCostDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.costs.update(id, dto, user);
  }

  @Delete(':id')
  @Permissions(P.PURCHASE_COSTS_CREATE)
  remove(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.costs.remove(id, user);
  }
}
