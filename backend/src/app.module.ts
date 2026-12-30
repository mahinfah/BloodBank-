import { Module, ValidationPipe } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER, APP_PIPE } from '@nestjs/core';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AdminModule } from './admin/admin.module.js';
import { AuthModule } from './auth/auth.module.js';
import { BloodRequestsModule } from './blood-requests/blood-requests.module.js';
import { CampRegistrationsModule } from './camp-registrations/camp-registrations.module.js';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter.js';
import { envSchema } from './config/env.js';
import { CoreModule } from './core/core.module.js';
import { DashboardModule } from './dashboard/dashboard.module.js';
import { databaseOptions } from './database/options.js';
import { DonationCampsModule } from './donation-camps/donation-camps.module.js';
import { DonationsModule } from './donations/donations.module.js';
import { DonorCirclesModule } from './donor-circles/donor-circles.module.js';
import { DonorsModule } from './donors/donors.module.js';
import { HealthController } from './health/health.controller.js';
import { InventoryThresholdsModule } from './inventory-thresholds/inventory-thresholds.module.js';
import { InventoryTransactionsModule } from './inventory-transactions/inventory-transactions.module.js';
import { InventoryModule } from './inventory/inventory.module.js';
import { JobsService } from './jobs/jobs.service.js';
import { PatientsModule } from './patients/patients.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validationSchema: envSchema }),
    TypeOrmModule.forRootAsync({ useFactory: () => databaseOptions() }),
    CoreModule,
    AuthModule,
    DonorsModule,
    PatientsModule,
    BloodRequestsModule,
    DonorCirclesModule,
    InventoryModule,
    InventoryThresholdsModule,
    InventoryTransactionsModule,
    DonationsModule,
    DonationCampsModule,
    CampRegistrationsModule,
    AdminModule,
    DashboardModule,
  ],
  controllers: [HealthController],
  providers: [
    JobsService,
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
    {
      provide: APP_PIPE,
      useFactory: () =>
        new ValidationPipe({
          whitelist: true,
          forbidNonWhitelisted: true,
          transform: true,
        }),
    },
  ],
})
export class AppModule {}
