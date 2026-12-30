import { Module } from '@nestjs/common';
import {
  RequestNotesController,
  RequestNotesService,
  RequestReviewsController,
} from '../request-notes/request-notes.js';
import { StockHoldsController } from '../stock-holds/stock-holds.controller.js';
import { StockHoldsService } from '../stock-holds/stock-holds.service.js';
import { BloodRequestsController } from './blood-requests.controller.js';
import { BloodRequestsService } from './blood-requests.service.js';

@Module({
  controllers: [
    BloodRequestsController,
    RequestNotesController,
    RequestReviewsController,
    StockHoldsController,
  ],
  providers: [BloodRequestsService, RequestNotesService, StockHoldsService],
  exports: [BloodRequestsService],
})
export class BloodRequestsModule {}
