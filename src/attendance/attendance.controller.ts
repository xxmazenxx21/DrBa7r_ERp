import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { AttendanceService } from './attendance.service';
import { SaveAttendanceDto } from './dto/save-attendance.dto';
import { AttendanceQueryDto } from './dto/attendance-query.dto';
import { AttendanceSummaryQueryDto } from './dto/attendance-summary-query.dto';
import { Permissions } from '../decorators/permissions.decorator';
import { P } from '../utils/permissions/permissions';
import { CurrentUser } from '../decorators/current-user.decorator';
import type { AuthUser } from '../guards/auth.guard';

/** /attendance (الحضور, Week 11): the exceptions of each day. */
@Controller('attendance')
export class AttendanceController {
  constructor(private readonly attendance: AttendanceService) {}

  @Post()
  @Permissions(P.ATTENDANCE_MANAGE)
  save(@Body() dto: SaveAttendanceDto, @CurrentUser() user: AuthUser) {
    return this.attendance.save(dto, user);
  }

  @Get()
  @Permissions(P.ATTENDANCE_VIEW)
  findAll(@Query() query: AttendanceQueryDto, @CurrentUser() user: AuthUser) {
    return this.attendance.findAll(query, user);
  }

  // Static route: keep it BEFORE any /attendance/:id route
  @Get('summary')
  @Permissions(P.ATTENDANCE_VIEW)
  summary(
    @Query() query: AttendanceSummaryQueryDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.attendance.summary(query, user);
  }

  @Delete(':id')
  @Permissions(P.ATTENDANCE_MANAGE)
  remove(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.attendance.remove(id, user);
  }
}
