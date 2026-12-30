import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { Roles } from '../auth/roles.decorator.js';
import { actorOf } from '../common/utils/hospital-scope.js';
import { Role } from '../db/index.js';
import { CampRegistrationsService } from './camp-registrations.service.js';
import { CreateCampRegistrationDto } from './dtos/create-camp-registration.dto.js';

@Controller('camp-registrations')
@Roles(Role.DONOR)
export class CampRegistrationsController {
  constructor(private readonly service: CampRegistrationsService) {}

  @Post()
  register(@Req() req: Request, @Body() dto: CreateCampRegistrationDto) {
    return this.service.register(actorOf(req).id, dto);
  }

  @Get('me')
  mine(@Req() req: Request) {
    return this.service.listMine(actorOf(req).id);
  }

  @Delete(':campId')
  @HttpCode(204)
  cancel(@Req() req: Request, @Param('campId', ParseIntPipe) campId: number) {
    return this.service.cancel(actorOf(req).id, campId);
  }
}
