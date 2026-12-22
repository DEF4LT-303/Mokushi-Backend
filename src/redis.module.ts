import { Module } from "@nestjs/common";
import { AppCacheModule } from "./common/cache/cache.module";

@Module({
  imports: [AppCacheModule],
  exports: [AppCacheModule],
})
export class RedisModule {}
