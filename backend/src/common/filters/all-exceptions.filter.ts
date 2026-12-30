import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { QueryFailedError } from 'typeorm';
import { UNIQUE_MESSAGES } from './unique-messages.js';

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Exceptions');

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<Request>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let error = 'Internal Server Error';
    let message: string | string[] = 'Something went wrong';

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const body: any = exception.getResponse();
      message =
        typeof body === 'string' ? body : (body.message ?? exception.message);
      error =
        typeof body === 'object' && body.error ? body.error : exception.name;
    } else if (exception instanceof QueryFailedError) {
      const e: any = (exception as any).driverError;
      if (e?.code === '23505') {
        status = 409;
        error = 'Conflict';
        message =
          UNIQUE_MESSAGES[e.constraint] ??
          'A record with the same unique value already exists';
      } else if (e?.code === '23503') {
        status = 409;
        error = 'Conflict';
        message = 'This record is linked to other data';
      } else if (e?.code === '23514') {
        status = 409;
        error = 'Conflict';
        message = 'A data rule was violated (for example negative stock)';
      } else if (e?.code === '40P01' || e?.code === '40001') {
        status = 409;
        error = 'Conflict';
        message = 'Someone else changed this at the same moment; please retry';
      }
    }

    if (status >= 500) {
      this.logger.error(
        exception instanceof Error ? exception.stack : String(exception),
      );
    }

    res.status(status).json({
      statusCode: status,
      error,
      message,
      path: req.url,
      timestamp: new Date().toISOString(),
    });
  }
}
