import {
  Body,
  Controller,
  Delete,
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
import {
  CreateReportDto,
  OtherPersonDto,
  QueryReportDto,
  ResolveReportDto,
} from './safety.dto.js';
import { SafetyService } from './safety.service.js';

@Controller('abuse-reports')
export class AbuseReportsController {
  constructor(private readonly safety: SafetyService) {}

  @Post()
  @Roles(Role.DONOR, Role.REQUESTER)
  create(@Body() dto: CreateReportDto, @Req() req: Request) {
    return this.safety.report(dto, actorOf(req));
  }

  @Get()
  @Roles(Role.ADMIN)
  findAll(@Query() q: QueryReportDto) {
    return this.safety.reports(q);
  }

  @Post(':id/resolve')
  @HttpCode(200)
  @Roles(Role.ADMIN)
  resolve(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ResolveReportDto,
    @Req() req: Request,
  ) {
    return this.safety.resolve(id, dto, actorOf(req));
  }
}

@Controller('blocks')
@Roles(Role.DONOR, Role.REQUESTER)
export class BlocksController {
  constructor(private readonly safety: SafetyService) {}

  @Post()
  block(@Body() dto: OtherPersonDto, @Req() req: Request) {
    return this.safety.block(dto, actorOf(req));
  }

  @Get()
  mine(@Req() req: Request) {
    return this.safety.myBlocks(actorOf(req).id);
  }

  @Delete(':id')
  @HttpCode(204)
  unblock(@Param('id', ParseIntPipe) id: number, @Req() req: Request) {
    return this.safety.unblock(id, actorOf(req).id);
  }
}
