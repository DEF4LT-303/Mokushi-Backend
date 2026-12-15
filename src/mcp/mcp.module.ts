import { Module } from "@nestjs/common";
import { ApiKeysModule } from "src/api-keys/api-keys.module";
import { DatabaseModule } from "src/database/database.module";
import { ModuleModule } from "src/module/module.module";
import { QuestionsModule } from "src/questions/questions.module";
import { McpController } from "./mcp.controller";

@Module({
  imports: [ApiKeysModule, DatabaseModule, ModuleModule, QuestionsModule],
  controllers: [McpController],
})
export class McpModule {}
