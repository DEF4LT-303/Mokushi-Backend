import {
  Injectable,
  OnModuleDestroy,
} from "@nestjs/common";

import {
  PrismaClient,
} from "@prisma/jp-sentences-client";

@Injectable()
export class JpDatabaseService
  extends PrismaClient
  implements OnModuleDestroy
{
  async onModuleDestroy() {
    await this.$disconnect();
  }
}