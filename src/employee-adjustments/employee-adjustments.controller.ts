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
import { EmployeeAdjustmentsService } from './employee-adjustments.service';
import { CreateEmployeeAdjustmentDto } from './dto/create-employee-adjustment.dto';
import { UpdateEmployeeAdjustmentDto } from './dto/update-employee-adjustment.dto';
import { EmployeeAdjustmentQueryDto } from './dto/employee-adjustment-query.dto';
import { Permissions } from '../decorators/permissions.decorator';
import { P } from '../utils/permissions/permissions';
import { CurrentUser } from '../decorators/current-user.decorator';
import type { AuthUser } from '../guards/auth.guard';

/** /employee-adjustments (المكافآت والجزاءات, Week 11). */
@Controller('employee-adjustments')
export class EmployeeAdjustmentsController {
  constructor(private readonly adjustments: EmployeeAdjustmentsService) {}

  @Post()
  @Permissions(P.ATTENDANCE_MANAGE)
  create(
    @Body() dto: CreateEmployeeAdjustmentDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.adjustments.create(dto, user);
  }

  @Get()
  @Permissions(P.ATTENDANCE_VIEW)
  findAll(
    @Query() query: EmployeeAdjustmentQueryDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.adjustments.findAll(query, user);
  }

  @Patch(':id')
  @Permissions(P.ATTENDANCE_MANAGE)
  update(
    @Param('id') id: string,
    @Body() dto: UpdateEmployeeAdjustmentDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.adjustments.update(id, dto, user);
  }

  @Delete(':id')
  @Permissions(P.ATTENDANCE_MANAGE)
  remove(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.adjustments.remove(id, user);
  }
}
