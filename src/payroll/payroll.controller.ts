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
import { PayrollService } from './payroll.service';
import { CreatePayrollDto } from './dto/create-payroll.dto';
import { UpdatePayrollDto } from './dto/update-payroll.dto';
import { PayrollQueryDto } from './dto/payroll-query.dto';
import { Permissions } from '../decorators/permissions.decorator';
import { P } from '../utils/permissions/permissions';
import { CurrentUser } from '../decorators/current-user.decorator';
import type { AuthUser } from '../guards/auth.guard';

/** /payrolls (مسير الرواتب, numbers PY-2026-000001), Week 11. */
@Controller('payrolls')
export class PayrollController {
  constructor(private readonly payrolls: PayrollService) {}

  @Post()
  @Permissions(P.PAYROLL_CREATE)
  create(@Body() dto: CreatePayrollDto, @CurrentUser() user: AuthUser) {
    return this.payrolls.create(dto, user);
  }

  @Get()
  @Permissions(P.PAYROLL_VIEW)
  findAll(@Query() query: PayrollQueryDto, @CurrentUser() user: AuthUser) {
    return this.payrolls.findAll(query, user);
  }

  @Get(':id')
  @Permissions(P.PAYROLL_VIEW)
  findOne(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.payrolls.findOne(id, user);
  }

  @Patch(':id')
  @Permissions(P.PAYROLL_CREATE)
  update(
    @Param('id') id: string,
    @Body() dto: UpdatePayrollDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.payrolls.update(id, dto, user);
  }

  @Delete(':id')
  @Permissions(P.PAYROLL_CREATE)
  remove(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.payrolls.remove(id, user);
  }

  @Post(':id/recalculate')
  @Permissions(P.PAYROLL_CREATE)
  recalculate(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.payrolls.recalculate(id, user);
  }

  @Post(':id/post')
  @Permissions(P.PAYROLL_POST)
  post(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.payrolls.post(id, user);
  }

  @Post(':id/cancel')
  @Permissions(P.PAYROLL_CANCEL)
  cancel(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.payrolls.cancel(id, user);
  }
}
