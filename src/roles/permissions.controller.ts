import { Controller, Get } from '@nestjs/common';
import { RolesService } from './roles.service';
import { Permissions } from '../decorators/permissions.decorator';
import { P } from '../utils/permissions/permissions';

// GET /permissions: the 62 permissions grouped, for the checkboxes of the roles screen.
@Controller('permissions')
export class PermissionsController {
  constructor(private readonly rolesService: RolesService) {}

  @Get()
  @Permissions(P.ROLES_MANAGE)
  findAll() {
    return this.rolesService.permissions();
  }
}
