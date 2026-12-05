import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
} from '@nestjs/common';
import { ProductInventoryService } from './product-inventory.service';
import { CreateProductInventoryDto } from './dto/create-product-inventory.dto';
import { UpdateProductInventoryDto } from './dto/update-product-inventory.dto';
import { Permissions } from '../decorators/permissions.decorator';
import { P } from '../utils/permissions/permissions';
import { CurrentUser } from '../decorators/current-user.decorator';
import type { AuthUser } from '../guards/auth.guard';

@Controller('product-inventory')
export class ProductInventoryController {
  constructor(
    private readonly productInventoryService: ProductInventoryService,
  ) {}

  @Post('inventory/:inventoryId')
  @Permissions(P.STOCK_ADJUST)
  create(
    @Param('inventoryId') inventoryId: string,
    @Body() createProductInventoryDto: CreateProductInventoryDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.productInventoryService.create(
      inventoryId,
      createProductInventoryDto,
      user,
    );
  }

  @Get('inventory/:inventoryId')
  @Permissions(P.STOCK_VIEW)
  findAllByInventoryId(
    @Param('inventoryId') inventoryId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.productInventoryService.findAllByInventoryId(inventoryId, user);
  }

  @Get(':id')
  @Permissions(P.STOCK_VIEW)
  findOne(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.productInventoryService.findOne(id, user);
  }

  @Patch(':id')
  @Permissions(P.STOCK_ADJUST)
  update(
    @Param('id') id: string,
    @Body() updateProductInventoryDto: UpdateProductInventoryDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.productInventoryService.update(
      id,
      updateProductInventoryDto,
      user,
    );
  }

  @Delete(':id')
  @Permissions(P.STOCK_ADJUST)
  remove(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.productInventoryService.remove(id, user);
  }
}
