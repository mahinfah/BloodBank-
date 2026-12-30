import {
  Controller,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { Roles } from '../auth/roles.decorator.js';
import { actorOf } from '../common/utils/hospital-scope.js';
import { Role } from '../db/index.js';
import { QueryHoldDto } from './query-hold.dto.js';
import { StockHoldsService } from './stock-holds.service.js';

@Controller('stock-holds')
@Roles(Role.HOSPITAL_STAFF, Role.ADMIN)
export class StockHoldsController {
  constructor(private readonly holds: StockHoldsService) {}

  @Get()
  findAll(@Query() q: QueryHoldDto, @Req() req: Request) {
    return this.holds.findAll(actorOf(req), q);
  }

  @Post(':id/hand-over')
  @HttpCode(200)
  handOver(@Param('id', ParseIntPipe) id: number, @Req() req: Request) {
    return this.holds.handOver(id, actorOf(req));
  }

  @Post(':id/release')
  @HttpCode(200)
  release(@Param('id', ParseIntPipe) id: number, @Req() req: Request) {
    return this.holds.release(id, actorOf(req));
  }
}
