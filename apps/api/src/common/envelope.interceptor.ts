import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  StreamableFile,
} from '@nestjs/common';
import type { Request } from 'express';
import { map, type Observable } from 'rxjs';
import { Page } from './page';

/** Wraps every successful response in the spec's standard envelope. */
@Injectable()
export class EnvelopeInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = context.switchToHttp().getRequest<Request & { id?: string }>();
    return next.handle().pipe(
      map((data) => {
        if (data instanceof StreamableFile) return data; // file downloads are not JSON
        const meta: Record<string, unknown> = { request_id: String(req.id ?? '') };
        if (data instanceof Page) {
          meta.next_cursor = data.nextCursor;
          return { success: true, data: data.items, meta };
        }
        return { success: true, data: data ?? null, meta };
      }),
    );
  }
}
