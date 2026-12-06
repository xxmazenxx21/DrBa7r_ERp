import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  Query,
} from '@nestjs/common';
import type { AuthUser } from '../guards/auth.guard';
import { CurrentUser } from '../decorators/current-user.decorator';
import { InventoryService } from './inventory.service';
import { CreateInventoryDto } from './dto/create-inventory.dto';
import { UpdateInventoryDto } from './dto/update-inventory.dto';
import { AnyUser, Permissions } from '../decorators/permissions.decorator';
import { P } from '../utils/permissions/permissions';
import { BranchFilterDto } from '../utils/dto/branch-filter.dto';

@Controller('inventory')
export class InventoryController {
  constructor(private readonly inventoryService: InventoryService) {}

  @Post('branch/:branchId')
  @Permissions(P.WAREHOUSES_MANAGE)
  create(
    @Param('branchId') branchId: string,
    @Body() createInventoryDto: CreateInventoryDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.inventoryService.create(branchId, createInventoryDto, user);
  }

  @Get('branch/:branchId')
  @AnyUser()
  findAllByBranchId(@Param('branchId') branchId: string) {
    return this.inventoryService.findAllByBranchId(branchId);
  }

  // GET /inventory  or  GET /inventory?branchId=...  (must stay BEFORE @Get(':id'))
  @Get()
  @AnyUser()
  findAll(@Query() query: BranchFilterDto) {
    return this.inventoryService.findAll(query.branchId);
  }

  @Get(':id')
  @AnyUser()
  findOne(@Param('id') id: string) {
    return this.inventoryService.findOne(id);
  }

  @Patch(':id')
  @Permissions(P.WAREHOUSES_MANAGE)
  update(
    @Param('id') id: string,
    @Body() updateInventoryDto: UpdateInventoryDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.inventoryService.update(id, updateInventoryDto, user);
  }

  @Delete(':id')
  @Permissions(P.WAREHOUSES_MANAGE)
  remove(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.inventoryService.remove(id, user);
  }
}
