import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  UseGuards,
} from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from "@nestjs/swagger";
import { Role } from "@prisma/client";
import { CurrentUser } from "src/auth/decorators/current-user.decorator";
import { Roles } from "src/auth/decorators/roles.decorator";
import { JwtGuard } from "src/auth/guards/jwt.guard";
import { RolesGuard } from "src/auth/guards/roles.guard";
import { ApiKeysService } from "./api-keys.service";
import { CreateApiKeyDto } from "./dto/create-api-key.dto";

@ApiTags("API Keys")
@ApiBearerAuth()
@UseGuards(JwtGuard, RolesGuard)
@Roles(Role.ADMIN)
@Controller("api-keys")
export class ApiKeysController {
  constructor(private readonly apiKeysService: ApiKeysService) {}

  @Post()
  @ApiOperation({
    summary: "Generate an API key for the MCP server (shown only once)",
  })
  @ApiCreatedResponse({ description: "Key created; response includes `key`" })
  @ApiUnauthorizedResponse({ description: "Unauthorized" })
  @ApiForbiddenResponse({ description: "Forbidden" })
  create(@CurrentUser() user: { id: string }, @Body() dto: CreateApiKeyDto) {
    return this.apiKeysService.create(user.id, dto);
  }

  @Get()
  @ApiOperation({ summary: "List your API keys (prefix only, never the key)" })
  @ApiOkResponse({ description: "List of API keys" })
  list(@CurrentUser() user: { id: string }) {
    return this.apiKeysService.listForUser(user.id);
  }

  @Delete(":id")
  @ApiOperation({ summary: "Revoke one of your API keys" })
  @ApiOkResponse({ description: "Key revoked" })
  revoke(@CurrentUser() user: { id: string }, @Param("id") id: string) {
    return this.apiKeysService.revoke(id, user.id);
  }
}
