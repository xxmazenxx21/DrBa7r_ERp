import { Controller, Get, Query } from '@nestjs/common';
import { StockService } from './stock.service';
import { StockMovementQueryDto } from './dto/stock-movement-query.dto';
import { ItemCardQueryDto } from './dto/item-card-query.dto';
import { Permissions } from '../decorators/permissions.decorator';
import { P } from '../utils/permissions/permissions';

// Read only. There is NO POST: movements are written only by documents and
// by the product-inventory endpoints (opening / adjustment), via StockService.
@Controller('stock-movements')
export class StockMovementsController {
  constructor(private readonly stockService: StockService) {}

  @Get()
  @Permissions(P.STOCK_VIEW)
  findMovements(@Query() query: StockMovementQueryDto) {
    return this.stockService.findMovements(query);
  }

  @Get('item-card')
  @Permissions(P.STOCK_VIEW)
  itemCard(@Query() query: ItemCardQueryDto) {
    return this.stockService.itemCard(query);
  }
}
