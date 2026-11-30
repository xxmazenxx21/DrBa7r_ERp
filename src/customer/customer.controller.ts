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
import { CustomerService } from './customer.service';
import { CreateCustomerDto } from './dto/create-customer.dto';
import { UpdateCustomerDto } from './dto/update-customer.dto';
import { Roles } from '../decorators/roles.decorator';
import { StatementQueryDto } from '../utils/dto/statement-query.dto';
import { Role } from '../utils/enum/enum';
import { CurrentUser } from '../decorators/current-user.decorator';

@Controller('customer')
export class CustomerController {
  constructor(private readonly customerService: CustomerService) {}

  @Post()
  @Roles(Role.SUPERADMIN)
  create(
    @Body() createCustomerDto: CreateCustomerDto,
    @CurrentUser('sub') userId: string,
  ) {
    return this.customerService.create(createCustomerDto, userId);
  }

  @Get()
  @Roles(Role.SUPERADMIN)
  findAll() {
    return this.customerService.findAll();
  }

  // كشف حساب (Week 4 Task 8)
  @Get(':id/statement')
  @Roles(Role.SUPERADMIN)
  statement(@Param('id') id: string, @Query() query: StatementQueryDto) {
    return this.customerService.statement(id, query);
  }

  @Get(':id')
  @Roles(Role.SUPERADMIN)
  findOne(@Param('id') id: string) {
    return this.customerService.findOne(id);
  }

  @Patch(':id')
  @Roles(Role.SUPERADMIN)
  update(
    @Param('id') id: string,
    @Body() updateCustomerDto: UpdateCustomerDto,
    @CurrentUser('sub') userId: string,
  ) {
    return this.customerService.update(id, updateCustomerDto, userId);
  }

  @Delete(':id')
  @Roles(Role.SUPERADMIN)
  remove(@Param('id') id: string) {
    return this.customerService.remove(id);
  }
}
