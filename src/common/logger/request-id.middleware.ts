import { Injectable, NestMiddleware } from "@nestjs/common";
import { Request, Response, NextFunction } from "express";
import { randomUUID } from "node:crypto";
import { RequestContext } from "./request-context";

@Injectable()
export class RequestIdMiddleware implements NestMiddleware {
  use(req: Request, res: Response, next: NextFunction) {
    const incomingId = req.headers["x-request-id"] as string | undefined;
    const requestId =
      incomingId?.trim() || `req-${randomUUID().substring(0, 8)}`;

    (req as any).requestId = requestId;
    res.setHeader("x-request-id", requestId);

    RequestContext.run({ requestId }, () => {
      next();
    });
  }
}
