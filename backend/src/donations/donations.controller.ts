import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { Role } from '../db/index.js';
import { actorOf } from '../common/utils/hospital-scope.js';
import { Roles } from '../auth/roles.decorator.js';
import { DonationsService } from './donations.service.js';
import { RecordDonationDto } from './dtos/record-donation.dto.js';
import { UpdateDonationDto } from './dtos/update-donation.dto.js';
import { QueryDonationDto } from './dtos/query-donation.dto.js';

@Controller('donations')
@Roles(Role.HOSPITAL_STAFF, Role.ADMIN)
export class DonationsController {
  constructor(private readonly donationsService: DonationsService) {}

  @Post()
  record(@Body() dto: RecordDonationDto, @Req() req: Request) {
    return this.donationsService.recordDonation(dto, actorOf(req));
  }

  @Get()
  findAll(@Query() q: QueryDonationDto, @Req() req: Request) {
    return this.donationsService.findAll(actorOf(req), q);
  }

  @Get(':id')
  findOne(@Param('id', ParseIntPipe) id: number, @Req() req: Request) {
    return this.donationsService.findOne(id, actorOf(req));
  }

  @Patch(':id')
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateDonationDto,
    @Req() req: Request,
  ) {
    return this.donationsService.update(id, dto, actorOf(req));
  }

  @Delete(':id')
  remove(@Param('id', ParseIntPipe) id: number, @Req() req: Request) {
    return this.donationsService.voidDonation(id, actorOf(req));
  }
}
