import { Module } from '@nestjs/common';
import { BloodRequestsModule } from '../blood-requests/blood-requests.module.js';
import {
  DonorCirclesController,
  MyCirclesController,
} from './donor-circles.controller.js';
import { DonorCirclesService } from './donor-circles.service.js';

@Module({
  imports: [BloodRequestsModule],
  controllers: [DonorCirclesController, MyCirclesController],
  providers: [DonorCirclesService],
  exports: [DonorCirclesService],
})
export class DonorCirclesModule {}
