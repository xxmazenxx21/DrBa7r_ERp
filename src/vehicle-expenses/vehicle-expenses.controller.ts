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
import { VehicleExpensesService } from './vehicle-expenses.service';
import { CreateVehicleExpenseDto } from './dto/create-vehicle-expense.dto';
import { UpdateVehicleExpenseDto } from './dto/update-vehicle-expense.dto';
import { VehicleExpenseQueryDto } from './dto/vehicle-expense-query.dto';
import { Permissions } from '../decorators/permissions.decorator';
import { P } from '../utils/permissions/permissions';
import { CurrentUser } from '../decorators/current-user.decorator';
import type { AuthUser } from '../guards/auth.guard';

/** /vehicle-expenses (مصروفات العربيات, numbers VX-2026-000001, Week 7 Task 2). */
@Controller('vehicle-expenses')
export class VehicleExpensesController {
  constructor(private readonly expenses: VehicleExpensesService) {}

  @Post()
  @Permissions(P.VEHICLE_EXPENSES_CREATE)
  create(@Body() dto: CreateVehicleExpenseDto, @CurrentUser() user: AuthUser) {
    return this.expenses.create(dto, user);
  }

  @Get()
  @Permissions(P.VEHICLE_EXPENSES_VIEW)
  findAll(
    @Query() query: VehicleExpenseQueryDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.expenses.findAll(query, user);
  }

  @Get(':id')
  @Permissions(P.VEHICLE_EXPENSES_VIEW)
  findOne(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.expenses.findOne(id, user);
  }

  @Patch(':id')
  @Permissions(P.VEHICLE_EXPENSES_CREATE)
  update(
    @Param('id') id: string,
    @Body() dto: UpdateVehicleExpenseDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.expenses.update(id, dto, user);
  }

  @Delete(':id')
  @Permissions(P.VEHICLE_EXPENSES_CREATE)
  remove(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.expenses.remove(id, user);
  }

  @Post(':id/post')
  @Permissions(P.VEHICLE_EXPENSES_POST)
  post(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.expenses.post(id, user);
  }

  @Post(':id/cancel')
  @Permissions(P.VEHICLE_EXPENSES_CANCEL)
  cancel(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.expenses.cancel(id, user);
  }
}
