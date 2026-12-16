import { Controller, Get, Header } from "@nestjs/common";
import { ApiOkResponse, ApiOperation, ApiTags } from "@nestjs/swagger";
import { SkipThrottle } from "@nestjs/throttler";
import { VersionService } from "./version.service";

@ApiTags("Version")
@Controller("version")
export class VersionController {
  constructor(private readonly versionService: VersionService) {}

  @Get()
  @SkipThrottle()
  @Header("Cache-Control", "public, max-age=300")
  @ApiOperation({ summary: "Public app version (shown in the frontend footer)" })
  @ApiOkResponse({
    schema: {
      example: {
        version: "1.4.0",
        commit: "4682c7d",
        builtAt: "2026-12-16T10:00:00.000Z",
        environment: "production",
      },
    },
  })
  getVersion() {
    return this.versionService.getVersion();
  }
}
