import { Controller, Get, Query } from '@nestjs/common';
import { Roles } from '../auth/roles.decorator.js';
import { Role } from '../db/index.js';
import { AuditService } from './audit.service.js';
import { QueryAuditDto } from './dtos/query-audit.dto.js';

/** Read only. Nobody can add or edit log entries through the API. */
@Controller('audit-logs')
@Roles(Role.ADMIN)
export class AuditLogsController {
  constructor(private readonly audit: AuditService) {}

  @Get()
  find(@Query() q: QueryAuditDto) {
    return this.audit.find(q);
  }
}
