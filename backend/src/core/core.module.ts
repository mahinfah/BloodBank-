import { Global, Module } from '@nestjs/common';
import { AuditLogsController } from '../audit-logs/audit-logs.controller.js';
import { AuditService } from '../audit-logs/audit.service.js';
import { EligibilityService } from '../donors/eligibility.service.js';
import { StockService } from '../inventory/stock.service.js';
import { NotificationSender } from '../notifications/notification-sender.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { PushController } from '../notifications/push.controller.js';
import { SettingsController } from '../settings/settings.controller.js';
import { SettingsService } from '../settings/settings.service.js';
import { DonorSearchService } from '../matching/donor-search.service.js';
import { RequestFlowService } from '../matching/request-flow.service.js';
import { StockSearchService } from '../matching/stock-search.service.js';

const shared = [
  AuditService,
  SettingsService,
  NotificationsService,
  NotificationSender,
  StockService,
  EligibilityService,
  StockSearchService,
  DonorSearchService,
  RequestFlowService,
];

/** The shared engine that every role's module uses. */
@Global()
@Module({
  controllers: [AuditLogsController, PushController, SettingsController],
  providers: shared,
  exports: shared,
})
export class CoreModule {}
