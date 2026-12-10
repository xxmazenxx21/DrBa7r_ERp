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
import { VehicleDaysService } from './vehicle-days.service';
import { CreateVehicleDayDto } from './dto/create-vehicle-day.dto';
import { UpdateVehicleDayDto } from './dto/update-vehicle-day.dto';
import { VehicleDayDeliveriesDto } from './dto/vehicle-day-deliveries.dto';
import { VehicleDayQueryDto } from './dto/vehicle-day-query.dto';
import { Permissions } from '../decorators/permissions.decorator';
import { P } from '../utils/permissions/permissions';
import { CurrentUser } from '../decorators/current-user.decorator';
import type { AuthUser } from '../guards/auth.guard';

/** /vehicle-days (يوميات العربيات, numbers VD-2026-000001, Week 7 Task 3). */
@Controller('vehicle-days')
export class VehicleDaysController {
  constructor(private readonly days: VehicleDaysService) {}

  @Post()
  @Permissions(P.VEHICLE_DAYS_CREATE)
  create(@Body() dto: CreateVehicleDayDto, @CurrentUser() user: AuthUser) {
    return this.days.create(dto, user);
  }

  @Get()
  @Permissions(P.VEHICLE_DAYS_VIEW)
  findAll(@Query() query: VehicleDayQueryDto, @CurrentUser() user: AuthUser) {
    return this.days.findAll(query, user);
  }

  @Get(':id')
  @Permissions(P.VEHICLE_DAYS_VIEW)
  findOne(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.days.findOne(id, user);
  }

  @Patch(':id')
  @Permissions(P.VEHICLE_DAYS_CREATE)
  update(
    @Param('id') id: string,
    @Body() dto: UpdateVehicleDayDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.days.update(id, dto, user);
  }

  @Delete(':id')
  @Permissions(P.VEHICLE_DAYS_CREATE)
  remove(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.days.remove(id, user);
  }

  @Put(':id/deliveries')
  @Permissions(P.VEHICLE_DAYS_CREATE)
  replaceDeliveries(
    @Param('id') id: string,
    @Body() dto: VehicleDayDeliveriesDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.days.replaceDeliveries(id, dto, user);
  }

  @Post(':id/post')
  @Permissions(P.VEHICLE_DAYS_POST)
  post(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.days.post(id, user);
  }

  @Post(':id/cancel')
  @Permissions(P.VEHICLE_DAYS_CANCEL)
  cancel(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.days.cancel(id, user);
  }
}
