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
import { BranchService } from './branch.service';
import { CreateBranchDto } from './dto/create-branch.dto';
import { UpdateBranchDto } from './dto/update-branch.dto';
import { AnyUser, Permissions } from '../decorators/permissions.decorator';
import { P } from '../utils/permissions/permissions';

@Controller('branch')
export class BranchController {
  constructor(private readonly branchService: BranchService) {}
  @Post()
  @Permissions(P.BRANCHES_MANAGE)
  create(
    @Body() createBranchDto: CreateBranchDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.branchService.create(createBranchDto, user);
  }

  @Get()
  @AnyUser()
  findAll() {
    return this.branchService.findAll();
  }

  @Get(':id')
  @AnyUser()
  findOne(@Param('id') id: string) {
    return this.branchService.findOne(id);
  }

  @Patch(':id')
  @Permissions(P.BRANCHES_MANAGE)
  update(
    @Param('id') id: string,
    @Body() updateBranchDto: UpdateBranchDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.branchService.update(id, updateBranchDto, user);
  }

  @Delete(':id')
  @Permissions(P.BRANCHES_MANAGE)
  remove(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.branchService.remove(id, user);
  }
}
