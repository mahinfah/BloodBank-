import {
  Body,
  Controller,
  Get,
  HttpCode,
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
import { BloodRequestsService } from './blood-requests.service.js';
import {
  CreateBloodRequestDto,
  QueryBloodRequestDto,
  RejectRequestDto,
  UpdateBloodRequestDto,
  VerifyRequestDto,
} from './dtos/blood-request.dto.js';

const { ADMIN, HOSPITAL_STAFF, REQUESTER } = Role;

@Controller('blood-requests')
export class BloodRequestsController {
  constructor(private readonly requests: BloodRequestsService) {}

  @Post()
  @Roles(REQUESTER)
  create(@Body() dto: CreateBloodRequestDto, @Req() req: Request) {
    return this.requests.create(dto, actorOf(req));
  }

  @Get()
  @Roles(REQUESTER, HOSPITAL_STAFF, ADMIN)
  findAll(@Query() q: QueryBloodRequestDto, @Req() req: Request) {
    return this.requests.findAll(actorOf(req), q);
  }

  @Get(':id')
  @Roles(REQUESTER, HOSPITAL_STAFF, ADMIN)
  findOne(@Param('id', ParseIntPipe) id: number, @Req() req: Request) {
    return this.requests.findOne(id, actorOf(req));
  }

  @Get(':id/progress')
  @Roles(REQUESTER, HOSPITAL_STAFF, ADMIN)
  progress(@Param('id', ParseIntPipe) id: number, @Req() req: Request) {
    return this.requests.progress(id, actorOf(req));
  }

  @Patch(':id')
  @Roles(REQUESTER)
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateBloodRequestDto,
    @Req() req: Request,
  ) {
    return this.requests.update(id, dto, actorOf(req));
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @Roles(REQUESTER)
  cancel(@Param('id', ParseIntPipe) id: number, @Req() req: Request) {
    return this.requests.cancel(id, actorOf(req));
  }

  @Get(':id/donors/:responseId/contact')
  @Roles(REQUESTER)
  donorContact(
    @Param('id', ParseIntPipe) id: number,
    @Param('responseId', ParseIntPipe) responseId: number,
    @Req() req: Request,
  ) {
    return this.requests.donorContact(id, responseId, actorOf(req));
  }

  @Patch(':id/verify')
  @Roles(HOSPITAL_STAFF, ADMIN)
  verify(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: VerifyRequestDto,
    @Req() req: Request,
  ) {
    return this.requests.verify(id, dto ?? {}, actorOf(req));
  }

  @Patch(':id/reject')
  @Roles(HOSPITAL_STAFF, ADMIN)
  reject(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: RejectRequestDto,
    @Req() req: Request,
  ) {
    return this.requests.reject(id, dto, actorOf(req));
  }
}
