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
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { Roles } from '../auth/roles.decorator.js';
import { actorOf } from '../common/utils/hospital-scope.js';
import { Role } from '../db/index.js';
import { DonorCirclesService } from './donor-circles.service.js';
import {
  CircleAnswerDto,
  CreateCircleDto,
  InviteDonorDto,
  UpdateCircleDto,
} from './dtos/circle.dto.js';

@Controller('donor-circles')
@Roles(Role.REQUESTER)
export class DonorCirclesController {
  constructor(private readonly circles: DonorCirclesService) {}

  @Post()
  create(@Req() req: Request, @Body() dto: CreateCircleDto) {
    return this.circles.create(actorOf(req).id, dto);
  }

  @Get()
  findMine(@Req() req: Request) {
    return this.circles.findMine(actorOf(req).id);
  }

  @Patch(':id')
  update(
    @Req() req: Request,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateCircleDto,
  ) {
    return this.circles.update(actorOf(req).id, id, dto);
  }

  @Post(':id/invite')
  @HttpCode(200)
  invite(
    @Req() req: Request,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: InviteDonorDto,
  ) {
    return this.circles.invite(actorOf(req).id, id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  close(@Req() req: Request, @Param('id', ParseIntPipe) id: number) {
    return this.circles.close(actorOf(req).id, id);
  }
}

@Controller('donors/me/circles')
@Roles(Role.DONOR)
export class MyCirclesController {
  constructor(private readonly circles: DonorCirclesService) {}

  @Get()
  mine(@Req() req: Request) {
    return this.circles.forDonor(actorOf(req).id);
  }

  @Post(':id/respond')
  @HttpCode(200)
  answer(
    @Req() req: Request,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: CircleAnswerDto,
  ) {
    return this.circles.answer(actorOf(req).id, id, dto.accept);
  }
}
