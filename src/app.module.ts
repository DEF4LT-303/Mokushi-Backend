import { MiddlewareConsumer, Module, NestModule } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { JwtModule } from "@nestjs/jwt";
import { ScheduleModule } from "@nestjs/schedule";
import { ThrottlerGuard, ThrottlerModule } from "@nestjs/throttler";
import { LoggerModule } from "./common/logger/logger.module";
import { RequestIdMiddleware } from "./common/logger/request-id.middleware";
import { AppCacheModule } from "./common/cache/cache.module";
import { AuthModule } from "./auth/auth.module";
import { AuthMiddleware } from "./auth/middleware/auth.middleware";
import { DatabaseModule } from "./database/database.module";
import { LeaderboardModule } from "./leaderboard/leaderboard.module";
import { LessonsModule } from "./lessons/lessons.module";
import { ModuleModule } from "./module/module.module";
import { QuestionsModule } from "./questions/questions.module";
import { RapidFireModule } from "./rapid-fire/rapid-fire.module";
import { UserAttemptsModule } from "./user-attempts/user-attempts.module";
import { UsersModule } from "./users/users.module";
import { PaymentsModule } from "./payments/payments.module";
import { ContactModule } from "./contact/contact.module";
import { ProgressModule } from "./progress/progress.module";
import { ProfileModule } from "./profile/profile.module";
import { TeamModule } from "./team/team.module";
import { ApiKeysModule } from "./api-keys/api-keys.module";
import { McpModule } from "./mcp/mcp.module";
import { VersionModule } from "./version/version.module";
import { JpSentencesModule } from "./jp-sentences/jp-sentences.module";
@Module({
  imports: [
    ScheduleModule.forRoot(),
    LoggerModule,
    AppCacheModule,
    DatabaseModule,
    AuthModule,
    UsersModule,
    ModuleModule,
    LessonsModule,
    JpSentencesModule,
    QuestionsModule,
    RapidFireModule,
    UserAttemptsModule,
    PaymentsModule,
    ContactModule,
    ProgressModule,
    ProfileModule,
    TeamModule,
    ApiKeysModule,
    McpModule,
    VersionModule,
    JwtModule.register({
      secret: process.env.JWT_ACCESS_SECRET,
      signOptions: { expiresIn: process.env.JWT_ACCESS_EXPIRES_IN || "15m" },
    }),
    LeaderboardModule,
    ThrottlerModule.forRoot([
      {
        ttl: 60000,
        limit: 100,
      },
    ]),
  ],
  providers: [
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(RequestIdMiddleware, AuthMiddleware).forRoutes("*"); // Apply to all routes
  }
}
