import { Module } from '@nestjs/common';
import { DonorRequestsService } from './donor-requests.service.js';
import { DonorsController } from './donors.controller.js';
import { DonorsService } from './donors.service.js';

@Module({
  controllers: [DonorsController],
  providers: [DonorsService, DonorRequestsService],
})
export class DonorsModule {}
