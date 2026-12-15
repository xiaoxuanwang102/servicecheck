import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  PayloadTooLargeException,
} from '@nestjs/common';
import { Observable, catchError, throwError } from 'rxjs';

@Injectable()
export class KnowledgeUploadErrorInterceptor implements NestInterceptor {
  intercept(_context: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next.handle().pipe(
      catchError((error: unknown) => {
        if ((error as { code?: string })?.code === 'LIMIT_FILE_SIZE') {
          return throwError(() => new PayloadTooLargeException('知识库文件不能超过 2 MB'));
        }
        return throwError(() => error);
      }),
    );
  }
}
