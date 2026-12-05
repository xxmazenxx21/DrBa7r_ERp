import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { RolesService } from './roles.service';
import { CreateRoleDto } from './dto/create-role.dto';
import { UpdateRoleDto } from './dto/update-role.dto';
import {
  Permissions,
  PermissionsAny,
} from '../decorators/permissions.decorator';
import { P } from '../utils/permissions/permissions';

@Controller('roles')
export class RolesController {
  constructor(private readonly rolesService: RolesService) {}

  @Post()
  @Permissions(P.ROLES_MANAGE)
  create(@Body() dto: CreateRoleDto) {
    return this.rolesService.create(dto);
  }

  // Also the role dropdown of the users screen, so users.manage is enough.
  @Get()
  @PermissionsAny(P.ROLES_MANAGE, P.USERS_MANAGE)
  findAll() {
    return this.rolesService.findAll();
  }

  @Get(':id')
  @Permissions(P.ROLES_MANAGE)
  findOne(@Param('id') id: string) {
    return this.rolesService.findOne(id);
  }

  @Patch(':id')
  @Permissions(P.ROLES_MANAGE)
  update(@Param('id') id: string, @Body() dto: UpdateRoleDto) {
    return this.rolesService.update(id, dto);
  }

  @Delete(':id')
  @Permissions(P.ROLES_MANAGE)
  remove(@Param('id') id: string) {
    return this.rolesService.remove(id);
  }
}
