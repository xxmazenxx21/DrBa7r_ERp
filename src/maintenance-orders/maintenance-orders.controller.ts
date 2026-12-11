import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { MaintenanceOrdersService } from './maintenance-orders.service';
import { CreateMaintenanceOrderDto } from './dto/create-maintenance-order.dto';
import { UpdateMaintenanceOrderDto } from './dto/update-maintenance-order.dto';
import { MaintenancePartsDto } from './dto/maintenance-parts.dto';
import {
  CancelMaintenanceOrderDto,
  DeliverMaintenanceOrderDto,
  MaintenanceStatusDto,
} from './dto/maintenance-actions.dto';
import { MaintenanceOrderQueryDto } from './dto/maintenance-order-query.dto';
import { Permissions } from '../decorators/permissions.decorator';
import { P } from '../utils/permissions/permissions';
import { CurrentUser } from '../decorators/current-user.decorator';
import type { AuthUser } from '../guards/auth.guard';

/** /maintenance-orders (أوامر الصيانة, numbers MO-2026-000001), Week 8 Task 3 */
@Controller('maintenance-orders')
export class MaintenanceOrdersController {
  constructor(private readonly orders: MaintenanceOrdersService) {}

  @Post()
  @Permissions(P.MAINTENANCE_CREATE)
  create(
    @Body() dto: CreateMaintenanceOrderDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.orders.create(dto, user);
  }

  @Get()
  @Permissions(P.MAINTENANCE_VIEW)
  findAll(
    @Query() query: MaintenanceOrderQueryDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.orders.findAll(query, user);
  }

  @Get(':id')
  @Permissions(P.MAINTENANCE_VIEW)
  findOne(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.orders.findOne(id, user);
  }

  @Patch(':id')
  @Permissions(P.MAINTENANCE_CREATE)
  update(
    @Param('id') id: string,
    @Body() dto: UpdateMaintenanceOrderDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.orders.update(id, dto, user);
  }

  @Put(':id/parts')
  @Permissions(P.MAINTENANCE_CREATE)
  replaceParts(
    @Param('id') id: string,
    @Body() dto: MaintenancePartsDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.orders.replaceParts(id, dto, user);
  }

  @Post(':id/status')
  @Permissions(P.MAINTENANCE_CREATE)
  setStatus(
    @Param('id') id: string,
    @Body() dto: MaintenanceStatusDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.orders.setStatus(id, dto, user);
  }

  // The body may be missing in these two: dto is then undefined.
  @Post(':id/deliver')
  @Permissions(P.MAINTENANCE_DELIVER)
  deliver(
    @Param('id') id: string,
    @CurrentUser() user: AuthUser,
    @Body() dto?: DeliverMaintenanceOrderDto,
  ) {
    return this.orders.deliver(id, dto?.deliveredDate, user);
  }

  @Post(':id/cancel')
  @Permissions(P.MAINTENANCE_CANCEL)
  cancel(
    @Param('id') id: string,
    @CurrentUser() user: AuthUser,
    @Body() dto?: CancelMaintenanceOrderDto,
  ) {
    return this.orders.cancel(id, dto?.reason, user);
  }

  @Delete(':id')
  @Permissions(P.MAINTENANCE_CREATE)
  remove(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.orders.remove(id, user);
  }
}
