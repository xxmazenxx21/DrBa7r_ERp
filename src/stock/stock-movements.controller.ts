import { Controller, Get, Query } from '@nestjs/common';
import { StockService } from './stock.service';
import { StockMovementQueryDto } from './dto/stock-movement-query.dto';
import { ItemCardQueryDto } from './dto/item-card-query.dto';
import { Permissions } from '../decorators/permissions.decorator';
import { P } from '../utils/permissions/permissions';
import { CurrentUser } from '../decorators/current-user.decorator';
import type { AuthUser } from '../guards/auth.guard';

// Read only. There is NO POST: movements are written only by documents and
// by the product-inventory endpoints (opening / adjustment), via StockService.
@Controller('stock-movements')
export class StockMovementsController {
  constructor(private readonly stockService: StockService) {}

  @Get()
  @Permissions(P.STOCK_VIEW)
  findMovements(
    @Query() query: StockMovementQueryDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.stockService.findMovements(query, user);
  }

  @Get('item-card')
  @Permissions(P.STOCK_VIEW)
  itemCard(@Query() query: ItemCardQueryDto, @CurrentUser() user: AuthUser) {
    return this.stockService.itemCard(query, user);
  }
}
