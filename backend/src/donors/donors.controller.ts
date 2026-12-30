import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { Roles } from '../auth/roles.decorator.js';
import { MapPointDto, PageDto } from '../common/dtos.js';
import { actorOf } from '../common/utils/hospital-scope.js';
import { Role } from '../db/index.js';
import { DonorRequestsService } from './donor-requests.service.js';
import { DonorsService } from './donors.service.js';
import { CreateDonorProfileDto } from './dtos/create-donor-profile.dto.js';
import { RespondDto } from './dtos/respond.dto.js';
import { UpdateDonorProfileDto } from './dtos/update-donor-profile.dto.js';

/** Everything here belongs to the signed-in donor. No route takes a donor id. */
@Controller('donors/me')
@Roles(Role.DONOR)
export class DonorsController {
  constructor(
    private readonly donors: DonorsService,
    private readonly requests: DonorRequestsService,
  ) {}

  @Post()
  create(@Req() req: Request, @Body() dto: CreateDonorProfileDto) {
    return this.donors.createMine(actorOf(req).id, dto);
  }

  @Get()
  getMine(@Req() req: Request) {
    return this.donors.getMine(actorOf(req).id);
  }

  @Patch()
  update(@Req() req: Request, @Body() dto: UpdateDonorProfileDto) {
    return this.donors.updateMine(actorOf(req).id, dto);
  }

  @Delete()
  @HttpCode(204)
  remove(@Req() req: Request) {
    return this.donors.removeMine(actorOf(req).id);
  }

  @Put('location')
  setLocation(@Req() req: Request, @Body() dto: MapPointDto) {
    return this.donors.setLocation(actorOf(req).id, dto);
  }

  @Get('eligibility')
  eligibility(@Req() req: Request) {
    return this.donors.myEligibility(actorOf(req).id);
  }

  @Get('donations')
  donations(@Req() req: Request, @Query() q: PageDto) {
    return this.donors.myDonations(actorOf(req).id, q);
  }

  @Get('requests')
  listRequests(@Req() req: Request, @Query() q: PageDto) {
    return this.requests.list(actorOf(req).id, q);
  }

  @Post('requests/:id/respond')
  @HttpCode(200)
  respond(
    @Req() req: Request,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: RespondDto,
  ) {
    return this.requests.respond(actorOf(req).id, id, dto);
  }

  @Post('requests/:id/withdraw')
  @HttpCode(200)
  withdraw(@Req() req: Request, @Param('id', ParseIntPipe) id: number) {
    return this.requests.withdraw(actorOf(req).id, id);
  }

  @Get('requests/:id/contact')
  contact(@Req() req: Request, @Param('id', ParseIntPipe) id: number) {
    return this.requests.contact(actorOf(req), id);
  }
}
