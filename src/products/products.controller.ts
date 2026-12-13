import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
} from '@nestjs/common';
import { ProductsService } from './products.service';
import { CreateProductDto } from './dto/create-product.dto';
import { UpdateProductDto } from './dto/update-product.dto';
import { UpdateProductsTaxDto } from './dto/update-products-tax.dto';
import { Permissions } from '../decorators/permissions.decorator';
import { P } from '../utils/permissions/permissions';
import { CurrentUser } from '../decorators/current-user.decorator';
import type { AuthUser } from '../guards/auth.guard';

@Controller('products')
export class ProductsController {
  constructor(private readonly productsService: ProductsService) {}

  @Post()
  @Permissions(P.PRODUCTS_MANAGE)
  create(
    @Body() createProductDto: CreateProductDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.productsService.create(createProductDto, user);
  }

  @Get()
  @Permissions(P.PRODUCTS_VIEW)
  findAll() {
    return this.productsService.findAll();
  }

  // Week 5 Task 8: the scanner. Declared BEFORE ':id'.
  @Get('barcode/:barcode')
  @Permissions(P.PRODUCTS_VIEW)
  findByBarcode(@Param('barcode') barcode: string) {
    return this.productsService.findByBarcode(barcode);
  }

  @Get(':id')
  @Permissions(P.PRODUCTS_VIEW)
  findOne(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.productsService.findOne(id, user);
  }

  // Week 9 Task 1: one tax rate for many products. Declared BEFORE ':id'.
  @Patch('tax-percent')
  @Permissions(P.PRODUCTS_MANAGE)
  updateTaxPercent(
    @Body() dto: UpdateProductsTaxDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.productsService.updateTaxPercent(dto, user);
  }

  @Patch(':id')
  @Permissions(P.PRODUCTS_MANAGE)
  update(
    @Param('id') id: string,
    @Body() updateProductDto: UpdateProductDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.productsService.update(id, updateProductDto, user);
  }

  @Delete(':id')
  @Permissions(P.PRODUCTS_MANAGE)
  remove(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.productsService.remove(id, user);
  }
}
