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
import { StockCountsService } from './stock-counts.service';
import { CreateStockCountDto } from './dto/create-stock-count.dto';
import { UpdateStockCountDto } from './dto/update-stock-count.dto';
import { UpdateStockCountLinesDto } from './dto/update-stock-count-lines.dto';
import { StockCountQueryDto } from './dto/stock-count-query.dto';
import { Permissions } from '../decorators/permissions.decorator';
import { P } from '../utils/permissions/permissions';
import { CurrentUser } from '../decorators/current-user.decorator';

// No /:id/cancel on purpose: a POSTED count is final (Week 3 decision 3).
@Controller('stock-counts')
export class StockCountsController {
  constructor(private readonly stockCountsService: StockCountsService) {}

  @Post()
  @Permissions(P.STOCK_COUNTS_CREATE)
  create(@Body() dto: CreateStockCountDto, @CurrentUser('sub') userId: string) {
    return this.stockCountsService.create(dto, userId);
  }

  @Get()
  @Permissions(P.STOCK_COUNTS_VIEW)
  findAll(@Query() query: StockCountQueryDto) {
    return this.stockCountsService.findAll(query);
  }

  @Get(':id')
  @Permissions(P.STOCK_COUNTS_VIEW)
  findOne(@Param('id') id: string) {
    return this.stockCountsService.findOne(id);
  }

  // before PATCH :id
  @Patch(':id/lines')
  @Permissions(P.STOCK_COUNTS_CREATE)
  updateLines(
    @Param('id') id: string,
    @Body() dto: UpdateStockCountLinesDto,
    @CurrentUser('sub') userId: string,
  ) {
    return this.stockCountsService.updateLines(id, dto, userId);
  }

  @Patch(':id')
  @Permissions(P.STOCK_COUNTS_CREATE)
  update(
    @Param('id') id: string,
    @Body() dto: UpdateStockCountDto,
    @CurrentUser('sub') userId: string,
  ) {
    return this.stockCountsService.update(id, dto, userId);
  }

  @Delete(':id')
  @Permissions(P.STOCK_COUNTS_CREATE)
  remove(@Param('id') id: string) {
    return this.stockCountsService.remove(id);
  }

  @Post(':id/post')
  @Permissions(P.STOCK_COUNTS_POST)
  post(@Param('id') id: string, @CurrentUser('sub') userId: string) {
    return this.stockCountsService.post(id, userId);
  }
}
