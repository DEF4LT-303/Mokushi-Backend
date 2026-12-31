import {
  CanActivate,
  ExecutionContext,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";

import { timingSafeEqual } from "node:crypto";
import { Request } from "express";

@Injectable()
export class JpApiKeyGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context
      .switchToHttp()
      .getRequest<Request>();

    const providedKey = request.headers["x-api-key"];

    const expectedKey = process.env.JP_API_KEY;

    if (!expectedKey) {
      throw new ServiceUnavailableException(
        "Japanese sentences API is unavailable",
      );
    }

    if (
      typeof providedKey !== "string" ||
      !providedKey
    ) {
      throw new UnauthorizedException(
        "Invalid or missing API key",
      );
    }

    const providedBuffer = Buffer.from(providedKey);
    const expectedBuffer = Buffer.from(expectedKey);

    if (
      providedBuffer.length !== expectedBuffer.length ||
      !timingSafeEqual(providedBuffer, expectedBuffer)
    ) {
      throw new UnauthorizedException(
        "Invalid or missing API key",
      );
    }

    return true;
  }
}