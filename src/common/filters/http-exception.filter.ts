import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';

interface ErrorResponseBody {
  statusCode: number;
  timestamp: string;
  path: string;
  method: string;
  message: string | string[];
}

const INTERNAL_SERVER_ERROR_STATUS: number = HttpStatus.INTERNAL_SERVER_ERROR;

const PG_UNIQUE_VIOLATION = '23505';
const PG_FOREIGN_KEY_VIOLATION = '23503';
const PG_CHECK_VIOLATION = '23514';

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    const mapped = this.mapDatabaseError(exception);
    const statusCode: number =
      mapped?.status ??
      (exception instanceof HttpException ? exception.getStatus() : INTERNAL_SERVER_ERROR_STATUS);

    const message = mapped?.message ?? this.extractMessage(exception);

    const body: ErrorResponseBody = {
      statusCode,
      timestamp: new Date().toISOString(),
      path: request.url,
      method: request.method,
      message,
    };

    if (statusCode >= INTERNAL_SERVER_ERROR_STATUS) {
      this.logger.error(`${request.method} ${request.url}`, (exception as Error)?.stack);
    }

    response.status(statusCode).json(body);
  }

  /**
   * Turns PostgreSQL constraint failures into client errors, so a duplicate or dangling reference
   * reads as a 4xx rather than a server fault. The driver's detail stays out of the response.
   */
  private mapDatabaseError(exception: unknown): { status: number; message: string } | null {
    const code = (exception as { driverError?: { code?: string } })?.driverError?.code;
    switch (code) {
      case PG_UNIQUE_VIOLATION:
        return { status: HttpStatus.CONFLICT, message: 'A record with these details already exists' };
      case PG_FOREIGN_KEY_VIOLATION:
        return { status: HttpStatus.BAD_REQUEST, message: 'A referenced record does not exist' };
      case PG_CHECK_VIOLATION:
        return {
          status: HttpStatus.BAD_REQUEST,
          message: 'One of the values is outside the allowed range',
        };
      default:
        return null;
    }
  }

  private extractMessage(exception: unknown): string | string[] {
    if (exception instanceof HttpException) {
      const response = exception.getResponse();
      if (typeof response === 'string') {
        return response;
      }
      const { message } = response as { message?: string | string[] };
      return message ?? exception.message;
    }

    return 'Internal server error';
  }
}
