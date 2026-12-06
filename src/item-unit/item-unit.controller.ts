import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
} from '@nestjs/common';
import type { AuthUser } from '../guards/auth.guard';
import { CurrentUser } from '../decorators/current-user.decorator';
import { ItemUnitService } from './item-unit.service';
import { CreateItemUnitDto } from './dto/create-item-unit.dto';
import { UpdateItemUnitDto } from './dto/update-item-unit.dto';
import { AnyUser, Permissions } from '../decorators/permissions.decorator';
import { P } from '../utils/permissions/permissions';

@Controller('item-unit')
export class ItemUnitController {
  constructor(private readonly itemUnitService: ItemUnitService) {}

  @Post()
  @Permissions(P.PRODUCTS_MANAGE)
  create(
    @Body() createItemUnitDto: CreateItemUnitDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.itemUnitService.create(createItemUnitDto, user);
  }

  @Get()
  @AnyUser()
  findAll() {
    return this.itemUnitService.findAll();
  }

  @Get(':id')
  @AnyUser()
  findOne(@Param('id') id: string) {
    return this.itemUnitService.findOne(id);
  }

  @Patch(':id')
  @Permissions(P.PRODUCTS_MANAGE)
  update(
    @Param('id') id: string,
    @Body() updateItemUnitDto: UpdateItemUnitDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.itemUnitService.update(id, updateItemUnitDto, user);
  }

  @Delete(':id')
  @Permissions(P.PRODUCTS_MANAGE)
  remove(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.itemUnitService.remove(id, user);
  }
}
