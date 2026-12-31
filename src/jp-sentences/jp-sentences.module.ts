import { Module } from "@nestjs/common";

import { JpSentencesController } from "./jp-sentences.controller";
import { JpSentencesService } from "./jp-sentences.service";
import { JpDatabaseService } from "./jp-database.service";
import { JpApiKeyGuard } from "./guards/jp-api-key.guard";

@Module({
  controllers: [JpSentencesController],
  providers: [
    JpSentencesService,
    JpDatabaseService,
    JpApiKeyGuard,
  ],
})
export class JpSentencesModule {}