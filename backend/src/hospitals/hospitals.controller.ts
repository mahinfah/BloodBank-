import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { Roles } from '../auth/roles.decorator.js';
import { actorOf } from '../common/utils/hospital-scope.js';
import { Role } from '../db/index.js';
import {
  CreateHospitalDto,
  InviteStaffDto,
  QueryHospitalDto,
  UpdateHospitalDto,
} from './dtos/hospital.dto.js';
import { HospitalsService } from './hospitals.service.js';

@Controller()
@Roles(Role.ADMIN)
export class HospitalsController {
  constructor(private readonly hospitals: HospitalsService) {}

  @Post('hospitals')
  create(@Body() dto: CreateHospitalDto, @Req() req: Request) {
    return this.hospitals.create(dto, actorOf(req));
  }

  @Get('hospitals')
  @Roles(Role.ADMIN, Role.HOSPITAL_STAFF, Role.DONOR, Role.REQUESTER)
  findAll(@Query() q: QueryHospitalDto, @Req() req: Request) {
    return this.hospitals.findAll(q, actorOf(req));
  }

  @Patch('hospitals/:id')
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateHospitalDto,
    @Req() req: Request,
  ) {
    return this.hospitals.update(id, dto, actorOf(req));
  }

  @Patch('hospitals/:id/verify')
  verify(@Param('id', ParseIntPipe) id: number, @Req() req: Request) {
    return this.hospitals.verify(id, actorOf(req));
  }

  @Get('hospitals/:id/staff')
  staff(@Param('id', ParseIntPipe) id: number) {
    return this.hospitals.staff(id);
  }

  @Post('hospitals/:id/staff-invites')
  invite(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: InviteStaffDto,
    @Req() req: Request,
  ) {
    return this.hospitals.inviteStaff(id, dto, actorOf(req));
  }

  @Patch('staff/:id/revoke')
  revoke(@Param('id', ParseIntPipe) id: number, @Req() req: Request) {
    return this.hospitals.revokeStaff(id, actorOf(req));
  }
}
