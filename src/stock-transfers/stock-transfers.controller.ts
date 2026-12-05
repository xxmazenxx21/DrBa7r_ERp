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
import { StockTransfersService } from './stock-transfers.service';
import { CreateStockTransferDto } from './dto/create-stock-transfer.dto';
import { UpdateStockTransferDto } from './dto/update-stock-transfer.dto';
import { StockTransferQueryDto } from './dto/stock-transfer-query.dto';
import { Permissions } from '../decorators/permissions.decorator';
import { P } from '../utils/permissions/permissions';
import { CurrentUser } from '../decorators/current-user.decorator';
import type { AuthUser } from '../guards/auth.guard';

@Controller('stock-transfers')
export class StockTransfersController {
  constructor(private readonly stockTransfersService: StockTransfersService) {}

  @Post()
  @Permissions(P.STOCK_TRANSFERS_CREATE)
  create(@Body() dto: CreateStockTransferDto, @CurrentUser() user: AuthUser) {
    return this.stockTransfersService.create(dto, user);
  }

  @Get()
  @Permissions(P.STOCK_TRANSFERS_VIEW)
  findAll(
    @Query() query: StockTransferQueryDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.stockTransfersService.findAll(query, user);
  }

  @Get(':id')
  @Permissions(P.STOCK_TRANSFERS_VIEW)
  findOne(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.stockTransfersService.findOne(id, user);
  }

  @Patch(':id')
  @Permissions(P.STOCK_TRANSFERS_CREATE)
  update(
    @Param('id') id: string,
    @Body() dto: UpdateStockTransferDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.stockTransfersService.update(id, dto, user);
  }

  @Delete(':id')
  @Permissions(P.STOCK_TRANSFERS_CREATE)
  remove(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.stockTransfersService.remove(id, user);
  }

  @Post(':id/post')
  @Permissions(P.STOCK_TRANSFERS_POST)
  post(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.stockTransfersService.post(id, user);
  }

  @Post(':id/cancel')
  @Permissions(P.STOCK_TRANSFERS_CANCEL)
  cancel(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.stockTransfersService.cancel(id, user);
  }
}
