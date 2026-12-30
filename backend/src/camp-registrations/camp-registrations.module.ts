import { Module } from '@nestjs/common';
import { CampRegistrationsController } from './camp-registrations.controller.js';
import { CampRegistrationsService } from './camp-registrations.service.js';

@Module({
  controllers: [CampRegistrationsController],
  providers: [CampRegistrationsService],
})
export class CampRegistrationsModule {}
