import { Global, Module } from "@nestjs/common";
import { AppLoggerService } from "./app-logger.service";
import { RequestIdMiddleware } from "./request-id.middleware";

@Global()
@Module({
  providers: [AppLoggerService, RequestIdMiddleware],
  exports: [AppLoggerService, RequestIdMiddleware],
})
export class LoggerModule {}
