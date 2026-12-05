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
    @CurrentUser('sub') userId: string,
  ) {
    return this.productInventoryService.create(
      inventoryId,
      createProductInventoryDto,
      userId,
    );
  }

  @Get('inventory/:inventoryId')
  @Permissions(P.STOCK_VIEW)
  findAllByInventoryId(@Param('inventoryId') inventoryId: string) {
    return this.productInventoryService.findAllByInventoryId(inventoryId);
  }

  @Get(':id')
  @Permissions(P.STOCK_VIEW)
  findOne(@Param('id') id: string) {
    return this.productInventoryService.findOne(id);
  }

  @Patch(':id')
  @Permissions(P.STOCK_ADJUST)
  update(
    @Param('id') id: string,
    @Body() updateProductInventoryDto: UpdateProductInventoryDto,
    @CurrentUser('sub') userId: string,
  ) {
    return this.productInventoryService.update(
      id,
      updateProductInventoryDto,
      userId,
    );
  }

  @Delete(':id')
  @Permissions(P.STOCK_ADJUST)
  remove(@Param('id') id: string, @CurrentUser('sub') userId: string) {
    return this.productInventoryService.remove(id, userId);
  }
}
