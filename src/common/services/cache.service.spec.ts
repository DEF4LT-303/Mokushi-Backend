import { Test, TestingModule } from "@nestjs/testing";
import { CacheService } from "./cache.service";

describe("CacheService", () => {
  let service: CacheService;

  beforeEach(async () => {
    // Delete REDIS_URL to ensure in-memory fallback is tested deterministically
    delete process.env.REDIS_URL;

    const module: TestingModule = await Test.createTestingModule({
      providers: [CacheService],
    }).compile();

    service = module.get<CacheService>(CacheService);
    await service.onModuleInit();
  });

  afterEach(async () => {
    await service.clear();
    await service.onModuleDestroy();
  });

  it("should be defined and indicate in-memory mode when REDIS_URL is not set", () => {
    expect(service).toBeDefined();
    expect(service.isUsingRedis()).toBe(false);
  });

  it("should set and get cache values correctly", async () => {
    await service.set("test:key", { message: "hello world" }, 10);
    const value = await service.get<{ message: string }>("test:key");
    expect(value).toEqual({ message: "hello world" });
  });

  it("should return null for non-existent keys", async () => {
    const value = await service.get("test:nonexistent");
    expect(value).toBeNull();
  });

  it("should return null and clean up expired keys", async () => {
    // TTL of -1 second to immediately expire
    await service.set("test:expired", "expired value", -1);
    const value = await service.get("test:expired");
    expect(value).toBeNull();
  });

  it("should delete specific keys", async () => {
    await service.set("test:delete_me", "to be deleted", 10);
    await service.delete("test:delete_me");
    const value = await service.get("test:delete_me");
    expect(value).toBeNull();
  });

  it("should invalidate keys matching a pattern", async () => {
    await service.set("leaderboard:global:n5", { data: 1 }, 60);
    await service.set("leaderboard:global:n4", { data: 2 }, 60);
    await service.set("module:123", { data: 3 }, 60);

    await service.invalidatePattern("leaderboard:");

    expect(await service.get("leaderboard:global:n5")).toBeNull();
    expect(await service.get("leaderboard:global:n4")).toBeNull();
    expect(await service.get("module:123")).toEqual({ data: 3 });
  });

  it("should clear all keys", async () => {
    await service.set("key1", "val1", 60);
    await service.set("key2", "val2", 60);
    await service.clear();

    expect(await service.get("key1")).toBeNull();
    expect(await service.get("key2")).toBeNull();
  });
});
