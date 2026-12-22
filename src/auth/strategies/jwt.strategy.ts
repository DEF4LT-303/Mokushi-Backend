import { Injectable, Optional } from "@nestjs/common";
import { PassportStrategy } from "@nestjs/passport";
import { ExtractJwt, Strategy } from "passport-jwt";
import { Request } from "express";
import { DatabaseService } from "src/database/database.service";
import { CacheService } from "src/common/services/cache.service";
import { SafeUser, safeUserSelect } from "prisma/safe-user.select";

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    private readonly databaseService: DatabaseService,
    @Optional() private readonly cache?: CacheService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromExtractors([
        // First try to extract from cookies
        (request: Request) => {
          return request?.cookies?.access_token;
        },
        // Fallback to Authorization header for backward compatibility
        ExtractJwt.fromAuthHeaderAsBearerToken(),
      ]),
      ignoreExpiration: false,
      secretOrKey: process.env.JWT_ACCESS_SECRET || "default",
    });
  }

  async validate(payload: any) {
    const cacheKey = `auth:user:${payload.sub}`;
    if (this.cache) {
      const cached = await this.cache.get<SafeUser>(cacheKey);
      if (cached) {
        return cached;
      }
    }

    // Fetch full user data from database
    const user = await this.databaseService.user.findUnique({
      where: { id: payload.sub },
      select: safeUserSelect,
    });

    if (user) {
      if (this.cache) {
        await this.cache.set(cacheKey, user, 60); // 60s TTL
      }
      return user;
    }

    // Fallback to just userId if user not found
    return {
      userId: payload.sub,
    };
  }
}
