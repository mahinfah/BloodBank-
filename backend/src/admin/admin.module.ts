import { Module } from '@nestjs/common';
import { HospitalsController } from '../hospitals/hospitals.controller.js';
import { HospitalsService } from '../hospitals/hospitals.service.js';
import {
  AbuseReportsController,
  BlocksController,
} from '../safety/safety.controller.js';
import { SafetyService } from '../safety/safety.service.js';
import { UsersController } from '../users/users.controller.js';
import { UsersService } from '../users/users.service.js';
import { AdminController } from './admin.controller.js';

@Module({
  controllers: [
    AdminController,
    HospitalsController,
    UsersController,
    AbuseReportsController,
    BlocksController,
  ],
  providers: [HospitalsService, UsersService, SafetyService],
})
export class AdminModule {}
