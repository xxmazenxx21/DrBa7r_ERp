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

@Controller('stock-transfers')
export class StockTransfersController {
  constructor(private readonly stockTransfersService: StockTransfersService) {}

  @Post()
  @Permissions(P.STOCK_TRANSFERS_CREATE)
  create(
    @Body() dto: CreateStockTransferDto,
    @CurrentUser('sub') userId: string,
  ) {
    return this.stockTransfersService.create(dto, userId);
  }

  @Get()
  @Permissions(P.STOCK_TRANSFERS_VIEW)
  findAll(@Query() query: StockTransferQueryDto) {
    return this.stockTransfersService.findAll(query);
  }

  @Get(':id')
  @Permissions(P.STOCK_TRANSFERS_VIEW)
  findOne(@Param('id') id: string) {
    return this.stockTransfersService.findOne(id);
  }

  @Patch(':id')
  @Permissions(P.STOCK_TRANSFERS_CREATE)
  update(
    @Param('id') id: string,
    @Body() dto: UpdateStockTransferDto,
    @CurrentUser('sub') userId: string,
  ) {
    return this.stockTransfersService.update(id, dto, userId);
  }

  @Delete(':id')
  @Permissions(P.STOCK_TRANSFERS_CREATE)
  remove(@Param('id') id: string) {
    return this.stockTransfersService.remove(id);
  }

  @Post(':id/post')
  @Permissions(P.STOCK_TRANSFERS_POST)
  post(@Param('id') id: string, @CurrentUser('sub') userId: string) {
    return this.stockTransfersService.post(id, userId);
  }

  @Post(':id/cancel')
  @Permissions(P.STOCK_TRANSFERS_CANCEL)
  cancel(@Param('id') id: string, @CurrentUser('sub') userId: string) {
    return this.stockTransfersService.cancel(id, userId);
  }
}
