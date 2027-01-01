import { Controller, Get, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import { Roles } from '../auth/roles.decorator.js';
import {
  actorOf,
  assertHospitalAccess,
} from '../common/utils/hospital-scope.js';
import { Role } from '../db/index.js';
import { ChartPeriodDto, StockChartDto } from './dashboard.dto.js';
import { DashboardService } from './dashboard.service.js';

/** The charts of each role's dashboard. People see their own numbers only. */
@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @Get('donor')
  @Roles(Role.DONOR)
  donor(@Query() q: ChartPeriodDto, @Req() req: Request) {
    return this.dashboard.donor(actorOf(req).id, q);
  }

  @Get('requester')
  @Roles(Role.REQUESTER)
  requester(@Query() q: ChartPeriodDto, @Req() req: Request) {
    return this.dashboard.requester(actorOf(req).id, q);
  }

  @Get('staff')
  @Roles(Role.HOSPITAL_STAFF)
  staff(@Query() q: StockChartDto, @Req() req: Request) {
    return this.dashboard.staff(assertHospitalAccess(actorOf(req)), q);
  }

  @Get('admin')
  @Roles(Role.ADMIN)
  admin(@Query() q: StockChartDto) {
    return this.dashboard.admin(q);
  }
}
