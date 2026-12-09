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
import { VehiclesService } from './vehicles.service';
import { CreateVehicleDto } from './dto/create-vehicle.dto';
import { UpdateVehicleDto } from './dto/update-vehicle.dto';
import { VehicleQueryDto } from './dto/vehicle-query.dto';
import { CreateVehicleDocumentDto } from './dto/create-vehicle-document.dto';
import { Permissions } from '../decorators/permissions.decorator';
import { P } from '../utils/permissions/permissions';
import { CurrentUser } from '../decorators/current-user.decorator';
import type { AuthUser } from '../guards/auth.guard';

/** /vehicles (العربيات, Week 7 Task 1) + the documents of a vehicle. */
@Controller('vehicles')
export class VehiclesController {
  constructor(private readonly vehicles: VehiclesService) {}

  @Post()
  @Permissions(P.VEHICLES_MANAGE)
  create(@Body() dto: CreateVehicleDto, @CurrentUser() user: AuthUser) {
    return this.vehicles.create(dto, user);
  }

  @Get()
  @Permissions(P.VEHICLES_VIEW)
  findAll(@Query() query: VehicleQueryDto, @CurrentUser() user: AuthUser) {
    return this.vehicles.findAll(query, user);
  }

  @Get(':id')
  @Permissions(P.VEHICLES_VIEW)
  findOne(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.vehicles.findOne(id, user);
  }

  @Patch(':id')
  @Permissions(P.VEHICLES_MANAGE)
  update(
    @Param('id') id: string,
    @Body() dto: UpdateVehicleDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.vehicles.update(id, dto, user);
  }

  @Delete(':id')
  @Permissions(P.VEHICLES_MANAGE)
  remove(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.vehicles.remove(id, user);
  }

  @Post(':id/documents')
  @Permissions(P.VEHICLES_MANAGE)
  createDocument(
    @Param('id') id: string,
    @Body() dto: CreateVehicleDocumentDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.vehicles.createDocument(id, dto, user);
  }

  @Get(':id/documents')
  @Permissions(P.VEHICLES_VIEW)
  findDocuments(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.vehicles.findDocuments(id, user);
  }
}
