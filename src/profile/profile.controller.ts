import { Controller, Get, Query, UseGuards } from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiTags,
  ApiUnauthorizedResponse,
} from "@nestjs/swagger";
import { CurrentUser } from "src/auth/decorators/current-user.decorator";
import { JwtGuard } from "src/auth/guards/jwt.guard";
import { ProgressService } from "src/progress/progress.service";
import { ProfileService } from "./profile.service";

@ApiTags("Profile")
@ApiBearerAuth()
@UseGuards(JwtGuard)
@Controller("profile")
export class ProfileController {
  constructor(
    private readonly profileService: ProfileService,
    private readonly progressService: ProgressService,
  ) {}

  @Get()
  @ApiOperation({
    summary:
      "Everything the profile page shows: user, stats, progress bars, recent attempts, hard words and rapid-fire lesson map",
  })
  @ApiQuery({ name: "jlptLevel", required: false, enum: ["N5", "N4"] })
  @ApiUnauthorizedResponse({ description: "Unauthorized" })
  @ApiOkResponse({ description: "Profile data" })
  getProfile(@CurrentUser() user: any, @Query("jlptLevel") jlptLevel?: string) {
    const userId = user?.id || user?.userId || user?.sub;
    return this.profileService.getProfile(
      userId,
      this.progressService.parseLevel(jlptLevel),
    );
  }
}
