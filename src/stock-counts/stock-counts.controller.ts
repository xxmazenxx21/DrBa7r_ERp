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
import type { AuthUser } from '../guards/auth.guard';

// No /:id/cancel on purpose: a POSTED count is final (Week 3 decision 3).
@Controller('stock-counts')
export class StockCountsController {
  constructor(private readonly stockCountsService: StockCountsService) {}

  @Post()
  @Permissions(P.STOCK_COUNTS_CREATE)
  create(@Body() dto: CreateStockCountDto, @CurrentUser() user: AuthUser) {
    return this.stockCountsService.create(dto, user);
  }

  @Get()
  @Permissions(P.STOCK_COUNTS_VIEW)
  findAll(@Query() query: StockCountQueryDto, @CurrentUser() user: AuthUser) {
    return this.stockCountsService.findAll(query, user);
  }

  @Get(':id')
  @Permissions(P.STOCK_COUNTS_VIEW)
  findOne(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.stockCountsService.findOne(id, user);
  }

  // before PATCH :id
  @Patch(':id/lines')
  @Permissions(P.STOCK_COUNTS_CREATE)
  updateLines(
    @Param('id') id: string,
    @Body() dto: UpdateStockCountLinesDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.stockCountsService.updateLines(id, dto, user);
  }

  @Patch(':id')
  @Permissions(P.STOCK_COUNTS_CREATE)
  update(
    @Param('id') id: string,
    @Body() dto: UpdateStockCountDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.stockCountsService.update(id, dto, user);
  }

  @Delete(':id')
  @Permissions(P.STOCK_COUNTS_CREATE)
  remove(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.stockCountsService.remove(id, user);
  }

  @Post(':id/post')
  @Permissions(P.STOCK_COUNTS_POST)
  post(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.stockCountsService.post(id, user);
  }
}
