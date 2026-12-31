import { Injectable, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { AppLoggerService } from "../common/logger/app-logger.service";

@Injectable()
export class DatabaseService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new AppLoggerService(DatabaseService.name);

  async onModuleInit() {
    await this.$connect();
    this.logger.system("Connected to database successfully.");
  }

  async onModuleDestroy() {
    await this.$disconnect();
    this.logger.system("Disconnected from database.");
  }
}
