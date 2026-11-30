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
import { SupplierService } from './supplier.service';
import { CreateSupplierDto } from './dto/create-supplier.dto';
import { UpdateSupplierDto } from './dto/update-supplier.dto';
import { Roles } from '../decorators/roles.decorator';
import { StatementQueryDto } from '../utils/dto/statement-query.dto';
import { Role } from '../utils/enum/enum';
import { CurrentUser } from '../decorators/current-user.decorator';

@Controller('supplier')
export class SupplierController {
  constructor(private readonly supplierService: SupplierService) {}

  @Post()
  @Roles(Role.SUPERADMIN)
  create(
    @Body() createSupplierDto: CreateSupplierDto,
    @CurrentUser('sub') userId: string,
  ) {
    return this.supplierService.create(createSupplierDto, userId);
  }

  @Get()
  @Roles(Role.SUPERADMIN)
  findAll() {
    return this.supplierService.findAll();
  }

  // كشف حساب (Week 4 Task 8)
  @Get(':id/statement')
  @Roles(Role.SUPERADMIN)
  statement(@Param('id') id: string, @Query() query: StatementQueryDto) {
    return this.supplierService.statement(id, query);
  }

  @Get(':id')
  @Roles(Role.SUPERADMIN)
  findOne(@Param('id') id: string) {
    return this.supplierService.findOne(id);
  }

  @Patch(':id')
  @Roles(Role.SUPERADMIN)
  update(
    @Param('id') id: string,
    @Body() updateSupplierDto: UpdateSupplierDto,
    @CurrentUser('sub') userId: string,
  ) {
    return this.supplierService.update(id, updateSupplierDto, userId);
  }

  @Delete(':id')
  @Roles(Role.SUPERADMIN)
  remove(@Param('id') id: string) {
    return this.supplierService.remove(id);
  }
}
