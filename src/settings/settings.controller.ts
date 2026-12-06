import { Body, Controller, Get, Patch } from '@nestjs/common';
import { SettingsService } from './settings.service';
import { UpdateSettingsDto } from './dto/update-settings.dto';
import { AnyUser, Permissions } from '../decorators/permissions.decorator';
import { CurrentUser } from '../decorators/current-user.decorator';
import type { AuthUser } from '../guards/auth.guard';
import { P } from '../utils/permissions/permissions';

@Controller('settings')
export class SettingsController {
  constructor(private readonly settingsService: SettingsService) {}

  // The company settings (one row): any logged-in user (the print header, decision 7).
  @Get()
  @AnyUser()
  find() {
    return this.settingsService.find();
  }

  @Patch()
  @Permissions(P.SETTINGS_MANAGE)
  update(@Body() dto: UpdateSettingsDto, @CurrentUser() user: AuthUser) {
    return this.settingsService.update(dto, user);
  }
}
