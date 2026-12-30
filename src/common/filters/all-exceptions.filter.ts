import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
} from "@nestjs/common";
import { Request, Response } from "express";
import { AppLoggerService } from "../logger/app-logger.service";
import { RequestContext } from "../logger/request-context";

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  constructor(private readonly logger = new AppLoggerService("Exception")) {}

  catch(exception: unknown, host: ArgumentsHost) {
    if (host.getType() !== "http") {
      return;
    }

    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    if (response.headersSent) {
      return;
    }

    const status =
      exception instanceof HttpException
        ? exception.getStatus()
        : HttpStatus.INTERNAL_SERVER_ERROR;

    const exceptionResponse =
      exception instanceof HttpException ? exception.getResponse() : null;

    const message =
      exception instanceof HttpException
        ? exception.message
        : (exception as any)?.message || "Internal server error";

    const requestId =
      (request as any)?.requestId || RequestContext.getRequestId() || "-";

    const clientIp =
      request.ip ||
      request.headers["x-forwarded-for"] ||
      request.socket?.remoteAddress ||
      "-";

    const errorContext = `[${request.method}] ${request.url} -> ${status}: ${message} (IP: ${clientIp})`;

    if (status >= HttpStatus.INTERNAL_SERVER_ERROR) {
      const stack = (exception as any)?.stack;
      this.logger.error(errorContext, stack);
    } else {
      this.logger.warn(errorContext);
    }

    let responsePayload: any;
    if (
      typeof exceptionResponse === "object" &&
      exceptionResponse !== null
    ) {
      responsePayload = {
        ...exceptionResponse,
        timestamp: new Date().toISOString(),
        path: request.url,
        requestId,
      };
    } else {
      responsePayload = {
        statusCode: status,
        message: exceptionResponse || message,
        error: HttpStatus[status] || "Error",
        timestamp: new Date().toISOString(),
        path: request.url,
        requestId,
      };
    }

    response.status(status).json(responsePayload);
  }
}
