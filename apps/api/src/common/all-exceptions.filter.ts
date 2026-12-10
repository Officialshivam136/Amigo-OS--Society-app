import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';

const CODE_BY_STATUS: Record<number, string> = {
  400: 'VALIDATION_ERROR',
  401: 'UNAUTHENTICATED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  413: 'PAYLOAD_TOO_LARGE',
  422: 'UNPROCESSABLE',
  429: 'RATE_LIMITED',
};

const PRISMA_ERRORS: Record<string, { status: number; code: string; message: string }> = {
  P2002: { status: 409, code: 'CONFLICT', message: 'That already exists' },
  P2003: {
    status: 400,
    code: 'INVALID_REFERENCE',
    message: 'A referenced item does not exist in this society',
  },
  P2025: { status: 404, code: 'NOT_FOUND', message: 'Not found' },
  // A database rule (trigger or CHECK) refused the change; services check first, so this only fires on a race.
  P2004: { status: 409, code: 'CONFLICT', message: 'That change is not allowed' },
};

function isPrismaKnownError(e: unknown): e is { code: string } {
  return (
    !!e &&
    typeof e === 'object' &&
    'code' in e &&
    typeof (e as { code: unknown }).code === 'string' &&
    /^P\d{4}$/.test((e as { code: string }).code)
  );
}

/** Converts every error into the spec's standard error envelope. Internal errors never leak details. */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Exceptions');

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const res = http.getResponse<Response>();
    const req = http.getRequest<Request & { id?: string }>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let code = 'INTERNAL_ERROR';
    let message = 'Something went wrong. Please try again.';
    let details: unknown[] = [];

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const body = exception.getResponse();
      code = CODE_BY_STATUS[status] ?? 'ERROR';
      if (typeof body === 'string') {
        message = body;
      } else if (body && typeof body === 'object') {
        const b = body as { code?: string; message?: unknown; details?: unknown[] };
        if (b.code) code = b.code;
        if (typeof b.message === 'string') message = b.message;
        if (Array.isArray(b.details)) details = b.details;
      }
    } else if (isPrismaKnownError(exception)) {
      const mapped = PRISMA_ERRORS[exception.code];
      if (mapped) {
        ({ status, code, message } = mapped);
      } else {
        this.logger.error({ requestId: req.id, err: exception }, 'Unhandled database error');
      }
    } else {
      // Unknown failure: log the cause server-side only.
      this.logger.error({ requestId: req.id, err: exception }, 'Unhandled exception');
    }

    res.status(status).json({
      success: false,
      error: { code, message, details },
      meta: { request_id: String(req.id ?? '') },
    });
  }
}
