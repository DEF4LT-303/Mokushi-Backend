import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { ApiKeysService } from "./api-keys.service";

/**
 * Authenticates a request with `Authorization: Bearer mk_...`.
 * On success sets `req.user` (owning admin) and `req.apiKey` (id + scopes).
 */
@Injectable()
export class ApiKeyGuard implements CanActivate {
  constructor(private readonly apiKeysService: ApiKeysService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const header: string | undefined = request.headers?.authorization;

    if (!header || !/^Bearer\s+\S+$/i.test(header)) {
      throw new UnauthorizedException("Missing API key");
    }

    const rawKey = header.replace(/^Bearer\s+/i, "");
    const { apiKey, user } = await this.apiKeysService.validate(rawKey);

    request.user = user;
    request.apiKey = apiKey;
    return true;
  }
}
