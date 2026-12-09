import { Body, Controller, Delete, Param, Patch } from '@nestjs/common';
import { VehiclesService } from './vehicles.service';
import { UpdateVehicleDocumentDto } from './dto/update-vehicle-document.dto';
import { Permissions } from '../decorators/permissions.decorator';
import { P } from '../utils/permissions/permissions';
import { CurrentUser } from '../decorators/current-user.decorator';
import type { AuthUser } from '../guards/auth.guard';

/** /vehicle-documents/:id (Week 7 Task 1): edit (= renew) or delete one document. */
@Controller('vehicle-documents')
export class VehicleDocumentsController {
  constructor(private readonly vehicles: VehiclesService) {}

  @Patch(':id')
  @Permissions(P.VEHICLES_MANAGE)
  update(
    @Param('id') id: string,
    @Body() dto: UpdateVehicleDocumentDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.vehicles.updateDocument(id, dto, user);
  }

  @Delete(':id')
  @Permissions(P.VEHICLES_MANAGE)
  remove(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.vehicles.removeDocument(id, user);
  }
}
