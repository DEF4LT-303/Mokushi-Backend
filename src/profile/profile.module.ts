import { Module } from "@nestjs/common";
import { DatabaseModule } from "src/database/database.module";
import { LeaderboardModule } from "src/leaderboard/leaderboard.module";
import { ProgressModule } from "src/progress/progress.module";
import { ProfileController } from "./profile.controller";
import { ProfileService } from "./profile.service";

@Module({
  imports: [DatabaseModule, LeaderboardModule, ProgressModule],
  controllers: [ProfileController],
  providers: [ProfileService],
})
export class ProfileModule {}
