import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from "@nestjs/common";
import { Observable, catchError, tap, throwError } from "rxjs";
import { AppLoggerService } from "../logger/app-logger.service";

@Injectable()
export class LoggingInterceptor implements NestInterceptor {
  constructor(private readonly logger = new AppLoggerService("HTTP")) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    if (context.getType() !== "http") {
      return next.handle();
    }

    const start = Date.now();
    const req = context.switchToHttp().getRequest();
    const method = req.method;
    const url = req.originalUrl || req.url;
    const clientIp =
      req.ip ||
      req.headers["x-forwarded-for"] ||
      req.socket?.remoteAddress ||
      "-";

    return next.handle().pipe(
      tap(() => {
        const res = context.switchToHttp().getResponse();
        const status = res.statusCode;
        const duration = Date.now() - start;
        const slowTag = duration > 1000 ? " [SLOW REQUEST]" : "";
        const userId = req.user?.id || req.user?.userId || req.user?.sub;
        const userTag = userId ? ` (user: ${userId})` : "";

        const logMsg = `[${method}] ${url} -> ${status} - ${duration}ms${slowTag}${userTag} - IP: ${clientIp}`;

        if (status >= 500) {
          this.logger.error(logMsg);
        } else if (status >= 400 || duration > 1000) {
          this.logger.warn(logMsg);
        } else {
          this.logger.info(logMsg);
        }
      }),
      catchError((err) => {
        const duration = Date.now() - start;
        const status =
          err.status ||
          (typeof err.getStatus === "function" ? err.getStatus() : 500);
        const slowTag = duration > 1000 ? " [SLOW REQUEST]" : "";
        const userId = req.user?.id || req.user?.userId || req.user?.sub;
        const userTag = userId ? ` (user: ${userId})` : "";

        const logMsg = `[${method}] ${url} -> ${status} - ${duration}ms${slowTag}${userTag} - IP: ${clientIp} - ${err.message || err}`;

        if (status >= 500) {
          this.logger.error(logMsg, err.stack);
        } else {
          this.logger.warn(logMsg);
        }

        return throwError(() => err);
      }),
    );
  }
}
