import {
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  HttpCode,
  Injectable,
  NotFoundException,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { Type } from 'class-transformer';
import {
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import type { Request } from 'express';
import { DataSource } from 'typeorm';
import { Roles } from '../auth/roles.decorator.js';
import { BloodRequestsService } from '../blood-requests/blood-requests.service.js';
import { PageDto, pageOf } from '../common/dtos.js';
import { actorOf, type AuthActor } from '../common/utils/hospital-scope.js';
import {
  BloodRequest,
  RequestNote,
  RequestReview,
  RequestStatus,
  Role,
} from '../db/index.js';

export class NoteTextDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  message: string;
}

export class CreateNoteDto extends NoteTextDto {
  @IsInt()
  requestId: number;
}

export class QueryNoteDto extends PageDto {
  @Type(() => Number)
  @IsInt()
  requestId: number;
}

export class CreateReviewDto {
  @IsInt()
  requestId: number;

  @IsInt()
  @Min(1)
  @Max(5)
  rating: number;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  comment?: string;
}

/** Notes between the requester and the hospital, and one review after the request is fulfilled. */
@Injectable()
export class RequestNotesService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly requests: BloodRequestsService,
  ) {}

  async addNote(dto: CreateNoteDto, actor: AuthActor) {
    await this.requests.findOne(dto.requestId, actor);
    return this.dataSource
      .getRepository(RequestNote)
      .save({ ...dto, authorId: actor.id });
  }

  async notes(q: QueryNoteDto, actor: AuthActor) {
    await this.requests.findOne(q.requestId, actor);
    const found = await this.dataSource
      .getRepository(RequestNote)
      .findAndCount({
        where: { requestId: q.requestId },
        order: { id: 'DESC' },
        skip: (q.page - 1) * q.limit,
        take: q.limit,
      });
    return pageOf(found, q);
  }

  async editNote(id: number, dto: NoteTextDto, actor: AuthActor) {
    const note = await this.ownNote(id, actor);
    note.message = dto.message;
    return this.dataSource.manager.save(note);
  }

  async removeNote(id: number, actor: AuthActor) {
    await this.dataSource.manager.remove(await this.ownNote(id, actor));
  }

  async addReview(dto: CreateReviewDto, actor: AuthActor) {
    const request = await this.dataSource.manager.findOneBy(BloodRequest, {
      id: dto.requestId,
      requesterId: actor.id,
    });
    if (!request) throw new NotFoundException('Request not found');
    if (request.status !== RequestStatus.FULFILLED) {
      throw new ConflictException(
        'You can review a request after it is fulfilled',
      );
    }
    return this.dataSource
      .getRepository(RequestReview)
      .save({ ...dto, requesterId: actor.id });
  }

  async reviews(q: PageDto, actor: AuthActor) {
    const request =
      actor.role === Role.REQUESTER
        ? { requesterId: actor.id }
        : actor.role === Role.HOSPITAL_STAFF
          ? { hospitalId: actor.hospitalId }
          : {};
    const found = await this.dataSource
      .getRepository(RequestReview)
      .findAndCount({
        where: { request },
        order: { id: 'DESC' },
        skip: (q.page - 1) * q.limit,
        take: q.limit,
      });
    return pageOf(found, q);
  }

  private async ownNote(id: number, actor: AuthActor) {
    const note = await this.dataSource.manager.findOneBy(RequestNote, {
      id,
      authorId: actor.id,
    });
    if (!note) throw new NotFoundException('Note not found');
    return note;
  }
}

@Controller('request-notes')
@Roles(Role.REQUESTER, Role.HOSPITAL_STAFF, Role.ADMIN)
export class RequestNotesController {
  constructor(private readonly service: RequestNotesService) {}

  @Post()
  add(@Body() dto: CreateNoteDto, @Req() req: Request) {
    return this.service.addNote(dto, actorOf(req));
  }

  @Get()
  list(@Query() q: QueryNoteDto, @Req() req: Request) {
    return this.service.notes(q, actorOf(req));
  }

  @Patch(':id')
  edit(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: NoteTextDto,
    @Req() req: Request,
  ) {
    return this.service.editNote(id, dto, actorOf(req));
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@Param('id', ParseIntPipe) id: number, @Req() req: Request) {
    return this.service.removeNote(id, actorOf(req));
  }
}

@Controller('request-reviews')
export class RequestReviewsController {
  constructor(private readonly service: RequestNotesService) {}

  @Post()
  @Roles(Role.REQUESTER)
  add(@Body() dto: CreateReviewDto, @Req() req: Request) {
    return this.service.addReview(dto, actorOf(req));
  }

  @Get()
  @Roles(Role.REQUESTER, Role.HOSPITAL_STAFF, Role.ADMIN)
  list(@Query() q: PageDto, @Req() req: Request) {
    return this.service.reviews(q, actorOf(req));
  }
}
