import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  Query,
} from '@nestjs/common';
import type { AuthUser } from '../guards/auth.guard';
import { CurrentUser } from '../decorators/current-user.decorator';
import { EmployeesService } from './employees.service';
import { CreateEmployeeDto } from './dto/create-employee.dto';
import { UpdateEmployeeDto } from './dto/update-employee.dto';
import { UpdateSalaryDto } from './dto/update-salary.dto';
import {
  Permissions,
  PermissionsAny,
} from '../decorators/permissions.decorator';
import { P } from '../utils/permissions/permissions';
import { BranchFilterDto } from '../utils/dto/branch-filter.dto';
import { StatementQueryDto } from '../utils/dto/statement-query.dto';

@Controller('employees')
export class EmployeesController {
  constructor(private readonly employeesService: EmployeesService) {}

  @Post('branch/:branchId')
  @Permissions(P.EMPLOYEES_MANAGE)
  create(
    @Param('branchId') branchId: string,
    @Body() createEmployeeDto: CreateEmployeeDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.employeesService.create(branchId, createEmployeeDto, user);
  }

  @Get('branch/:branchId')
  @PermissionsAny(P.EMPLOYEES_VIEW, P.USERS_MANAGE)
  findAllByBranch(@Param('branchId') branchId: string) {
    return this.employeesService.findAllByBranch(branchId);
  }

  // GET /employees  or  GET /employees?branchId=...  (must stay BEFORE @Get(':id'))
  @Get()
  @PermissionsAny(P.EMPLOYEES_VIEW, P.USERS_MANAGE)
  findAll(@Query() query: BranchFilterDto) {
    return this.employeesService.findAll(query.branchId);
  }

  // كشف حساب الموظف (Week 7 Task 4)
  @Get(':id/statement')
  @PermissionsAny(P.REPORTS_ACCOUNTS, P.REPORTS_FLEET)
  statement(@Param('id') id: string, @Query() query: StatementQueryDto) {
    return this.employeesService.statement(id, query);
  }

  // بيانات المرتب (Week 11, decision 1): confidential, so its own endpoints
  @Get(':id/salary')
  @Permissions(P.PAYROLL_VIEW)
  findSalary(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.employeesService.findSalary(id, user);
  }

  @Patch(':id/salary')
  @Permissions(P.PAYROLL_CREATE)
  updateSalary(
    @Param('id') id: string,
    @Body() dto: UpdateSalaryDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.employeesService.updateSalary(id, dto, user);
  }

  @Get(':id')
  @PermissionsAny(P.EMPLOYEES_VIEW, P.USERS_MANAGE)
  findOne(@Param('id') id: string) {
    return this.employeesService.findOne(id);
  }

  @Patch(':id')
  @Permissions(P.EMPLOYEES_MANAGE)
  update(
    @Param('id') id: string,
    @Body() updateEmployeeDto: UpdateEmployeeDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.employeesService.update(id, updateEmployeeDto, user);
  }

  @Delete(':id')
  @Permissions(P.EMPLOYEES_MANAGE)
  remove(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.employeesService.remove(id, user);
  }
}
