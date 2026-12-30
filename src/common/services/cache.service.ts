import {
  Injectable,
  OnModuleDestroy,
  OnModuleInit,
} from "@nestjs/common";
import Redis from "ioredis";
import { AppLoggerService } from "../logger/app-logger.service";

interface CacheEntry {
  value: any;
  expiresAt: number;
}

@Injectable()
export class CacheService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new AppLoggerService("CacheService");
  private redisClient: Redis | null = null;
  private isRedisReady = false;
  private readonly memoryCache: Map<string, CacheEntry> = new Map();
  private readonly maxMemoryKeys = 2000;
  private cleanupInterval?: NodeJS.Timeout;

  constructor() {
    this.startCleanupInterval();
  }

  async onModuleInit() {
    const redisUrl = process.env.REDIS_URL;
    if (!redisUrl) {
      this.logger.system(
        "REDIS_URL not configured. Operating in in-memory cache fallback mode.",
      );
      return;
    }

    try {
      this.redisClient = new Redis(redisUrl, {
        lazyConnect: true,
        maxRetriesPerRequest: 1,
        connectTimeout: 5000,
        retryStrategy: (times) => {
          if (times > 3) {
            this.logger.warn(
              "Redis connection failed after 3 attempts. Operating in in-memory cache fallback mode.",
            );
            return null; // stop reconnecting
          }
          return Math.min(times * 500, 2000);
        },
      });

      this.redisClient.on("connect", () => {
        this.logger.system("Connected to Redis server successfully.");
        this.isRedisReady = true;
      });

      this.redisClient.on("ready", () => {
        this.isRedisReady = true;
      });

      this.redisClient.on("error", (err) => {
        this.logger.warn(
          `Redis error: ${err.message}. Operating in in-memory cache fallback mode.`,
        );
        this.isRedisReady = false;
      });

      this.redisClient.on("close", () => {
        this.isRedisReady = false;
      });

      await this.redisClient.connect();
    } catch (err: any) {
      this.logger.warn(
        `Failed to initialize Redis connection (${err.message}). Using in-memory fallback.`,
      );
      this.isRedisReady = false;
    }
  }

  async onModuleDestroy() {
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
    }
    if (this.redisClient) {
      try {
        await this.redisClient.quit();
      } catch {
        this.redisClient.disconnect();
      }
    }
  }

  isUsingRedis(): boolean {
    return this.isRedisReady;
  }

  async get<T = any>(key: string): Promise<T | null> {
    if (this.isRedisReady && this.redisClient) {
      try {
        const raw = await this.redisClient.get(key);
        if (raw === null) return null;
        return JSON.parse(raw) as T;
      } catch (err) {
        this.logger.error(`Redis get error on key "${key}": ${err}`);
      }
    }

    const entry = this.memoryCache.get(key);
    if (!entry) {
      return null;
    }

    if (Date.now() > entry.expiresAt) {
      this.memoryCache.delete(key);
      return null;
    }

    return entry.value as T;
  }

  async set(key: string, value: any, ttlSeconds: number = 60): Promise<void> {
    if (this.isRedisReady && this.redisClient) {
      try {
        const serialized = JSON.stringify(value);
        if (ttlSeconds > 0) {
          await this.redisClient.set(key, serialized, "EX", ttlSeconds);
        } else {
          await this.redisClient.set(key, serialized);
        }
        return;
      } catch (err) {
        this.logger.error(`Redis set error on key "${key}": ${err}`);
      }
    }

    // Bounded memory eviction: remove oldest key if limit is reached
    if (this.memoryCache.size >= this.maxMemoryKeys) {
      const oldestKey = this.memoryCache.keys().next().value;
      if (oldestKey) {
        this.memoryCache.delete(oldestKey);
      }
    }

    const expiresAt = Date.now() + ttlSeconds * 1000;
    this.memoryCache.set(key, { value, expiresAt });
  }

  async delete(key: string): Promise<void> {
    if (this.isRedisReady && this.redisClient) {
      try {
        await this.redisClient.del(key);
      } catch (err) {
        this.logger.error(`Redis del error on key "${key}": ${err}`);
      }
    }
    this.memoryCache.delete(key);
  }

  async clear(): Promise<void> {
    if (this.isRedisReady && this.redisClient) {
      try {
        await this.redisClient.flushdb();
      } catch (err) {
        this.logger.error(`Redis flushdb error: ${err}`);
      }
    }
    this.memoryCache.clear();
  }

  async invalidatePattern(pattern: string): Promise<void> {
    // 1. Invalidate in Redis using safe SCAN stream (non-blocking)
    if (this.isRedisReady && this.redisClient) {
      try {
        const matchPattern = pattern.endsWith("*") ? pattern : `${pattern}*`;
        const stream = this.redisClient.scanStream({
          match: matchPattern,
          count: 100,
        });

        const keysToDelete: string[] = [];
        for await (const resultKeys of stream) {
          if (resultKeys.length > 0) {
            keysToDelete.push(...resultKeys);
          }
        }

        if (keysToDelete.length > 0) {
          await this.redisClient.del(...keysToDelete);
        }
      } catch (err) {
        this.logger.error(`Redis invalidatePattern error (${pattern}): ${err}`);
      }
    }

    // 2. Invalidate in memory cache
    const regex = new RegExp(pattern);
    for (const key of this.memoryCache.keys()) {
      if (regex.test(key)) {
        this.memoryCache.delete(key);
      }
    }
  }

  startCleanupInterval(intervalMs: number = 60000): void {
    this.cleanupInterval = setInterval(() => {
      const now = Date.now();
      for (const [key, entry] of this.memoryCache.entries()) {
        if (now > entry.expiresAt) {
          this.memoryCache.delete(key);
        }
      }
    }, intervalMs);

    if (
      this.cleanupInterval &&
      typeof this.cleanupInterval.unref === "function"
    ) {
      this.cleanupInterval.unref();
    }
  }
}
