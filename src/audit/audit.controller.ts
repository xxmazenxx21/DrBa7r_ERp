import { Controller, Get, Query } from '@nestjs/common';
import { AuditService } from './audit.service';
import { AuditLogQueryDto } from './dto/audit-log-query.dto';
import { Permissions } from '../decorators/permissions.decorator';
import { P } from '../utils/permissions/permissions';

@Controller('audit-logs')
export class AuditController {
  constructor(private readonly auditService: AuditService) {}

  // The audit log (سجل العمليات): newest first, paginated, exact filters.
  @Get()
  @Permissions(P.AUDIT_VIEW)
  findAll(@Query() query: AuditLogQueryDto) {
    return this.auditService.findAll(query);
  }
}
