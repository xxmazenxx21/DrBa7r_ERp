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
import { Permissions } from '../decorators/permissions.decorator';
import { P } from '../utils/permissions/permissions';
import { StatementQueryDto } from '../utils/dto/statement-query.dto';
import { CurrentUser } from '../decorators/current-user.decorator';

@Controller('customer')
export class CustomerController {
  constructor(private readonly customerService: CustomerService) {}

  @Post()
  @Permissions(P.CUSTOMERS_MANAGE)
  create(
    @Body() createCustomerDto: CreateCustomerDto,
    @CurrentUser('sub') userId: string,
  ) {
    return this.customerService.create(createCustomerDto, userId);
  }

  @Get()
  @Permissions(P.CUSTOMERS_VIEW)
  findAll() {
    return this.customerService.findAll();
  }

  // كشف حساب (Week 4 Task 8)
  @Get(':id/statement')
  @Permissions(P.REPORTS_ACCOUNTS)
  statement(@Param('id') id: string, @Query() query: StatementQueryDto) {
    return this.customerService.statement(id, query);
  }

  @Get(':id')
  @Permissions(P.CUSTOMERS_VIEW)
  findOne(@Param('id') id: string) {
    return this.customerService.findOne(id);
  }

  @Patch(':id')
  @Permissions(P.CUSTOMERS_MANAGE)
  update(
    @Param('id') id: string,
    @Body() updateCustomerDto: UpdateCustomerDto,
    @CurrentUser('sub') userId: string,
  ) {
    return this.customerService.update(id, updateCustomerDto, userId);
  }

  @Delete(':id')
  @Permissions(P.CUSTOMERS_MANAGE)
  remove(@Param('id') id: string) {
    return this.customerService.remove(id);
  }
}
