import type { NestApplicationOptions } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';

/** The raw body is kept because the WhatsApp signature is made from it. */
export const APP_OPTIONS: NestApplicationOptions = { rawBody: true };

/** Used by the real server and by the tests, so both read requests the same way. */
export function prepareApp(app: NestExpressApplication) {
  // Meta's webhook calls can be up to 3 MB.
  app.useBodyParser('json', { limit: '3mb' });
}
