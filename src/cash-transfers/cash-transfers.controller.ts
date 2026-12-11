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
import { CashTransfersService } from './cash-transfers.service';
import { CreateCashTransferDto } from './dto/create-cash-transfer.dto';
import { UpdateCashTransferDto } from './dto/update-cash-transfer.dto';
import { CashTransferQueryDto } from './dto/cash-transfer-query.dto';
import { Permissions } from '../decorators/permissions.decorator';
import { P } from '../utils/permissions/permissions';
import { CurrentUser } from '../decorators/current-user.decorator';
import type { AuthUser } from '../guards/auth.guard';

/** /cash-transfers (تحويل النقدية, numbers CT-2026-000001), Week 8 Task 1. */
@Controller('cash-transfers')
export class CashTransfersController {
  constructor(private readonly transfers: CashTransfersService) {}

  @Post()
  @Permissions(P.CASH_TRANSFERS_CREATE)
  create(@Body() dto: CreateCashTransferDto, @CurrentUser() user: AuthUser) {
    return this.transfers.create(dto, user);
  }

  @Get()
  @Permissions(P.CASH_TRANSFERS_VIEW)
  findAll(@Query() query: CashTransferQueryDto, @CurrentUser() user: AuthUser) {
    return this.transfers.findAll(query, user);
  }

  @Get(':id')
  @Permissions(P.CASH_TRANSFERS_VIEW)
  findOne(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.transfers.findOne(id, user);
  }

  @Patch(':id')
  @Permissions(P.CASH_TRANSFERS_CREATE)
  update(
    @Param('id') id: string,
    @Body() dto: UpdateCashTransferDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.transfers.update(id, dto, user);
  }

  @Delete(':id')
  @Permissions(P.CASH_TRANSFERS_CREATE)
  remove(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.transfers.remove(id, user);
  }

  @Post(':id/post')
  @Permissions(P.CASH_TRANSFERS_POST)
  post(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.transfers.post(id, user);
  }

  @Post(':id/cancel')
  @Permissions(P.CASH_TRANSFERS_CANCEL)
  cancel(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.transfers.cancel(id, user);
  }
}
