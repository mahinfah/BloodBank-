import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  NotFoundException,
  Post,
  Query,
  Req,
  Header,
} from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { PhoneService } from './phone.service.js';
import { Public } from './public.decorator.js';
import { isSignedByMeta, readTexts, sameText } from './whatsapp-webhook.js';

/**
 * Meta calls these two routes. We only receive messages and never answer them:
 * receiving is free, while replies have been charged since 1 October 2026.
 */
@Public()
@Controller('webhooks/whatsapp')
export class WhatsAppController {
  constructor(
    private readonly phone: PhoneService,
    private readonly config: ConfigService,
  ) {}

  /** Meta calls this once, when the webhook address is saved in its dashboard. */
  @Get()
  @Header('Content-Type', 'text/plain')
  connect(@Query() query: Record<string, unknown>) {
    this.assertInUse();
    if (
      query['hub.mode'] !== 'subscribe' ||
      !sameText(
        query['hub.verify_token'],
        this.config.getOrThrow<string>('WHATSAPP_VERIFY_TOKEN'),
      )
    ) {
      throw new ForbiddenException('Wrong verify token');
    }
    return String(query['hub.challenge']);
  }

  @Post()
  @HttpCode(200)
  async receive(
    @Req() req: RawBodyRequest<Request>,
    @Headers('x-hub-signature-256') signature: string | undefined,
    @Body() body: unknown,
  ) {
    this.assertInUse();
    const secret = this.config.getOrThrow<string>('WHATSAPP_APP_SECRET');
    if (!isSignedByMeta(req.rawBody, signature, secret)) {
      throw new ForbiddenException('Wrong signature');
    }
    // An error here gives a 500, and Meta then sends the same message again.
    for (const { from, text } of readTexts(body)) {
      await this.phone.receiveWhatsApp(from, text);
    }
    return { received: true };
  }

  private assertInUse() {
    if (this.config.get('PHONE_CHECK') !== 'whatsapp') {
      throw new NotFoundException();
    }
  }
}
