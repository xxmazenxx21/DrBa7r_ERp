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
import { SupplierService } from './supplier.service';
import { CreateSupplierDto } from './dto/create-supplier.dto';
import { UpdateSupplierDto } from './dto/update-supplier.dto';
import { Permissions } from '../decorators/permissions.decorator';
import { P } from '../utils/permissions/permissions';
import { StatementQueryDto } from '../utils/dto/statement-query.dto';
import { CurrentUser } from '../decorators/current-user.decorator';

@Controller('supplier')
export class SupplierController {
  constructor(private readonly supplierService: SupplierService) {}

  @Post()
  @Permissions(P.SUPPLIERS_MANAGE)
  create(
    @Body() createSupplierDto: CreateSupplierDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.supplierService.create(createSupplierDto, user);
  }

  @Get()
  @Permissions(P.SUPPLIERS_VIEW)
  findAll() {
    return this.supplierService.findAll();
  }

  // كشف حساب (Week 4 Task 8)
  @Get(':id/statement')
  @Permissions(P.REPORTS_ACCOUNTS)
  statement(@Param('id') id: string, @Query() query: StatementQueryDto) {
    return this.supplierService.statement(id, query);
  }

  @Get(':id')
  @Permissions(P.SUPPLIERS_VIEW)
  findOne(@Param('id') id: string) {
    return this.supplierService.findOne(id);
  }

  @Patch(':id')
  @Permissions(P.SUPPLIERS_MANAGE)
  update(
    @Param('id') id: string,
    @Body() updateSupplierDto: UpdateSupplierDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.supplierService.update(id, updateSupplierDto, user);
  }

  @Delete(':id')
  @Permissions(P.SUPPLIERS_MANAGE)
  remove(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.supplierService.remove(id, user);
  }
}
