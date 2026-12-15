import { UnauthorizedException } from "@nestjs/common";
import { Role } from "@prisma/client";
import { hashToken } from "src/common/utils/jwt.helpers";
import { ApiKeysService } from "./api-keys.service";

describe("ApiKeysService", () => {
  const db = {
    apiKey: {
      create: jest.fn(),
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      findMany: jest.fn(),
      update: jest.fn().mockResolvedValue({}),
    },
  };
  const service = new ApiKeysService(db as never);

  beforeEach(() => jest.clearAllMocks());

  it("stores only the hash and returns the raw key once", async () => {
    db.apiKey.create.mockImplementation(async ({ data }) => ({
      id: "1",
      name: data.name,
      prefix: data.prefix,
      scopes: data.scopes,
    }));

    const result = await service.create("u1", {
      name: "laptop",
      scopes: ["questions:write"],
    });

    const data = db.apiKey.create.mock.calls[0][0].data;
    expect(result.key.startsWith("mk_")).toBe(true);
    expect(data.keyHash).toBe(hashToken(result.key));
    expect(JSON.stringify(data)).not.toContain(result.key);
    expect(data.prefix).toBe(result.key.slice(0, 8));
  });

  it("rejects past expiry on create", async () => {
    await expect(
      service.create("u1", {
        name: "x",
        scopes: ["questions:read"],
        expiresAt: new Date(Date.now() - 1000).toISOString(),
      }),
    ).rejects.toThrow("future");
  });

  const record = (over: object = {}) => ({
    id: "k1",
    scopes: ["questions:write"],
    revokedAt: null,
    expiresAt: null,
    lastUsedAt: new Date(),
    user: { id: "u1", email: "a@b.c", fullName: null, role: Role.ADMIN },
    ...over,
  });

  it("accepts a valid key of an admin", async () => {
    db.apiKey.findUnique.mockResolvedValue(record());
    const res = await service.validate("mk_abc");
    expect(res.apiKey.scopes).toEqual(["questions:write"]);
    expect(res.user.id).toBe("u1");
  });

  it.each([
    ["missing", null],
    ["revoked", record({ revokedAt: new Date() })],
    ["expired", record({ expiresAt: new Date(Date.now() - 1000) })],
    [
      "non-admin owner",
      record({ user: { id: "u1", email: "", fullName: null, role: Role.USER } }),
    ],
  ])("rejects %s keys", async (_label, value) => {
    db.apiKey.findUnique.mockResolvedValue(value);
    await expect(service.validate("mk_abc")).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it("rejects keys without the mk_ prefix without hitting the DB", async () => {
    await expect(service.validate("abc")).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(db.apiKey.findUnique).not.toHaveBeenCalled();
  });
});
