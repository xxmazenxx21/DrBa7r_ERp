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
import { EmployeeAdvancesService } from './employee-advances.service';
import { CreateEmployeeAdvanceDto } from './dto/create-employee-advance.dto';
import { UpdateEmployeeAdvanceDto } from './dto/update-employee-advance.dto';
import { EmployeeAdvanceQueryDto } from './dto/employee-advance-query.dto';
import { Permissions } from '../decorators/permissions.decorator';
import { P } from '../utils/permissions/permissions';
import { CurrentUser } from '../decorators/current-user.decorator';
import type { AuthUser } from '../guards/auth.guard';

/** /employee-advances (سلف الموظفين, numbers EA-2026-000001), Week 11. */
@Controller('employee-advances')
export class EmployeeAdvancesController {
  constructor(private readonly advances: EmployeeAdvancesService) {}

  @Post()
  @Permissions(P.PAYROLL_CREATE)
  create(@Body() dto: CreateEmployeeAdvanceDto, @CurrentUser() user: AuthUser) {
    return this.advances.create(dto, user);
  }

  @Get()
  @Permissions(P.PAYROLL_VIEW)
  findAll(
    @Query() query: EmployeeAdvanceQueryDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.advances.findAll(query, user);
  }

  @Get(':id')
  @Permissions(P.PAYROLL_VIEW)
  findOne(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.advances.findOne(id, user);
  }

  @Patch(':id')
  @Permissions(P.PAYROLL_CREATE)
  update(
    @Param('id') id: string,
    @Body() dto: UpdateEmployeeAdvanceDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.advances.update(id, dto, user);
  }

  @Delete(':id')
  @Permissions(P.PAYROLL_CREATE)
  remove(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.advances.remove(id, user);
  }

  @Post(':id/post')
  @Permissions(P.PAYROLL_POST)
  post(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.advances.post(id, user);
  }

  @Post(':id/cancel')
  @Permissions(P.PAYROLL_CANCEL)
  cancel(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.advances.cancel(id, user);
  }
}
