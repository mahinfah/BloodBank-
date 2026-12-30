import { Body, Controller, Delete, HttpCode, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { DataSource } from 'typeorm';
import { actorOf } from '../common/utils/hospital-scope.js';
import { PushSubscription } from '../db/index.js';
import { EndpointDto, SubscribeDto } from './dtos/subscribe.dto.js';

@Controller('push/subscribe')
export class PushController {
  constructor(private readonly dataSource: DataSource) {}

  @Post()
  async subscribe(@Body() dto: SubscribeDto, @Req() req: Request) {
    // A shared browser belongs to whoever signed in last.
    await this.dataSource.getRepository(PushSubscription).upsert(
      {
        userId: actorOf(req).id,
        endpoint: dto.endpoint,
        p256dh: dto.keys.p256dh,
        auth: dto.keys.auth,
      },
      ['endpoint'],
    );
    return { subscribed: true };
  }

  @Delete()
  @HttpCode(204)
  async unsubscribe(@Body() dto: EndpointDto, @Req() req: Request) {
    await this.dataSource
      .getRepository(PushSubscription)
      .delete({ endpoint: dto.endpoint, userId: actorOf(req).id });
  }
}
