import { Module } from "@nestjs/common";
import { DatabaseModule } from "src/database/database.module";
import { LeaderboardModule } from "src/leaderboard/leaderboard.module";
import { ProgressController } from "./progress.controller";
import { ProgressService } from "./progress.service";

@Module({
  imports: [DatabaseModule, LeaderboardModule],
  controllers: [ProgressController],
  providers: [ProgressService],
  exports: [ProgressService],
})
export class ProgressModule {}
