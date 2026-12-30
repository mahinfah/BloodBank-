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
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { Roles } from '../auth/roles.decorator.js';
import { actorOf } from '../common/utils/hospital-scope.js';
import { Role } from '../db/index.js';
import {
  CreatePatientDto,
  QueryPatientDto,
  UpdatePatientDto,
} from './dtos/patient.dto.js';
import { PatientsService } from './patients.service.js';

@Controller('patients')
@Roles(Role.REQUESTER)
export class PatientsController {
  constructor(private readonly patients: PatientsService) {}

  @Post()
  create(@Req() req: Request, @Body() dto: CreatePatientDto) {
    return this.patients.create(actorOf(req).id, dto);
  }

  @Get()
  findAll(@Req() req: Request, @Query() q: QueryPatientDto) {
    return this.patients.findAll(actorOf(req).id, q);
  }

  @Get(':id')
  findOne(@Req() req: Request, @Param('id', ParseIntPipe) id: number) {
    return this.patients.findOne(actorOf(req).id, id);
  }

  @Patch(':id')
  update(
    @Req() req: Request,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdatePatientDto,
  ) {
    return this.patients.update(actorOf(req).id, id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@Req() req: Request, @Param('id', ParseIntPipe) id: number) {
    return this.patients.remove(actorOf(req).id, id);
  }
}
