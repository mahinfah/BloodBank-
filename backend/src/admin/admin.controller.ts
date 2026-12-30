import { Controller, Get } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { Roles } from '../auth/roles.decorator.js';
import { Role } from '../db/index.js';

@Controller('admin')
@Roles(Role.ADMIN)
export class AdminController {
  constructor(private readonly dataSource: DataSource) {}

  @Get('stats')
  async stats() {
    const [row] = await this.dataSource.query(`
      SELECT
        (SELECT count(*)::int FROM blood_requests
          WHERE status IN ('PENDING_VERIFICATION','OPEN','STOCK_HELD','SEARCHING','MATCHED')) AS "openRequests",
        (SELECT count(*)::int FROM blood_requests
          WHERE status = 'PENDING_VERIFICATION') AS "waitingForApproval",
        (SELECT count(*)::int FROM blood_requests WHERE status = 'FULFILLED') AS "fulfilledRequests",
        (SELECT count(*)::int FROM blood_requests WHERE status = 'EXPIRED') AS "expiredRequests",
        (SELECT round(avg(extract(epoch FROM finished_at - created_at)) / 60)::int
           FROM blood_requests WHERE status = 'FULFILLED') AS "averageMinutesToCover",
        (SELECT count(*)::int FROM inventory_thresholds t
          LEFT JOIN blood_inventory i ON i.hospital_id = t.hospital_id
            AND i.blood_group = t.blood_group AND i.component_type = t.component_type
          WHERE COALESCE(i.units_available - i.units_on_hold, 0) < t.min_units) AS "lowStockItems",
        (SELECT count(*)::int FROM users WHERE role = 'DONOR' AND is_active) AS "activeDonors",
        (SELECT count(*)::int FROM hospitals WHERE is_verified) AS "verifiedHospitals",
        (SELECT count(*)::int FROM abuse_reports WHERE status IN ('OPEN','UNDER_REVIEW')) AS "openReports",
        (SELECT count(*)::int FROM notifications WHERE status = 'FAILED') AS "failedAlerts"`);
    return row;
  }
}
