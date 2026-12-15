import {
  BadRequestException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import { Role } from "@prisma/client";
import { randomBytes } from "crypto";
import { hashToken } from "src/common/utils/jwt.helpers";
import { DatabaseService } from "src/database/database.service";
import {
  API_KEY_PREFIX,
  API_KEY_SCOPES,
  ApiKeyScope,
} from "./api-key-scopes";
import { CreateApiKeyDto } from "./dto/create-api-key.dto";

export interface ValidatedApiKey {
  apiKey: { id: string; scopes: ApiKeyScope[] };
  user: {
    id: string;
    email: string;
    fullName: string | null;
    role: Role;
  };
}

const publicSelect = {
  id: true,
  name: true,
  prefix: true,
  scopes: true,
  expiresAt: true,
  lastUsedAt: true,
  revokedAt: true,
  createdAt: true,
} as const;

// Only write lastUsedAt at most once per minute per key to avoid a DB write on every MCP call.
const LAST_USED_THROTTLE_MS = 60_000;

@Injectable()
export class ApiKeysService {
  constructor(private readonly databaseService: DatabaseService) {}

  /** Creates a key. The full key is returned here once and is never stored. */
  async create(userId: string, dto: CreateApiKeyDto) {
    let expiresAt: Date | null = null;
    if (dto.expiresAt) {
      expiresAt = new Date(dto.expiresAt);
      if (expiresAt.getTime() <= Date.now()) {
        throw new BadRequestException("expiresAt must be in the future");
      }
    }

    const rawKey = `${API_KEY_PREFIX}${randomBytes(32).toString("base64url")}`;

    const record = await this.databaseService.apiKey.create({
      data: {
        name: dto.name,
        prefix: rawKey.slice(0, 8),
        keyHash: hashToken(rawKey),
        scopes: dto.scopes,
        userId,
        expiresAt,
      },
      select: publicSelect,
    });

    return { ...record, key: rawKey };
  }

  listForUser(userId: string) {
    return this.databaseService.apiKey.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      select: publicSelect,
    });
  }

  async revoke(id: string, userId: string) {
    // Scope the lookup to the owner so another admin's key reads as "not found".
    const existing = await this.databaseService.apiKey.findFirst({
      where: { id, userId },
      select: { id: true, revokedAt: true },
    });
    if (!existing) {
      throw new NotFoundException("API key not found");
    }
    if (existing.revokedAt) {
      return { success: true };
    }
    await this.databaseService.apiKey.update({
      where: { id },
      data: { revokedAt: new Date() },
    });
    return { success: true };
  }

  /** Resolves a raw key to its owner. Throws 401 for anything unusable. */
  async validate(rawKey: string): Promise<ValidatedApiKey> {
    if (!rawKey.startsWith(API_KEY_PREFIX)) {
      throw new UnauthorizedException("Invalid API key");
    }

    const record = await this.databaseService.apiKey.findUnique({
      where: { keyHash: hashToken(rawKey) },
      include: {
        user: {
          select: { id: true, email: true, fullName: true, role: true },
        },
      },
    });

    if (
      !record ||
      record.revokedAt ||
      (record.expiresAt && record.expiresAt.getTime() <= Date.now()) ||
      record.user.role !== Role.ADMIN
    ) {
      throw new UnauthorizedException("Invalid API key");
    }

    if (
      !record.lastUsedAt ||
      Date.now() - record.lastUsedAt.getTime() > LAST_USED_THROTTLE_MS
    ) {
      // Best-effort; a failed timestamp update must not fail the request.
      this.databaseService.apiKey
        .update({ where: { id: record.id }, data: { lastUsedAt: new Date() } })
        .catch(() => undefined);
    }

    const scopes = (Array.isArray(record.scopes) ? record.scopes : []).filter(
      (s): s is ApiKeyScope => API_KEY_SCOPES.includes(s as ApiKeyScope),
    );

    return {
      apiKey: { id: record.id, scopes },
      user: record.user,
    };
  }
}
