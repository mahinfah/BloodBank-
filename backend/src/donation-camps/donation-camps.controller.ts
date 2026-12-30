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
import { DonationCampsService } from './donation-camps.service.js';
import { AttendanceDto } from './dtos/attendance.dto.js';
import { CreateCampDto } from './dtos/create-camp.dto.js';
import { UpdateCampDto } from './dtos/update-camp.dto.js';
import { QueryCampDto } from './dtos/query-camp.dto.js';

@Controller('donation-camps')
export class DonationCampsController {
  constructor(private readonly campsService: DonationCampsService) {}

  @Get()
  @Roles(Role.HOSPITAL_STAFF, Role.ADMIN, Role.DONOR)
  findAll(@Query() q: QueryCampDto, @Req() req: Request) {
    return this.campsService.findAll(actorOf(req), q);
  }

  @Get(':id')
  @Roles(Role.HOSPITAL_STAFF, Role.ADMIN, Role.DONOR)
  findOne(@Param('id', ParseIntPipe) id: number, @Req() req: Request) {
    return this.campsService.findOne(id, actorOf(req));
  }

  @Post()
  @Roles(Role.HOSPITAL_STAFF, Role.ADMIN)
  create(@Body() dto: CreateCampDto, @Req() req: Request) {
    return this.campsService.create(dto, actorOf(req));
  }

  @Patch(':id')
  @Roles(Role.HOSPITAL_STAFF, Role.ADMIN)
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateCampDto,
    @Req() req: Request,
  ) {
    return this.campsService.update(id, dto, actorOf(req));
  }

  @Delete(':id')
  @Roles(Role.HOSPITAL_STAFF, Role.ADMIN)
  async remove(@Param('id', ParseIntPipe) id: number, @Req() req: Request) {
    await this.campsService.remove(id, actorOf(req));
    return { message: 'Camp deleted' };
  }

  @Get(':id/registrations')
  @Roles(Role.HOSPITAL_STAFF, Role.ADMIN)
  registrations(@Param('id', ParseIntPipe) id: number, @Req() req: Request) {
    return this.campsService.registrations(id, actorOf(req));
  }

  @Patch(':id/registrations/:registrationId')
  @Roles(Role.HOSPITAL_STAFF, Role.ADMIN)
  markAttendance(
    @Param('id', ParseIntPipe) id: number,
    @Param('registrationId', ParseIntPipe) registrationId: number,
    @Body() dto: AttendanceDto,
    @Req() req: Request,
  ) {
    return this.campsService.markAttendance(
      id,
      registrationId,
      dto.attended,
      actorOf(req),
    );
  }
}
