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
import { VouchersService } from './vouchers.service';
import { CreateVoucherDto } from './dto/create-voucher.dto';
import { UpdateVoucherDto } from './dto/update-voucher.dto';
import { VoucherQueryDto } from './dto/voucher-query.dto';
import { Roles } from '../decorators/roles.decorator';
import { CurrentUser } from '../decorators/current-user.decorator';
import { Role } from '../utils/enum/enum';
import { VoucherType } from '../../generated/prisma/enums.js';

const TYPE = VoucherType.PAYMENT;

/**
 * /payment-vouchers (سندات الصرف, numbers PV-2026-000001). Thin: every route calls
 * VouchersService with the type PAYMENT; a voucher of the other type is 404.
 */
@Controller('payment-vouchers')
export class PaymentVouchersController {
  constructor(private readonly vouchers: VouchersService) {}

  @Post()
  @Roles(Role.SUPERADMIN)
  create(@Body() dto: CreateVoucherDto, @CurrentUser('sub') userId: string) {
    return this.vouchers.create(TYPE, dto, userId);
  }

  @Get()
  @Roles(Role.SUPERADMIN)
  findAll(@Query() query: VoucherQueryDto) {
    return this.vouchers.findAll(TYPE, query);
  }

  @Get(':id')
  @Roles(Role.SUPERADMIN)
  findOne(@Param('id') id: string) {
    return this.vouchers.findOne(TYPE, id);
  }

  @Patch(':id')
  @Roles(Role.SUPERADMIN)
  update(
    @Param('id') id: string,
    @Body() dto: UpdateVoucherDto,
    @CurrentUser('sub') userId: string,
  ) {
    return this.vouchers.update(TYPE, id, dto, userId);
  }

  @Delete(':id')
  @Roles(Role.SUPERADMIN)
  remove(@Param('id') id: string, @CurrentUser('sub') userId: string) {
    return this.vouchers.remove(TYPE, id, userId);
  }

  @Post(':id/post')
  @Roles(Role.SUPERADMIN)
  post(@Param('id') id: string, @CurrentUser('sub') userId: string) {
    return this.vouchers.post(TYPE, id, userId);
  }

  @Post(':id/cancel')
  @Roles(Role.SUPERADMIN)
  cancel(@Param('id') id: string, @CurrentUser('sub') userId: string) {
    return this.vouchers.cancel(TYPE, id, userId);
  }
}
